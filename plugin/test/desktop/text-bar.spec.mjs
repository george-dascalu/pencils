// Obsidian's own toolbar for the texts of a card (F0.25-33): the owner's choice of 2 January 2027. The toolbar is drawn by iOS on an
// iPhone, so that part is the owner's check. Here Obsidian draws it itself, with the same commands.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { command, inTab, noFaults, note, openCardsIn, openPlace, page, phone, rows, shot, useObsidian } from "./obsidian.mjs";

useObsidian();
const TITLE = "Map the first user journey"; // its text is empty
const bar = () => page.locator(".mobile-toolbar"), editor = () => inTab().locator("dialog.task-dialog");
const text = () => editor().locator(".task-description .inline-rich"), row = () => editor().locator(".task-description .rich-toolbar-shell");
const file = async () => fs.readFile(await note(TITLE), "utf8");
// Obsidian 1.12 gives its buttons no name, so a button has its place in the list of the person.
const press = async (id) => {
  const at = await page.evaluate((name) => window.app.vault.getConfig("mobileToolbarCommands").indexOf(name), `editor:${id}`);
  expect(at, `${id} is in the toolbar`).toBeGreaterThanOrEqual(0);
  await bar().locator(".mobile-toolbar-options-list .mobile-toolbar-option").nth(at).click();
};
const inFrame = () => page.evaluate(() => document.activeElement.tagName);
const TOOLS = ["undo", "redo", "insert-wikilink", "toggle-bold", "toggle-highlight", "toggle-bullet-list", "set-heading-2", "toggle-blockquote", "insert-table", "toggle-keyboard"];
async function card(kind = [], tools = TOOLS) {
  await openCardsIn("A panel in the view");
  await phone(...kind);
  // Not with setConfig: Obsidian reads its file again after each write, and that can bring the older buttons back.
  await page.evaluate((ids) => { const { vault } = window.app, old = vault.getConfig; vault.getConfig = function (key) { return key === "mobileToolbarCommands" ? ids : old.call(this, key); }; }, tools.map((id) => `editor:${id}`));
  await openPlace("List");
  await rows().filter({ hasText: TITLE }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await expect(text()).toBeVisible();
}
const write = async (words) => { await text().click(); await page.keyboard.press("Control+a"); await page.keyboard.type(words); };
const selectAll = () => page.keyboard.press("Control+a");
// A text as it comes from the file, with the cursor at the end of these words.
async function saved(markdown, words) {
  await text().click();
  expect(await command(page, "text-markdown")).toBe(true);
  await editor().locator('.task-description [name="body"]').fill(markdown);
  await row().getByRole("button", { name: "Rich text" }).click();
  await text().getByText(words, { exact: true }).click();
  await page.keyboard.press("End");
  await expect(bar()).toBeVisible();
}

for (const [name, ...kind] of [["a phone"], ["an iPad", "is-tablet", 1180, 820]]) test(`on ${name} the toolbar of Obsidian has the tools of the description`, async () => {
  await card(kind);
  await expect(bar(), "no text is in edit").toHaveCount(0);
  await expect(row(), "the row of Pencils is not there").toBeHidden();
  const before = await text().boundingBox();
  await write("Plain words");
  await expect(bar()).toBeVisible();
  await expect(row()).toBeHidden();
  const after = await text().boundingBox();
  expect([after.x, after.y], "nothing moves when the edit starts").toEqual([before.x, before.y]);
  const [line, area] = [await bar().boundingBox(), await page.locator("iframe[data-page]:visible").boundingBox()];
  expect(area.y + area.height, "the toolbar covers no text").toBeLessThanOrEqual(line.y + 1);
  await expect.poll(() => inTab().locator(":root").evaluate((root) => root.style.getPropertyValue("--inset-bottom")), "and no empty strip is above it").toBe("0px");
  await selectAll();
  await press("toggle-bold");
  await expect.poll(file, { timeout: 8000 }).toContain("**Plain words**");
  expect(await inFrame(), "the text keeps the focus, so the keyboard stays").toBe("IFRAME");
  await shot(page, `text-bar-${kind[0] || "is-phone"}`);
  await press("undo");
  await expect.poll(file, { timeout: 8000 }).not.toContain("**Plain words**");
  await press("redo");
  await expect.poll(file, { timeout: 8000 }).toContain("**Plain words**");
  await press("toggle-bold");
  await press("toggle-highlight");
  await expect.poll(file, { timeout: 8000 }).toContain("==Plain words==");
  await press("toggle-highlight");
  await press("toggle-bullet-list");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+Plain words$/m);
  await press("toggle-bullet-list");
  await press("set-heading-2");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^## Plain words$/m);
  await press("toggle-blockquote");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^> /m);
  await press("toggle-blockquote"); // a second press takes it away, as in a note
  await expect.poll(file, { timeout: 8000 }).toMatch(/^Plain words$/m);
  await press("toggle-keyboard");
  await expect(bar(), "the last button ends the edit").toHaveCount(0);
  await text().click();
  await expect(bar()).toBeVisible();
  await editor().locator('[name="title"]').click();
  await expect(bar(), "a title has no tools").toHaveCount(0);
  noFaults();
});

test("a tool that a card does not have is off, and the toolbar works in a note again", async () => {
  await card();
  await write("Plain words");
  await expect(bar()).toBeVisible();
  const can = (...ids) => page.evaluate((names) => names.map((id) => window.app.commands.canExecute(window.app.commands.findCommand(`editor:${id}`))), ids);
  const dims = await page.evaluate(() => Boolean(window.app.commands.canExecute)); // Obsidian 1.12 cannot show a button as off
  if (dims) expect(await can("toggle-bold", "undo", "insert-table", "insert-callout", "toggle-comments")).toEqual([true, true, false, false, false]);
  await press("insert-table"); // it does nothing, and breaks nothing
  await expect.poll(file, { timeout: 8000 }).toContain("Plain words");
  expect(await file()).not.toContain("|");
  await page.evaluate(async () => {
    const made = await window.app.vault.create("Another note.md", "Words of a note");
    await window.app.workspace.getLeaf("tab").openFile(made, { state: { mode: "source" } });
    window.app.workspace.activeEditor.editor.focus();
  });
  await expect(bar()).toBeVisible();
  if (dims) expect(await can("toggle-bold", "insert-table")).toEqual([true, true]);
  await page.evaluate(() => window.app.workspace.activeEditor.editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 5 }));
  await press("toggle-bold");
  expect(await page.evaluate(() => window.app.workspace.activeEditor.editor.getValue())).toBe("**Words** of a note");
  noFaults();
});

test("the link button asks for a note, and the link goes to the place of the cursor", async () => {
  await card();
  await page.evaluate(() => window.app.vault.create("Another note.md", "Words of a note"));
  await write("See now");
  for (let n = 0; n < 4; n++) await page.keyboard.press("ArrowLeft");
  await press("insert-wikilink");
  await page.locator(".prompt input").fill("Another note");
  await page.locator(".prompt .suggestion-item").first().click();
  await expect.poll(file, { timeout: 8000 }).toMatch(/^See\[\[Another note\]\]\snow$/m);
  await expect(bar(), "the text has the focus again").toBeVisible();
  noFaults();
});

test("the address of a link has its field, and the full screen button does not move with it", async () => {
  await card();
  await write("Plain words");
  await selectAll();
  await page.evaluate(() => window.app.commands.executeCommandById("editor:insert-link"));
  const field = editor().getByLabel("Link URL");
  await expect(field).toBeVisible();
  await expect(editor().getByRole("button", { name: "Expand description" })).toBeHidden();
  expect(await editor().locator("#task-form").evaluate((form) => form.scrollWidth - form.clientWidth), "nothing scrolls sideways").toBeLessThanOrEqual(0);
  await field.fill("https://example.com/");
  await field.press("Enter");
  await expect.poll(file, { timeout: 8000 }).toContain("[Plain words](https://example.com/)");
  noFaults();
});

test("a note and a comment have the toolbar too", async () => {
  await card();
  await editor().getByRole("button", { name: "New note" }).click();
  const words = editor().locator(".task-note-card .inline-rich"), ours = editor().locator(".task-note-card .rich-toolbar-shell");
  await words.click();
  await page.keyboard.type("Words of a note");
  await expect(bar()).toBeVisible();
  await expect(ours).toBeHidden();
  await selectAll();
  await press("toggle-bold");
  await expect.poll(file, { timeout: 8000 }).toContain("**Words of a note**");
  await editor().getByRole("button", { name: /comments/i }).first().click();
  const comment = editor().locator("#board-comment-form");
  await comment.locator(".inline-rich").click();
  await page.keyboard.type("A comment");
  await expect(bar()).toBeVisible();
  await expect(comment.locator(".rich-toolbar-shell")).toBeHidden();
  await selectAll();
  await press("toggle-highlight");
  await expect(comment.locator("mark")).toHaveText("A comment");
  expect(await command(page, "text-preview")).toBe(true);
  await expect(comment.locator(".inline-preview")).toHaveText("A comment");
  await expect(bar()).toHaveCount(0);
  await comment.getByRole("button", { name: "Back to edit" }).click();
  await expect(comment.locator(".rich-toolbar-shell")).toBeHidden();
  noFaults();
});

test("on a phone the panel Card details keeps the row of Pencils, because it lies over the toolbar", async () => {
  await phone();
  await openPlace("List");
  await rows().filter({ hasText: TITLE }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toBeVisible();
  await command(page, "card-details");
  const panel = page.frameLocator('.workspace-leaf-content[data-type="pencils-card"] iframe[data-page]');
  await expect(panel.locator(":root")).not.toHaveAttribute("data-host-bar");
  await panel.getByRole("button", { name: "New note" }).click({ timeout: 8000 });
  await panel.locator(".task-note-card .inline-rich").click();
  await expect(panel.locator(".task-note-card .rich-toolbar-shell")).toBeVisible();
  noFaults();
});

test("Markdown is a command, and its text has the row of Pencils with the way back", async () => {
  await card();
  await write("Plain words");
  await selectAll();
  await press("toggle-bold");
  await expect(bar()).toBeVisible();
  expect(await command(page, "text-markdown")).toBe(true);
  const source = editor().locator('.task-description [name="body"]');
  await expect(source).toHaveValue(/\*\*Plain words\*\*/);
  await expect(bar()).toHaveCount(0);
  await expect(row()).toBeVisible();
  await row().getByRole("button", { name: "Rich text" }).click();
  await expect(source).toBeHidden();
  await expect(row()).toBeHidden();
  noFaults();
});

test("the full page of a description keeps its button, and a file of the paperclip goes to the card", async () => {
  await card();
  await page.evaluate(async () => { // what iOS gives the toolbar, and the emulation does not have
    window.app.mobileToolbar.keyboard = { update() {}, setMode() {}, mode: "none", insertPickedFiles() { throw new Error("FAILED: the file went to a note"); } };
    await window.app.plugins.disablePlugin("pencils");
    await window.app.plugins.enablePlugin("pencils");
  });
  await openPlace("List");
  await rows().filter({ hasText: TITLE }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await write("Plain words");
  await expect(bar()).toBeVisible();
  const full = editor().getByRole("button", { name: "Expand description" });
  await expect(full).toBeVisible();
  await full.click();
  await expect(editor().locator(".task-description[data-expanded]")).toBeVisible();
  await expect(bar(), "the toolbar stays on the full page").toBeVisible();
  await full.click();
  await page.evaluate(() => window.app.mobileToolbar.keyboard.insertPickedFiles([{ url: "data:text/plain,Hello", name: "picked.txt" }]));
  await expect(editor().locator(".task-attachment-list")).toContainText("picked.txt");
  await expect.poll(file, { timeout: 8000 }).toMatch(/\[picked\.txt\]\(/);
  expect(await file()).toContain("Plain words");
  noFaults();
});

test("Undo and Redo go through the steps of this text, and no word comes twice", async () => {
  await card();
  const title = editor().locator('[name="title"]');
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await text().click();
  await expect(bar()).toBeVisible();
  expect(await page.evaluate(() => window.app.workspace.activeEditor.editor.canUndo()), "the title has its own steps").toBe(false);
  await page.keyboard.type("Plain words");
  await selectAll();
  await press("toggle-highlight");
  await expect(text().locator("mark")).toHaveText("Plain words");
  await press("toggle-highlight");
  await expect(text().locator("mark")).toHaveCount(0);
  await press("undo");
  await expect(text().locator("mark")).toHaveText("Plain words");
  await press("undo");
  await expect(text().locator("mark")).toHaveCount(0);
  await expect(text()).toHaveText("Plain words");
  await press("undo");
  await expect(text()).toHaveText("");
  await expect(title).toHaveValue(`${TITLE}!`);
  await press("redo");
  await expect(text()).toHaveText("Plain words");
  await page.keyboard.type(" and more");
  await expect(text(), "the cursor is at the end again").toHaveText("Plain words and more");
  await page.keyboard.press("Control+z"); // a keyboard on an iPad
  await expect(text()).toHaveText("Plain words");
  await page.keyboard.press("Control+Shift+z");
  await expect(text()).toHaveText("Plain words and more");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900); // a pause ends a step
  await page.keyboard.type("two");
  await press("undo");
  await page.keyboard.type("three");
  await expect(editor().locator('.task-description [name="body"]'), "the cursor is in the empty line again").toHaveValue(/^Plain words and more\n+three\s*$/);
  noFaults();
});

test("a change of the page is no step of the person", async () => {
  await card();
  await write("Plain words");
  await selectAll();
  await press("toggle-bold");
  await press("undo");
  const can = () => page.evaluate(() => { const { editor } = window.app.workspace.activeEditor; return [editor.canUndo(), editor.canRedo()]; });
  await expect.poll(can).toEqual([true, true]);
  await text().evaluate((one) => { one.firstElementChild ? one.firstElementChild.setAttribute("data-again", "") : one.normalize(); one.append(document.createTextNode("\n")); }); // as after an upload, which draws the text again
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(200);
  expect(await can(), "Redo is still there").toEqual([true, true]);
  await press("redo");
  await expect(text().locator("b, strong")).toHaveText("Plain words");
  noFaults();
});

test("with two tabs of Pencils, only the one with the focus has the toolbar", async () => {
  await card(["is-tablet", 1180, 820]);
  await text().click();
  await page.evaluate(async () => {
    const { workspace } = window.app, first = workspace.activeLeaf;
    window.first = first.view;
    const other = workspace.createLeafBySplit(first, "vertical");
    await other.setViewState(first.getViewState());
    workspace.setActiveLeaf(other, { focus: true });
  });
  await rows().filter({ hasText: "Sketch the project dashboard" }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await text().click();
  await expect(bar()).toBeVisible();
  const mine = () => page.evaluate(() => { const was = []; const old = window.first.send; window.first.send = (data) => { if (data.tool) was.push(data.tool); return old.call(window.first, data); }; window.app.workspace.activeEditor.editor.undo(); window.first.send = old; return was; });
  await page.evaluate(() => window.first.receive({ text: { on: [], block: "p", id: "x" } }));
  expect(await mine(), "no tool goes to the other card").toEqual([]);
  noFaults();
});

test("the lists, the quotes and the code of a file stay correct in the file", async () => {
  await card([], ["indent-list", "unindent-list", "toggle-checklist-status", "toggle-blockquote", "insert-codeblock"]);
  await saved("- one\n- two\n- three", "two");
  await press("indent-list");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+one\n\s{2,}-\s+two\n-\s+three$/m);
  await press("unindent-list");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+one\n-\s+two\n-\s+three$/m);
  await saved("- one\n    - two\n    - three", "two");
  await press("unindent-list");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+one\n-\s+two\n\s{2,}-\s+three$/m);
  await saved("- [x] Buy milk", "Buy milk");
  await press("toggle-checklist-status");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+\[ \] Buy milk$/m);
  await press("toggle-checklist-status");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^-\s+\[x\] Buy milk$/m);
  await saved("> Saved words", "Saved words");
  await press("toggle-blockquote");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^Saved words$/m);
  await press("indent-list"); // no list: nothing changes
  await page.keyboard.type(" stay");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^Saved words stay$/m);
  await saved("- one\n- two\n    - three\n    - four", "four");
  await text().evaluate((one) => {
    const words = document.createTreeWalker(one, NodeFilter.SHOW_TEXT), found = {};
    while (words.nextNode()) found[words.currentNode.data.trim()] = words.currentNode;
    getSelection().setBaseAndExtent(found.two, 0, found.four, 4);
  });
  await press("indent-list");
  await expect.poll(file, { message: "the items in an item go with it", timeout: 8000 }).toMatch(/^-\s+one\n(\s+)-\s+two\n(\s+)-\s+three\n\2-\s+four$/m);
  await saved("> ## Title of it", "Title of it");
  await press("toggle-blockquote");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^## Title of it$/m);
  await saved("> ## Title of it", "Title of it");
  await page.evaluate(() => window.app.workspace.activeEditor.editor.setHeading(0));
  await expect.poll(file, { timeout: 8000 }).toMatch(/^> Title of it$/m);
  await page.evaluate(() => window.app.workspace.activeEditor.editor.setHeading(0));
  await page.keyboard.type("!");
  await expect.poll(file, { message: "a quote without a heading stays", timeout: 8000 }).toMatch(/^> Title of it!$/m);
  const language = () => page.evaluate(() => window.app.workspace.activeEditor.editor.getCodeBlockLanguage());
  expect(await language()).toBe(null);
  await saved("```\nline one\nline two\n```", "line one line two");
  expect(await language(), "the Aa keyboard adds a new block only when there is none").toBe("");
  await press("insert-codeblock");
  await expect.poll(file, { timeout: 8000 }).toMatch(/^line one\s*\nline two$/m);
  noFaults();
});

test("the heading button opens its menu in a card, and then in a note too", async () => {
  await card([], ["set-heading", "insert-callout", "insert-mathblock"]);
  await write("Plain words");
  await expect(bar(), "a callout in the toolbar does not stop it").toBeVisible();
  await press("set-heading");
  await page.locator(".menu .menu-item", { hasText: "Heading 2" }).click();
  await expect.poll(file, { timeout: 8000 }).toMatch(/^## Plain words$/m);
  await page.evaluate(async () => {
    const made = await window.app.vault.create("Another note.md", "Words");
    await window.app.workspace.getLeaf("tab").openFile(made, { state: { mode: "source" } });
    window.app.workspace.activeEditor.editor.focus();
  });
  await expect(bar()).toBeVisible();
  await press("set-heading");
  await page.locator(".menu .menu-item", { hasText: "Heading 2" }).click();
  await expect.poll(() => page.evaluate(() => window.app.workspace.activeEditor.editor.getValue())).toBe("## Words");
  noFaults();
});

test("a file of the paperclip goes only to the text that asked for it, and a lost file has a message", async () => {
  await card();
  await page.evaluate(async () => {
    window.app.mobileToolbar.keyboard = { update() {}, setMode() {}, mode: "none", insertPickedFiles() { throw new Error("FAILED: the file went to a note"); } };
    await window.app.plugins.disablePlugin("pencils");
    await window.app.plugins.enablePlugin("pencils");
  });
  const open = async (title) => {
    await rows().filter({ hasText: title }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
    await text().click();
    await expect(bar()).toBeVisible();
  };
  const pick = (...files) => page.evaluate((all) => window.app.mobileToolbar.keyboard.insertPickedFiles(all), files.map(([name, url = "data:text/plain,Hello"]) => ({ name, url })));
  const list = editor().locator(".task-attachment-list"), notice = page.locator(".notice");
  await openPlace("List");
  await open(TITLE);
  await page.evaluate(() => { const { activeEditor } = window.app.workspace; activeEditor.editor.blur(); }); // the window of iOS took the focus
  await expect(bar()).toHaveCount(0);
  await pick(["after.txt"]);
  await expect(list).toContainText("after.txt");
  await text().click();
  await pick(["gone.txt", "data:broken"], ["good.txt"]);
  await expect(list).toContainText("good.txt");
  await expect(notice).toContainText("gone.txt");
  await text().click();
  await page.evaluate(() => { const old = window.fetch; window.fetch = async (...a) => { await new Promise((go) => { window.goOn = go; }); window.fetch = old; return old(...a); }; });
  const wait = () => page.evaluate(() => { const old = window.fetch; window.fetch = async (...a) => { await new Promise((go) => { window.goOn = go; }); window.fetch = old; return old(...a); }; });
  const closed = pick(["closed.txt"]);
  await editor().locator('[data-action="dialog-close"]').first().click();
  await expect(editor()).toBeHidden();
  await page.evaluate(() => window.goOn());
  await closed;
  await expect(notice.filter({ hasText: "closed.txt" }), "no other text is open").toBeVisible();
  await open(TITLE);
  await wait();
  const slow = pick(["slow.txt"]);
  await openPlace("Table"); // a new page, which counts its texts from the start
  await openPlace("List");
  await open("Sketch the project dashboard");
  await page.evaluate(() => window.goOn());
  await slow;
  await expect(notice.filter({ hasText: "slow.txt" })).toBeVisible();
  await expect(editor().locator(".task-attachment-list")).not.toContainText("slow.txt");
  noFaults();
});

test("the toolbar goes with its text: after a new load of the page, without the focus, and with the plugin off", async () => {
  await card();
  const active = () => page.evaluate(() => Boolean(window.app.workspace.activeEditor));
  await page.evaluate(() => { document.activeElement.blur(); window.app.workspace.activeLeaf.view.receive({ text: { on: [], block: "p" } }); });
  expect(await active(), "a page without the focus takes no toolbar").toBe(false);
  await write("Plain words");
  await expect(bar()).toBeVisible();
  await expect.poll(file, { timeout: 8000 }).toContain("Plain words");
  await page.evaluate(() => { const { frame } = window.app.workspace.activeLeaf.view; frame.srcdoc += " "; }); // as when Obsidian moves the tab
  await expect(bar()).toHaveCount(0);
  expect(await active()).toBe(false);
  await openPlace("List");
  await rows().filter({ hasText: TITLE }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await text().click();
  await expect(bar()).toBeVisible();
  await page.evaluate(() => window.app.plugins.disablePlugin("pencils"));
  await expect(bar()).toHaveCount(0);
  expect(await active()).toBe(false);
  await page.evaluate(async () => {
    const made = await window.app.vault.create("Another note.md", "Words");
    await window.app.workspace.getLeaf("tab").openFile(made, { state: { mode: "source" } });
    const { editor } = window.app.workspace.activeEditor;
    editor.focus();
    editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 5 });
  });
  await press("toggle-bold");
  await expect.poll(() => page.evaluate(() => window.app.workspace.activeEditor.editor.getValue())).toBe("**Words**");
  noFaults();
});

test("a toolbar that fails gives the row of Pencils back", async () => {
  await card();
  await page.evaluate(() => { window.app.mobileToolbar.compileToolbar = () => { throw new Error("another version of Obsidian"); }; });
  await write("Plain words");
  await expect(row()).toBeVisible();
  await selectAll();
  await row().getByRole("button", { name: "Bold" }).click();
  await expect.poll(file, { timeout: 8000 }).toContain("**Plain words**");
});

test("a toolbar that does not come gives the row of Pencils back", async () => {
  await card([], []); // also a person who took all buttons away
  await write("Plain words");
  await expect(row()).toBeVisible();
  await expect(bar()).toHaveCount(0);
  await selectAll();
  await row().getByRole("button", { name: "Bold" }).click();
  await expect.poll(file, { timeout: 8000 }).toContain("**Plain words**");
  noFaults();
});

test("a toolbar that comes late takes the row of Pencils away again", async () => {
  await card();
  await page.evaluate(() => { const bar = window.app.mobileToolbar; window.late = bar.update; bar.update = () => {}; });
  await write("Plain words");
  await expect(row()).toBeVisible();
  await page.evaluate(() => { const bar = window.app.mobileToolbar; bar.update = window.late; bar.update(); });
  await expect(bar()).toBeVisible();
  await expect(row(), "the person writes nothing more").toBeHidden();
  noFaults();
});

test("on a desktop nothing changes", async () => {
  await openCardsIn("A panel in the view");
  await openPlace("List");
  await rows().filter({ hasText: TITLE }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  await text().click();
  await expect(row()).toBeVisible();
  expect(await command(page, "text-markdown"), "a desktop does not have the command").toBe(false);
  await expect(editor().locator('.task-description [name="body"]')).toBeHidden();
  noFaults();
});
