// A merge of Obsidian Sync writes over a save of Pencils while a person types in the same note (F0.25-11).
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { page, useObsidian, vault } from "./obsidian.mjs";

useObsidian();
test.describe.configure({ timeout: 70000 });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const ask = (method, url, body) => page.evaluate((all) => window.app.workspace.getLeavesOfType("pencils-projects")[0].view.pencils.ask(...all), [method, url, body]);

test("a person types while Sync writes over saves of Pencils: each letter and the cursor stay, and each save comes back", async () => {
  const { id } = await ask("POST", "", { title: "Garden" }), { id: card } = await ask("POST", `/${id}/tasks`, { title: "Beds", body: "First line.\n\nMiddle line.\n\nLast line.\n" });
  const file = () => page.evaluate(() => window.app.workspace.getActiveFile().path), text = async () => fs.readFile(path.join(vault, await file()), "utf8");
  await page.evaluate((id) => { const { app } = window, one = app.vault.getMarkdownFiles().find((file) => app.metadataCache.getFileCache(file)?.frontmatter?.id === id); return app.workspace.getLeaf("tab").openFile(one, { active: true }); }, card);
  await page.evaluate(() => { const { editor } = window.app.workspace.activeEditor, line = editor.getValue().split("\n").indexOf("Middle line."); editor.focus(); editor.setCursor({ line, ch: 12 }); });
  const merges = (async () => {
    for (let n = 0; n < 6; n++) {
      await wait(1500);
      // As Sync does it: it reads the note, loads two versions, and writes with no second look.
      await page.evaluate(async ([id, card, n]) => {
        const { app } = window, { pencils } = app.workspace.getLeavesOfType("pencils-projects")[0].view, file = app.workspace.getActiveFile();
        let base, done;
        for (let turn = 0; !done && turn < 20; turn++) { // a letter between the two calls: the page asks again
          const now = await pencils.ask("GET", `/${id}/tasks/${card}`);
          base = await app.vault.read(file);
          done = await pencils.ask("PATCH", `/${id}/tasks/${card}`, { tags: [...now.tags, `desk${n}`], revision: now.revision });
        }
        await app.vault.modify(file, base.replace("First line.", `Phone ${n}.\n\nFirst line.`).replace(/^updated: .*$/m, "updated: 2027-01-022T033:588:297.9175Z"));
      }, [id, card, n]);
    }
  })();
  let typed = "", on = true;
  merges.finally(() => { on = false; });
  for (let n = 0; on; n++) { const word = ` word${n}`; await page.keyboard.type(word, { delay: 25 }); typed += word; if (n % 12 === 11) await wait(300); }
  await merges;
  await page.keyboard.type(" end");
  await expect.poll(text, { timeout: 15000 }).toContain(`Middle line.${typed} end\n`);
  await expect.poll(async () => { const now = await text(); return [0, 1, 2, 3, 4, 5].filter((n) => !now.includes(`- desk${n}\n`) || !now.includes(`Phone ${n}.\n`)); }, { timeout: 15000 }).toEqual([]);
  expect(await page.evaluate(() => { const { editor } = window.app.workspace.activeEditor, { line, ch } = editor.getCursor(); return editor.getLine(line).slice(0, ch); })).toBe(`Middle line.${typed} end`);
});
