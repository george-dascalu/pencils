import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, app, inTab, lines, openPlace, page, placeOf, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let made;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64");
const files = async () => Object.fromEntries(await Promise.all((await fs.readdir(path.join(vault, "Pencils"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile() && one.name !== "Home device.md" && !one.parentPath.endsWith("versions") && !one.name.startsWith("saving.")).map((one) => path.join(one.parentPath, one.name)).sort().map(async (file) => [path.relative(vault, file), `${(await fs.stat(file)).mtimeMs}`])));
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0], { tasks, boards } = await store.snapshot(project.id);
  const parent = tasks.find((one) => !one.parent && !tasks.some(({ parent }) => parent === one.id)), board = boards[0]; // the order of cards from the same moment differs
  await store.mutate(async () => {
    const child = await store.createTask(project.id, { title: "A small part", parent: parent.id });
    const { path: file } = await store.attach(project.id, { name: "dot.png", data: png.toString("base64") });
    await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [...board.nodes, { id: "pic1", type: "image", src: file, x: 0, y: 0, w: 60, h: 90, text: "Dot" }] });
    made = { parent, child, board, file };
  });
  store.close();
});

test("a picture on a board shows in the closed frame", async () => {
  await openPlace(made.board.title);
  const image = inTab().locator('.board-node img[alt="Dot"]');
  await expect(image).toHaveAttribute("src", /^blob:/, { timeout: 10000 });
  expect(await image.evaluate((one) => [one.naturalWidth, one.naturalHeight])).toEqual([2, 3]);
  expect(lines.filter((line) => /^uncaught|FAILED/.test(line))).toEqual([]);
});
test("a card note has its fields above the text and its subtasks below it, and no file changes", async () => {
  const before = await files();
  await openPlace("List");
  await inTab().locator(".task-row").first().waitFor({ timeout: 10000 });
  await inTab().locator(".task-row", { hasText: made.parent.title }).locator('[data-action="task-open"]:visible').first().click();
  const note = page.locator(`${active} .pencils-card, .pencils-card`).first(), head = note.locator(".cm-sizer > .pencils-head"), foot = note.locator(".cm-sizer > .pencils-foot");
  await expect(head.locator("h1")).toHaveText(made.parent.title);
  await expect(head).toContainText(made.parent.key);
  const place = note.locator(".view-header-title-container"); // the file has no name that a person knows
  await expect(place).toHaveAttribute("data-place", "A little more possibility /");
  await expect(place).toHaveAttribute("data-name", made.parent.key);
  await expect(place.locator(".view-header-title")).toBeHidden();
  for (const kind of ["", "is-mobile"]) { // Obsidian hides the end of this part on an iPad
    if (kind) await page.evaluate((name) => document.body.addClass(name), kind);
    expect(await place.evaluate((one) => ["::before", "::after"].map((part) => getComputedStyle(one, part).display)), kind).toEqual(["block", "block"]);
  }
  await page.evaluate(() => document.body.removeClass("is-mobile"));
  await expect(foot).toContainText("Subtasks 0 of 1");
  await expect(note.locator(".cm-sizer > .metadata-container")).toBeHidden();
  await shot(page, "card-note");
  const boxes = await page.evaluate(() => ["head", "foot"].map((name) => document.querySelector(`.cm-sizer > .pencils-${name}`).getBoundingClientRect().top).concat(document.querySelector(".pencils-card .cm-content").getBoundingClientRect().top));
  expect(boxes[0]).toBeLessThan(boxes[2]); expect(boxes[2]).toBeLessThan(boxes[1]);
  await page.evaluate(() => window.app.commands.executeCommandById("markdown:toggle-preview"));
  await expect(note.locator(".markdown-preview-sizer .pencils-head h1")).toBeVisible();
  await expect(note.locator(".markdown-preview-sizer .pencils-foot")).toBeVisible();
  await shot(page, "card-note-reading");
  await page.evaluate(() => window.app.commands.executeCommandById("markdown:toggle-preview"));
  await foot.getByText(made.child.title).click();
  await expect(note.locator(".cm-sizer > .pencils-head h1")).toHaveText(made.child.title);
  await expect(note.locator(".cm-sizer > .pencils-head")).toContainText(`↑ ${made.parent.title}`);
  expect(await files()).toEqual(before);
  expect(lines.filter((line) => /^uncaught|FAILED/.test(line))).toEqual([]);
});
test("the subtasks come into the reading view also when Obsidian makes the end of the note after its start", async () => {
  await openPlace("List");
  await inTab().locator(".task-row", { hasText: made.parent.title }).first().locator('[data-action="task-open"]:visible').first().click();
  await page.locator(".pencils-card .cm-sizer > .pencils-foot").first().waitFor();
  await expect.poll(() => page.evaluate(() => { // Obsidian can put the note back into its edit mode while it loads
    const { view } = window.app.workspace.activeLeaf;
    if (view.getMode?.() === "source") window.app.commands.executeCommandById("markdown:toggle-preview");
    return view.getMode?.();
  })).toBe("preview");
  const sizer = page.locator(".pencils-card .markdown-preview-sizer").first(), foot = sizer.locator(".mod-footer > .pencils-foot");
  await sizer.locator(".mod-footer").waitFor({ state: "attached" });
  await sizer.evaluate((one) => { window.end = one.querySelector(":scope > .mod-footer"); window.end.querySelector(".pencils-foot")?.remove(); window.end.remove(); window.app.workspace.trigger("layout-change"); });
  await page.waitForTimeout(300); // the plugin draws the note without its end
  await sizer.evaluate((one) => one.append(window.end));
  await expect(foot).toContainText("Subtasks 0 of 1");
  await page.evaluate(() => window.app.commands.executeCommandById("markdown:toggle-preview"));
});
test("a change of the file shows in the fields, and the plugin leaves nothing in the note when it goes off", async () => {
  await openPlace("List");
  await inTab().locator(".task-row", { hasText: made.parent.title }).first().locator('[data-action="task-open"]:visible').first().click();
  const head = page.locator(".pencils-card .cm-sizer > .pencils-head"), file = path.join(vault, "Pencils", placeOf(made.parent));
  await expect(head).toHaveCount(1);
  await head.evaluate((one) => { window.same = one; });
  await fs.appendFile(file, "One more line\n");
  await expect(page.locator(".pencils-card .cm-content")).toContainText("One more line");
  await page.waitForTimeout(400); // nothing shows that the fields stay as they are
  expect(await head.evaluate((one) => window.same === one), "a new text does not make the fields again").toBe(true);
  await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^priority: .*$/m, "priority: urgent"));
  await expect(head).toContainText("Urgent");
  await page.evaluate(() => window.app.plugins.disablePlugin("pencils"));
  await expect(page.locator(".pencils-head, .pencils-foot, .pencils-card")).toHaveCount(0);
  expect(lines.filter((line) => /^uncaught/i.test(line))).toEqual([]);
});
test("two cards that look the same keep their own subtasks, and a deleted subtask goes away", async () => {
  const store = new Store(path.join(vault, "Pencils")), { id } = (await store.list()).projects[0], twins = [];
  for (const title of ["North bed", "South bed"]) {
    const card = await store.createTask(id, { title });
    twins.push({ card, part: await store.createTask(id, { title: "Dig", parent: card.id }), other: await store.createTask(id, { title: "Plant", parent: card.id }) });
  }
  store.close();
  const show = async (card) => { await page.evaluate((name) => window.app.workspace.openLinkText(name, "", false), `Pencils/${placeOf(card)}`); await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText(card.title); };
  const foot = page.locator(".pencils-card .cm-sizer > .pencils-foot"), opened = () => page.evaluate(() => window.app.workspace.getActiveFile().path);
  await show(twins[0].card);
  await expect(foot).toContainText("Subtasks 0 of 2");
  await show(twins[1].card); // in the same tab: the subtasks look the same, and they are other cards
  await foot.getByText("Dig").click();
  await expect.poll(opened).toBe(`Pencils/${placeOf(twins[1].part)}`);
  await show(twins[1].card);
  await fs.rm(path.join(vault, "Pencils", placeOf(twins[1].other)));
  await expect(foot).toContainText("Subtasks 0 of 1");
  await expect(foot.getByText("Plant")).toHaveCount(0);
});
test("a plugin that goes off while it opens writes no index later", async () => {
  await page.evaluate(async () => {
    const { plugins, commands, vault: { adapter } } = window.app, { read } = adapter, gate = () => { let open; const wait = new Promise((done) => { open = done; }); return { open, wait }; }, asked = gate(), answer = gate();
    await plugins.disablePlugin("pencils");
    adapter.read = async function (file, ...rest) { if (file.endsWith("index.json")) { asked.open(); await answer.wait; } return read.call(this, file, ...rest); };
    await plugins.enablePlugin("pencils");
    commands.executeCommandById("pencils:projects");
    await asked.wait;
    await plugins.disablePlugin("pencils");
    await adapter.remove(".obsidian/plugins/pencils/index.json").catch(() => {}); // the start before this one can have written it
    adapter.read = read;
    answer.open();
  });
  await page.waitForTimeout(5500); // there is no state to wait for: nothing must happen
  await expect(fs.access(path.join(vault, ".obsidian", "plugins", "pencils", "index.json"))).rejects.toThrow("ENOENT");
});
test("1,300 cards: the first start and the second", async () => {
  await app.close();
  const folder = path.join(vault, "Pencils", "Projects"), [name] = await fs.readdir(folder), [, project, key] = /^id: (.+)$[^]*^key: (.+)$/m.exec(await fs.readFile(path.join(folder, name, "project.md"), "utf8"));
  for (let n = 100; n < 1400; n++) await fs.writeFile(path.join(folder, name, "tasks", `Card ${n}.md`), `---\nid: t-${String(n).padStart(8, "0")}\nkind: task\nproject: ${project}\ntitle: Card ${n}\ntype: task\nstatus: backlog\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\ncreated: 2026-12-30T14:43:15.062Z\nupdated: 2026-12-30T14:43:15.063Z\nnumber: ${n}\nkey: ${key}-${n}\n---\n## Steps\n- [ ] Dig\n- [ ] Plant ${n}\n`);
  for (const turn of ["first", "second"]) {
    await start();
    const from = Date.now();
    await openPlace("List");
    await inTab().locator(".task-row").first().waitFor({ timeout: 15000 });
    const shown = Date.now() - from;
    await page.evaluate(() => window.app.plugins.plugins["pencils"].saveIndex());
    console.log(turn, "start with 1,300 cards:", shown, "ms to the list,", JSON.stringify(await page.evaluate(() => { const { kept, store } = window.app.plugins.plugins["pencils"]; return { kept, ...store.calls }; })));
    if (turn === "first") await app.close();
  }
});

const openNote = async (file) => {
  await openPlace("List"); // the plugin is ready
  await page.evaluate((name) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(name), { active: true }), `Pencils/${file}`);
  return page.locator(`${active} .pencils-card`);
};

test("a field that the project turned off does not show on its cards", async () => {
  const file = path.join(vault, "Pencils", path.dirname(placeOf(made.parent)), "..", "project.md"), text = await fs.readFile(file, "utf8");
  expect(text).toMatch(/^schema:\n/m);
  await fs.writeFile(file, text.replace(/^schema:\n/m, "schema:\n  off:\n    - priority\n"));
  await fs.writeFile(path.join(vault, "Pencils", placeOf(made.parent)), (await fs.readFile(path.join(vault, "Pencils", placeOf(made.parent)), "utf8")).replace(/^priority: .*$/m, "priority: urgent"));
  const head = (await openNote(placeOf(made.parent))).locator(".cm-sizer > .pencils-head");
  await expect(head.locator('[data-field="status"]')).toHaveCount(1);
  await expect(head.locator('[data-field="priority"]')).toHaveCount(0);
});

test("a change of a field keeps the cursor, the scroll position and the typed text", async () => {
  await fs.appendFile(path.join(vault, "Pencils", placeOf(made.parent)), Array.from({ length: 200 }, (_, n) => `\nLine ${n} of a long text.\n`).join(""));
  const note = await openNote(placeOf(made.parent)), head = note.locator(".cm-sizer > .pencils-head");
  await expect(head).toHaveCount(1);
  await page.evaluate(() => {
    const { editor } = window.app.workspace.activeEditor, line = editor.getValue().split("\n").indexOf("Line 100 of a long text.");
    editor.focus();
    editor.setCursor({ line, ch: 9 });
    editor.scrollIntoView({ from: { line, ch: 9 }, to: { line, ch: 9 } }, true);
  });
  await page.waitForTimeout(300); // the editor measures the lines that it now draws
  await page.keyboard.type("TYPED ");
  const where = () => page.evaluate(() => ({ cursor: window.app.workspace.activeEditor.editor.getCursor(), top: document.querySelector(".workspace-leaf.mod-active .cm-scroller").scrollTop }));
  const before = await where();
  expect(before.top).toBeGreaterThan(1000);
  await page.evaluate(() => window.app.fileManager.processFrontMatter(window.app.workspace.getActiveFile(), (fields) => { fields.priority = "urgent"; fields.assignee = "Somebody With A Long Name"; }));
  await expect(head).toContainText("Urgent");
  await page.waitForTimeout(500); // the editor takes the new file, and saves
  const after = await where();
  expect(after.cursor).toEqual(before.cursor);
  expect(Math.abs(after.top - before.top)).toBeLessThan(5);
  await expect.poll(() => fs.readFile(path.join(vault, "Pencils", placeOf(made.parent)), "utf8")).toContain("Line 100 TYPED of a long text.");
  expect(await fs.readFile(path.join(vault, "Pencils", placeOf(made.parent)), "utf8")).toContain("priority: urgent");
});

test("Obsidian's commands for properties show no list on a card, and still do on a note", async () => {
  const card = await openNote(placeOf(made.parent)), run = (id) => page.evaluate((name) => window.app.commands.executeCommandById(name), id);
  await expect(card.locator(".cm-sizer > .pencils-head")).toHaveCount(1);
  expect(await run("markdown:add-metadata-property")).toBe(true);
  await page.waitForTimeout(400);
  await expect(card.locator(".metadata-container:visible")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(async () => { await window.app.workspace.getLeaf("tab").openFile(await window.app.vault.create("Plain.md", "---\na: 1\n---\nText\n"), { active: true }); });
  await run("markdown:add-metadata-property");
  await expect(page.locator(`${active} .metadata-container`)).toBeVisible();
});

test("source mode shows the fields of a card as text, below the head", async () => {
  const note = await openNote(placeOf(made.parent));
  await page.evaluate(() => { const leaf = window.app.workspace.getMostRecentLeaf(), state = leaf.getViewState(); return leaf.setViewState({ ...state, state: { ...state.state, mode: "source", source: true } }); });
  await expect(note.locator(".markdown-source-view:not(.is-live-preview) .cm-content")).toContainText("kind: task");
  await expect(note.locator(".cm-sizer > .pencils-head h1")).toBeVisible();
  await shot(page, "card-note-source");
});

test("a note that Pencils does not take as a card shows its properties and the reason", async () => {
  const at = (file) => path.join(vault, "Pencils", file), child = await fs.readFile(at(placeOf(made.child)), "utf8"), copy = placeOf(made.parent).replace(".md", " (conflicted copy).md");
  await fs.writeFile(at(placeOf(made.child)), child.replace(/^status: .*$/m, "status: nowhere"));
  const other = placeOf(made.parent).replace("/tasks/", " copy/tasks/"), late = path.join(path.dirname(placeOf(made.parent)), "../documents/d-late0002.md");
  for (const file of [other, late]) await fs.mkdir(path.dirname(at(file)), { recursive: true });
  await fs.copyFile(at(placeOf(made.parent)), at(other)); // a copy of the folder has the same file name too
  await fs.writeFile(at(late), `---\nid: d-late0002\nkind: document\nproject: ${made.parent.project}\n---\nNo title\n`);
  for (const [file, reason] of [[placeOf(made.child), "Invalid status"], [other, null], [late, "A title between 1 and 300 characters is required."]]) {
    await expect((await openNote(placeOf(made.parent))).locator(".cm-sizer > .pencils-head h1")).toHaveText(made.parent.title);
    await page.evaluate((name) => window.app.workspace.activeLeaf.openFile(window.app.vault.getAbstractFileByPath(name)), `Pencils/${file}`);
    await expect(page.locator(`${active} .metadata-container`).first(), file).toBeVisible();
    await expect(page.locator(`${active} .pencils-head h1`), "no head of the card before it").toHaveCount(0);
    await expect(page.locator(`${active} .cm-sizer > .pencils-head .pencils-warning`), file).toHaveCount(reason ? 1 : 0);
    if (reason) await expect(page.locator(`${active} .cm-sizer > .pencils-head .pencils-warning`)).toContainText(reason);
    await expect(tabTitle(), "the tab has the name of the file").toHaveText(path.basename(file, ".md"));
  }
  await fs.copyFile(at(placeOf(made.parent)), at(copy)); // as Sync can make it: it has the ID of the card, and nobody knows which of the two is right
  await expect.poll(() => page.evaluate((name) => Boolean(window.app.vault.getAbstractFileByPath(name)), `Pencils/${copy}`)).toBe(true);
  for (const file of [copy, placeOf(made.parent)]) {
    await page.evaluate((name) => window.app.workspace.activeLeaf.openFile(window.app.vault.getAbstractFileByPath(name)), `Pencils/${file}`);
    await expect(page.locator(`${active} .cm-sizer > .pencils-head .pencils-warning`), file).toContainText("are the same card");
    await expect(page.locator(`${active} .metadata-container`).first(), file).toBeVisible();
  }
});

test("a plugin that goes off while a card waits for its fields leaves none in the other notes", async () => {
  const late = path.join(path.dirname(placeOf(made.parent)), "../documents/d-late0001.md");
  await fs.mkdir(path.dirname(path.join(vault, "Pencils", late)), { recursive: true });
  await fs.writeFile(path.join(vault, "Pencils", late), `---\nid: d-late0001\nkind: document\nproject: ${made.parent.project}\ntitle: The plan\n---\nBeans\n`);
  await openNote(late);
  await expect(page.locator(`${active} .cm-sizer > .pencils-head h1`)).toHaveText("The plan");
  await openNote(placeOf(made.parent)); // opens beside the List, so it is before the document
  await expect(page.locator(`${active} .cm-sizer > .pencils-head h1`)).toHaveText(made.parent.title);
  await page.evaluate(async () => {
    const { plugins, workspace } = window.app, { store } = plugins.plugins.pencils, own = store.snapshot;
    let open;
    const wait = new Promise((done) => { open = done; });
    store.snapshot = async function (...values) { await wait; return own.apply(this, values); };
    workspace.trigger("layout-change");
    await plugins.disablePlugin("pencils");
    open();
  });
  await page.waitForTimeout(400); // there is no state to wait for: nothing must happen
  await expect(page.locator(".pencils-head, .pencils-foot, .pencils-card")).toHaveCount(0);
});
