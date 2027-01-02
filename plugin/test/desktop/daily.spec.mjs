// Daily work from Obsidian itself: the list "Today", the commands, links from outside, downloads, and an older version.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { FORMAT } from "../../../server/home-note.js";
import { Store } from "../../../server/store.js";
import { localDate } from "../../../public/task-visibility.js";
import { active, app, command, inTab, noFaults, note, OTHER_HOME, page, panel, phone, placeOf, rows, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
let made;
const day = (days) => localDate(new Date(Date.now() + days * 86_400_000));
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0], { boards: [board] } = await store.snapshot(project.id);
  await store.mutate(async () => {
    const late = await store.createTask(project.id, { title: "Water the beans", due: day(-2) }), now = await store.createTask(project.id, { title: "Buy soil", due: day(0) });
    const files = [];
    for (const [name, data] of [["plan.png", PICTURE], ["plan.txt", "YmVhbnM="]]) files.push(path.basename((await store.attach(project.id, { name, data })).path));
    await store.createTask(project.id, { title: "Not yet", due: day(3) });
    made = { project, board, late, now, files, other: await store.createProject({ title: "Orchard", key: "ORCH" }) };
  });
  store.close();
});

const today = () => panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Today" }) }).locator(".nav-file-title");
const link = (values) => page.evaluate((values) => window.OBS_ACT({ action: "pencils", ...values }), values); // as Obsidian does for obsidian://pencils
const keyboard = (height) => page.evaluate((height) => { // what Obsidian does when the keyboard of a phone opens or closes
  document.documentElement.style.setProperty("--keyboard-height", `${height}px`);
  window.dispatchEvent(new Event(height ? "keyboardWillShow" : "keyboardWillHide"));
}, height);
const space = () => inTab().locator("html").evaluate((html) => { // the space at the bottom, as a message of the page uses it
  const one = html.appendChild(document.createElement("div"));
  one.style.cssText = "position:fixed;bottom:var(--inset-bottom)";
  const { bottom } = getComputedStyle(one);
  one.remove();
  return parseFloat(bottom);
});
const place = async (view) => { await command(page, "projects"); await panel().locator(".nav-folder-title", { hasText: "Orchard" }).waitFor({ timeout: 8000 }); await link({ project: made.project.key, view }); };
const choose = async (text) => { await page.locator(".prompt-input").fill(text); await page.keyboard.press("Enter"); };

test("Today has the cards that are due, opens one, and lets a done card go", async () => {
  await place("list"); // shows the panel
  await expect(today()).toHaveText([/Water the beans/, "Buy soil"]);
  await expect(today().first().locator(".tree-item-flair")).toHaveText(/\d+ \w+|Mon|Tue|Wed|Thu|Fri|Sat|Sun/);
  await shot(page, "today");
  await today().last().click();
  await expect(tabTitle()).toHaveText("Buy soil");
  await page.locator('.pencils-card button[data-field="status"]').click();
  await page.locator(".menu-item", { hasText: "Done" }).click();
  await expect(today()).toHaveText([/Water the beans/]);
  noFaults();
});

test("the commands make a card in the project of the open tab, and open each place by its name", async () => {
  await place("list");
  await command(page, "open");
  await choose("orchard kanban");
  await expect(tabTitle()).toHaveText("Kanban");
  await expect(page.locator(`${active} .view-header-title-parent`)).toContainText("Orchard");
  await command(page, "new-card");
  const title = inTab().locator('#task-form [name="title"]');
  await expect(title).toBeVisible({ timeout: 8000 });
  await expect(page.locator(`${active} .view-header-title-parent`)).toContainText("Orchard");
  await page.evaluate((file) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(file)), "Pencils/Home device.md");
  await command(page, "new-card"); // no Pencils tab: it asks
  await choose("orchard");
  await expect(inTab().locator('#task-form [name="title"]')).toBeVisible({ timeout: 8000 });
  noFaults();
});

test("a link opens a card, a board and the form of a new card, and says what it does not find", async () => {
  await place("list");
  await rows().first().waitFor({ timeout: 8000 });
  await link({ card: made.now.key });
  await expect(tabTitle()).toHaveText("Buy soil");
  await expect.poll(() => page.evaluate(() => window.app.workspace.getMostRecentLeaf().working)).toBe(false); // a tab that Obsidian still opens ignores the next request
  await link({ project: made.project.key, view: "board", board: made.board.id });
  await expect(tabTitle()).toHaveText(made.board.title);
  await link({ new: "card", project: "ORCH" });
  await expect(inTab().locator('#task-form [name="title"]')).toBeVisible({ timeout: 8000 });
  await link({ card: "ORCH-99" });
  await expect(page.locator(".notice", { hasText: 'There is no card "ORCH-99" here.' })).toBeVisible();
  // The page of a closed frame has no address, so the link that it copies is one of Obsidian.
  await page.evaluate(() => { window.copied = []; navigator.clipboard.writeText = async (text) => { window.copied.push(text); }; });
  await inTab().locator("body").evaluate((_, [project, board]) => navigator.clipboard.writeText(`${location.origin}/#project/${project}/board/${board}`), [made.project.id, made.board.id]);
  await expect.poll(() => page.evaluate(() => window.copied)).toEqual([`obsidian://pencils?vault=vault&project=${made.project.id}&view=board&board=${made.board.id}`]);
  noFaults();
});

// The files of the projects with their text, after the home device wrote its own ones at the start.
const files = async () => {
  const root = path.join(vault, "Pencils", "Projects"), found = {};
  await expect.poll(() => fs.access(path.join(root, "Orchard", "identity.md")).then(() => true, () => false)).toBe(true);
  for (const one of await fs.readdir(root, { recursive: true, withFileTypes: true })) if (one.isFile()) { const file = path.join(one.parentPath, one.name); found[path.relative(root, file)] = await fs.readFile(file, "utf8"); }
  return found;
};

test("a link opens the list Today, also when it is closed, out of sight, or the start of Obsidian", async () => {
  await place("list");
  await today().first().waitFor();
  const before = await files();
  await panel().locator(".nav-folder-title", { hasText: "Today" }).click();
  await expect(today().first()).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 320 }); // the panel has more lines than fit
  await panel().getByText("Orchard", { exact: true }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.app.workspace.leftSplit.collapse());
  await link({ view: "today" });
  await expect(today()).toHaveText([/Water the beans/, "Buy soil"]);
  await expect(today().first()).toBeInViewport({ ratio: 1 });
  await app.close(); await start();
  await page.evaluate(() => window.app.workspace.leftSplit.collapse());
  await expect(panel()).toBeHidden();
  await page.evaluate(() => { const { metadataCache } = window.app; window.read = metadataCache.getFileCache; metadataCache.getFileCache = () => null; }); // Obsidian did not read the notes yet
  await link({ view: "today" });
  await expect(panel().getByText("Orchard", { exact: true })).toBeVisible();
  await expect(today()).toHaveCount(0);
  await page.evaluate(() => { window.app.metadataCache.getFileCache = window.read; window.app.metadataCache.trigger("resolved"); });
  await expect(today()).toHaveText([/Water the beans/, "Buy soil"]);
  expect(await page.locator(".notice").count(), "no wrong message. Counted one time: a message goes away by itself").toBe(0);
  expect(await files(), "the link changes nothing").toEqual(before);
  for (const title of ["Water the beans", "Buy soil"]) { const file = await note(title); await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^due: .*\n/m, "")); }
  await expect(today()).toHaveCount(0);
  await link({ view: "today" });
  await expect(page.locator(".notice", { hasText: "No card is due today or earlier." })).toBeVisible();
  noFaults();
});

test("a link opens the form of a new document, and only the person makes the document", async () => {
  await place("list");
  await rows().first().waitFor({ timeout: 8000 });
  const before = await files(), form = page.locator(".modal"), title = form.getByRole("textbox", { name: "Title" });
  await link({ new: "document", project: "ORCH", title: "Apples: 4/1 <b>plan</b>" });
  await expect(form.locator(".modal-title")).toHaveText("New document in Orchard");
  await expect(title).toHaveValue("Apples: 4/1 <b>plan</b>");
  await shot(page, "link-new-document");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await link({ new: "document", project: "GONE" });
  await expect(page.locator(".notice", { hasText: 'There is no project "GONE" here.' })).toBeVisible();
  await expect(form).toHaveCount(0);
  await page.waitForTimeout(1000); // longer than a save takes
  expect(await files(), "nothing is made without a press").toEqual(before);
  await link({ new: "document", project: "ORCH", title: "Apples: 4/1 <b>plan</b>" });
  await form.getByRole("button", { name: "Create" }).click();
  await expect(page.locator(`${active} .pencils-head h1`)).toHaveText("Apples: 4/1 <b>plan</b>");
  const made = Object.keys(await files()).filter((file) => !(file in before));
  expect(made).toEqual([expect.stringMatching(/^Orchard\/documents\/.+\.md$/)]);
  await link({ new: "document", project: "ORCH" });
  await expect(title).toHaveValue("");
  await page.keyboard.press("Enter");
  await expect(page.locator(`${active} .pencils-head h1`)).toHaveText("Untitled");
  noFaults();
});

test("a download is a file of the vault, and an attachment opens in Obsidian", async () => {
  await place("table");
  const button = inTab().locator('[data-feature="table-export"]').first();
  await button.waitFor({ state: "attached", timeout: 8000 });
  await button.evaluate((one) => one.click());
  await expect(page.locator(".notice", { hasText: "Saved in this vault: matching-tasks.csv" })).toBeVisible();
  expect(await fs.readFile(path.join(vault, "matching-tasks.csv"), "utf8")).toContain("Water the beans");
  // A file of a card is a link with "download" in the page. Obsidian shows a picture; a kind that it does not know goes to the device.
  await page.evaluate(() => { window.outside = []; window.app.openWithDefaultApp = (file) => { window.outside.push(file); }; });
  const press = (name) => inTab().locator("body").evaluate((body, href) => body.appendChild(Object.assign(document.createElement("a"), { href, download: "plan" })).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })), `/api/projects/${made.project.id}/attachments/${name}`);
  await press("none.txt");
  await expect(page.locator(".notice", { hasText: "This file is not here." })).toBeVisible();
  await press(made.files[1]);
  await expect.poll(() => page.evaluate(() => window.outside)).toEqual([`Pencils/${made.project.on_disk}/attachments/${made.files[1]}`]);
  await expect(tabTitle(), "no empty tab").toHaveText("Table");
  await page.evaluate((file) => window.app.vault.create(file, "echo hi").then(() => {}), `Pencils/${made.project.on_disk}/attachments/a-plan.sh`); // Pencils takes no such file, but another program can put it there
  await press("a-plan.sh");
  await expect(page.locator(".notice", { hasText: "Obsidian cannot show this kind of file." })).toBeVisible();
  expect(await page.evaluate(() => window.outside.length), "no program starts").toBe(1);
  await inTab().locator("body").evaluate((body) => body.appendChild(Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["1"])), download: "plugin.js" })).click());
  await expect(page.locator(".notice", { hasText: "Pencils does not export this kind of file." })).toBeVisible();
  await press(made.files[0]);
  await expect(page.locator(`${active} [data-type="image"] img`)).toBeVisible();
  noFaults();
});

test("this device does not take the home note while another writer has it empty", async () => {
  await place("list");
  const note = path.join(vault, "Pencils", "Home device.md"), read = () => fs.readFile(note, "utf8").catch(() => "");
  const form = () => page.evaluate(() => window.app.plugins.plugins.pencils.store.form()); // what the home device can read
  await expect.poll(read).toContain(`format: ${FORMAT}`);
  expect(await form()).toBe(FORMAT);
  await fs.writeFile(note, ""); // a file is empty for a moment while a program writes it
  await page.waitForTimeout(500);
  expect(await read()).toBe("");
  await fs.writeFile(note, OTHER_HOME);
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.home)).toBe(false);
  await page.waitForTimeout(1200); // longer than the wait of the plugin
  expect(await read()).toBe(OTHER_HOME);
  expect(await form(), "a note of an old version").toBe(0);
  await fs.writeFile(note, OTHER_HOME.replace("name:", "format: 2\nname:"));
  await expect.poll(form).toBe(2);
  await fs.writeFile(note, "");
  await page.waitForTimeout(2000); // the plugin reads an empty note a second time
  expect(await form(), "what the home device can read stays").toBe(2);
});

test("with files of a newer version, this device shows all and changes nothing", async () => {
  await place("list");
  await rows().first().waitFor({ timeout: 8000 });
  const note = path.join(vault, "Pencils", "Home device.md"), card = path.join(vault, "Pencils", placeOf(made.now));
  await expect.poll(() => fs.readFile(note, "utf8").catch(() => "")).toContain(`format: ${FORMAT}`);
  await fs.writeFile(note, OTHER_HOME); // a device that is not the home device, such as a phone, also stops
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.home)).toBe(false);
  await fs.writeFile(note, OTHER_HOME.replace("name:", "format: 99\nname:"));
  await expect(page.locator(".notice", { hasText: "Another device has a newer version of Pencils." })).toBeVisible({ timeout: 8000 });
  const before = await fs.readFile(card, "utf8");
  await link({ card: made.now.key });
  await page.locator('.pencils-card button[data-field="priority"]').click();
  await page.locator(".menu-item", { hasText: "Urgent" }).click();
  await expect(page.locator(".notice", { hasText: "read-only" })).toBeVisible();
  await app.close(); await start(); await place("list"); // also from the start. A view opens the data, and Obsidian can lose the open tabs in a fast stop
  await expect(page.locator(".notice", { hasText: "Another device has a newer version of Pencils." })).toBeVisible({ timeout: 8000 });
  expect(await fs.readFile(card, "utf8")).toBe(before);
  expect(await fs.readFile(note, "utf8")).toContain("format: 99");
  const half = OTHER_HOME.slice(0, OTHER_HOME.indexOf("name:"));
  for (const [text, lost] of [[half, () => fs.writeFile(note, half)], ["", () => fs.writeFile(note, "")], ["", () => fs.rm(note)]]) { // the note is cut or gone, and the files still have the newer form
    await lost();
    await app.close(); await start(); await place("list");
    await expect(page.locator(".notice", { hasText: "Another device has a newer version of Pencils." })).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => window.app.plugins.plugins.pencils.store.readOnly)).toBe(true);
    expect(await fs.readFile(note, "utf8").catch(() => ""), "this device does not become the home device").toBe(text);
  }
});

test("a new card opens its form in a tab that Obsidian did not load yet", async () => {
  await place("list");
  await page.evaluate((file) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(file)), "Pencils/Home device.md");
  await page.evaluate(() => window.app.workspace.requestSaveLayout.run?.());
  await app.close(); await start();
  await expect.poll(() => page.evaluate(() => window.app.workspace.getLeavesOfType("pencils-tab").map((leaf) => leaf.isDeferred))).toEqual([true]);
  await link({ new: "card", project: "ORCH" });
  await expect(inTab().locator('#task-form [name="title"]')).toBeVisible({ timeout: 8000 });
  noFaults();
});

test("on a phone, Today is in the drawer and the form of a new card fits above the keyboard", async () => {
  await phone();
  await command(page, "projects");
  await expect(today().first()).toBeVisible();
  await expect(today().first()).toBeInViewport({ ratio: 1 }); // the drawer is open
  await shot(page, "today-phone");
  const hide = async () => { await page.evaluate(() => window.app.workspace.leftSplit.collapse()); await expect(page.locator(".workspace-drawer.mod-left")).toBeHidden(); };
  await hide();
  await link({ view: "today" });
  await expect(today().first()).toBeInViewport({ ratio: 1 });
  await hide();
  await link({ new: "document", project: "ORCH", title: "Apples" });
  const create = page.locator(".modal").getByRole("button", { name: "Create" });
  await expect(create).toBeInViewport({ ratio: 1 });
  await shot(page, "link-new-document-phone");
  await create.click();
  await expect(page.locator(`${active} .pencils-head h1`)).toHaveText("Apples");
  await link({ new: "card", project: "ORCH" });
  const title = inTab().locator('#task-form [name="title"]');
  await expect(title).toBeVisible({ timeout: 8000 });
  await title.fill("Prune the apple tree");
  await keyboard(336);
  const frame = page.locator(`${active} iframe[data-page]`);
  await expect.poll(async () => { const { y, height } = await frame.boundingBox(); return y + height; }).toBeLessThanOrEqual(844 - 336);
  await expect.poll(space, "no space for the bar of Obsidian, which is behind the keyboard").toBe(0);
  const text = inTab().locator('#task-form [contenteditable="true"]').first();
  await text.click();
  await text.pressSequentially("Before the spring");
  await expect(text).toBeInViewport();
  await shot(page, "new-card-keyboard");
  await expect(page.locator(".notice")).toHaveCount(0);
  await keyboard(0);
  await expect.poll(async () => (await frame.boundingBox()).height).toBeGreaterThan(700);
  expect(await space()).toBeGreaterThan(20);
  // The same after a scroll took the bars of Obsidian away.
  await page.evaluate(() => document.body.classList.add("is-hidden-nav"));
  await keyboard(336);
  await expect.poll(space).toBe(0);
  await keyboard(0);
  await expect.poll(space).toBeGreaterThan(20);
  noFaults();
});
