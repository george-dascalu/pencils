import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launch } from "./launch.mjs";
import { Store } from "../../../server/store.js";
const here = new URL(".", import.meta.url).pathname;
let scratch, vault, app, page, lines, made;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64");
const files = async () => Object.fromEntries(await Promise.all((await fs.readdir(path.join(vault, "Pencils"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name)).sort().map(async (file) => [path.relative(vault, file), `${(await fs.stat(file)).mtimeMs}`])));
test.beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-phase1-")); vault = path.join(scratch, "vault"); lines = [];
  execFileSync("node", [here + "make-vault.mjs", vault]);
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0], { tasks, boards } = await store.snapshot(project.id);
  const parent = tasks[0], board = boards[0];
  await store.mutate(async () => {
    const child = await store.createTask(project.id, { title: "A small part", parent: parent.id });
    const { path: file } = await store.attach(project.id, { name: "dot.png", data: png.toString("base64") });
    await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [...board.nodes, { id: "pic1", type: "image", src: file, x: 0, y: 0, w: 60, h: 90, text: "Dot" }] });
    made = { parent, child, board, file };
  });
  store.close();
  await start();
});
async function start() {
  app = await launch(scratch, vault); page = app.page;
  page.on("console", (message) => lines.push(`${message.type()}: ${message.text()}`)); page.on("pageerror", (error) => lines.push(`uncaught: ${error.stack || error}`));
  const trust = page.getByRole("button", { name: /Trust author and enable plugins/i });
  const loaded = () => page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"], null, { timeout: 20000 });
  await Promise.race([trust.waitFor({ state: "visible", timeout: 20000 }).then(() => trust.click()), loaded()]);
  await loaded(); await page.keyboard.press("Escape"); await page.locator(".modal-container").waitFor({ state: "detached" });
}
test.afterEach(async ({}, info) => { if (info.status !== info.expectedStatus) { console.log(lines.filter((l) => !/^(log|debug|info): \[?(Loaded|Obsidian)/.test(l)).slice(-15).join("\n")); console.log((await page.frames().at(-1).evaluate(() => document.body.innerText).catch(String)).slice(0, 600)); }
  await app?.close(); await fs.rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const panel = () => page.locator('.workspace-leaf-content[data-type="pencils-projects"]'), active = ".workspace-leaf.mod-active";
const openPlace = async (name) => { await page.evaluate(() => window.app.commands.executeCommandById("pencils:projects")); await panel().getByText(name, { exact: true }).click(); };
const inTab = () => page.frameLocator(`${active} iframe[data-page]`);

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
  await expect(foot).toContainText("Subtasks 0 of");
  await expect(note.locator(".cm-sizer > .metadata-container")).toBeHidden();
  await page.screenshot({ path: `${here}../../dist/p1-card.png` });
  const boxes = await page.evaluate(() => ["head", "foot"].map((name) => document.querySelector(`.cm-sizer > .pencils-${name}`).getBoundingClientRect().top).concat(document.querySelector(".pencils-card .cm-content").getBoundingClientRect().top));
  expect(boxes[0]).toBeLessThan(boxes[2]); expect(boxes[2]).toBeLessThan(boxes[1]);
  await page.evaluate(() => window.app.commands.executeCommandById("markdown:toggle-preview"));
  await expect(note.locator(".markdown-preview-sizer .pencils-head h1")).toBeVisible();
  await expect(note.locator(".markdown-preview-sizer .pencils-foot")).toBeVisible();
  await page.screenshot({ path: `${here}../../dist/p1-card-reading.png` });
  await page.evaluate(() => window.app.commands.executeCommandById("markdown:toggle-preview"));
  await foot.getByText(made.child.title).click();
  await expect(note.locator(".cm-sizer > .pencils-head h1")).toHaveText(made.child.title);
  await expect(note.locator(".cm-sizer > .pencils-head")).toContainText(`↑ ${made.parent.title}`);
  expect(await files()).toEqual(before);
  expect(lines.filter((line) => /^uncaught|FAILED/.test(line))).toEqual([]);
});
test("a change of the file shows in the fields, and the plugin leaves nothing in the note when it goes off", async () => {
  await openPlace("List");
  await inTab().locator(".task-row", { hasText: made.parent.title }).first().locator('[data-action="task-open"]:visible').first().click();
  const head = page.locator(".pencils-card .cm-sizer > .pencils-head"), file = path.join(vault, "Pencils", made.parent.file);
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
test("the second start reads no card again", async () => {
  await openPlace("List");
  await inTab().locator(".task-row").first().waitFor({ timeout: 10000 });
  await page.evaluate(() => window.app.plugins.plugins["pencils"].saveIndex());
  const first = await page.evaluate(() => ({ ...window.app.plugins.plugins["pencils"].store.calls }));
  await app.close(); await start();
  await openPlace("List");
  await inTab().locator(".task-row").first().waitFor({ timeout: 10000 });
  const [kept, second] = await page.evaluate(() => { const { kept, store } = window.app.plugins.plugins["pencils"]; return [kept, { ...store.calls }]; });
  console.log("calls of the first and the second start", JSON.stringify([first, kept, second]));
  expect(kept).toBeGreaterThan(8);
  expect(second.read ?? 0).toBeLessThanOrEqual(2);
});

test("1,300 cards: the first start and the second", async () => {
  await app.close();
  const folder = path.join(vault, "Pencils", "Projects"), project = (await fs.readdir(folder)).find((name) => name.startsWith("p-"));
  const key = /^key: (.+)$/m.exec(await fs.readFile(path.join(folder, project, "project.md"), "utf8"))[1];
  for (let n = 100; n < 1400; n++) await fs.writeFile(path.join(folder, project, "tasks", `t-${String(n).padStart(8, "0")}.md`), `---\nid: t-${String(n).padStart(8, "0")}\nkind: task\nproject: ${project}\ntitle: Card ${n}\ntype: task\nstatus: backlog\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\ncreated: 2026-12-30T14:43:15.062Z\nupdated: 2026-12-30T14:43:15.063Z\nnumber: ${n}\nkey: ${key}-${n}\n---\n## Steps\n- [ ] Dig\n- [ ] Plant ${n}\n`);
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
