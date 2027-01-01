// A card title shows its states in one way in every view (owner request, F0.24-75): a soft fill and the
// text cursor while a person edits it, a ring on the edge of the card for the keyboard, and the
// selected fill on the card that is open. The line of a ring does not touch the text.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { newGrid } from "../../public/grid-model.js";

const DAY = "2027-01-06"; // a Wednesday
const app = useApp(async (store) => {
  const org = await store.createOrganisation({ title: "Harbour", people: [{ id: "mara", name: "Mara Lind" }], teams: [{ id: "team", name: "Team", members: ["mara"] }] });
  const project = await store.createProject({ title: "Harbour Festival", key: "FEST", organisation: org.id, teams: ["team"] }), p = project.id;
  const stage = await store.createTask(p, { title: "Build the stage", status: "in-progress", assignee: "Mara Lind", start: DAY, due: DAY, start_time: "09:00", due_time: "11:00", tags: ["Stage"] });
  const lunch = await store.createTask(p, { title: "Lunch for the crew", status: "todo", start: DAY, due: DAY });
  const quay = await store.createTask(p, { title: "Mark the quay", parent: stage.id, status: "todo" });
  const lights = await store.createTask(p, { title: "Order the lights", status: "todo" });
  await store.createDocument(p, { title: "Stage plan", body: "The stage stands on the quay.\n" });
  await store.createDocument(p, { title: "Crew list", body: "Mara.\n" });
  const board = (await store.snapshot(p)).boards[0] || await store.createBoard(p, { title: "Site plan" });
  await store.updateBoard(p, board.id, { revision: board.revision, edges: [], nodes: [
    { id: "card", type: "task", task: stage.id, x: 80, y: 60, w: 300, h: 190 },
    { id: "note", type: "task", task: lunch.id, displayAs: "note", x: 80, y: 320, w: 240, h: 160 },
    { id: "frame", type: "frame", text: "North quay", x: 440, y: 60, w: 340, h: 200 },
    { id: "grid", type: "grid", text: "", x: 440, y: 320, w: 540, h: 312, grid: { ...newGrid(), title: "Power list" } },
  ] });
  return { p, stage, lunch, quay, lights };
});

const view = async (page, name) => { await page.goto("about:blank"); await page.goto(`${app.base}/#project/${app.p}/${name}`); await expect(page.locator("#view-content, #settings-panel").first()).toBeVisible(); };
const calendar = (mode) => async (page) => { await view(page, "calendar"); await page.locator("#calendar-mode").selectOption(mode); };
const openCard = async (page) => { await view(page, "list"); await page.locator(`.task-row .task-id[data-id="${app.stage.id}"]`).click(); await expect(page.locator("#task-form .title-input")).toBeVisible(); };
const row = (id) => `.task-row[data-card="${id}"] input.task-title`;
const open = (name, selector) => async (page) => { await view(page, name); await expect(page.locator(selector).first()).toBeVisible(); };

test.beforeEach(async ({ page }) => page.clock.install({ time: new Date(`${DAY}T08:00:00`) }));

// Where the text of a title starts (the middle of its first line), and its room to the edges of its box.
const measure = (locator) => locator.evaluate((el) => {
  const box = el.getBoundingClientRect(), style = getComputedStyle(el), scale = box.width / el.offsetWidth || 1, px = (name) => parseFloat(style[name]) * scale;
  const inputTop = box.top + px("borderTopWidth") + px("paddingTop"), inputBottom = box.bottom - px("borderBottomWidth") - px("paddingBottom");
  let left = box.left + px("borderLeftWidth") + px("paddingLeft"), middle = (inputTop + inputBottom) / 2;
  if (el.tagName === "TEXTAREA") middle = inputTop + px("lineHeight") / 2;
  if (!("value" in el) || el.tagName === "BUTTON") {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
    while (walk.nextNode()) if (walk.currentNode.data.trim()) break;
    range.selectNodeContents(walk.currentNode);
    const text = range.getClientRects()[0];
    left = text.left; middle = (text.top + text.bottom) / 2;
  }
  return { left, middle, room: left - box.left };
});
// A colour as the page computes it from a token, to compare with the style of an element in that place.
const painted = (locator, value) => locator.evaluate((el, value) => {
  const probe = document.createElement("i"); probe.style.cssText = `position:absolute;background:${value}`;
  el.parentElement.append(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}, value);
async function expectEditLook(title) {
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("background-color", await painted(title, await title.evaluate((el) => getComputedStyle(el).getPropertyValue("--edit-fill"))));
  const look = await title.evaluate((el) => { const s = getComputedStyle(el); return { outline: s.outlineStyle, shadow: s.boxShadow, line: s.borderTopWidth === "0px" || s.borderTopColor.endsWith(", 0)") || s.borderTopColor === "transparent", bottom: s.borderBottomWidth === "0px" || s.borderBottomColor.endsWith(", 0)") }; });
  expect(look, "no line round the title or below it").toEqual({ outline: "none", shadow: "none", line: true, bottom: true });
}
const near = (a, b, what) => expect(Math.abs(a - b), what).toBeLessThanOrEqual(0.6);

const EDIT = [
  { name: "the card editor", open: openCard, title: () => "#task-form .title-input", blur: true },
  { name: "a List row", open: (page) => open("list", row(app.lunch.id))(page), title: () => row(app.lunch.id) },
  { name: "a Tree row", open: (page) => open("tree", row(app.quay.id))(page), title: () => row(app.quay.id) },
  { name: "a Table cell", open: (page) => open("table", ".spreadsheet")(page), title: () => `[data-table-task="${app.lunch.id}"] input[data-task-field="title"]` },
  { name: "a tag in Settings", open: (page) => open("settings/tags", ".project-tag")(page), title: () => "#settings-panel .project-tag > input" },
  { name: "a card type in Settings", open: (page) => open("settings/workflow", ".structure-name")(page), title: () => ".structure-editor .structure-name > input" },
  { name: "a board card", open: (page) => open("board", '[data-node="card"] .task-title')(page), title: () => '[data-node="card"] .task-title', start: "dblclick", room: 4 },
  { name: "a board note", open: (page) => open("board", '[data-node="note"] .note-title')(page), title: () => '[data-node="note"] .note-title', start: "dblclick", room: 4, sideways: true },
  { name: "a board frame", open: (page) => open("board", '[data-node="frame"] .frame-title')(page), title: () => '[data-node="frame"] .frame-title', start: "dblclick", room: 4, edit: '[data-node="frame"] #canvas-inline-form .inline-rich' },
  { name: "a board grid", open: (page) => open("board", '[data-node="grid"] .grid-title')(page), title: () => '[data-node="grid"] .grid-title', start: "dblclick", room: 4, edit: '[data-node="grid"] #canvas-inline-form .inline-rich' },
  { name: "a document tab", open: (page) => open("documents", ".topbar [data-document-tab]")(page), title: () => ".topbar [data-document-tab]", start: "dblclick", edit: ".document-tab-name" },
];
for (const place of EDIT)
  test(`${place.name}: a title in edit has a soft fill with room and no line, and its text keeps its place`, { tag: "@gate" }, async ({ page }) => {
    await place.open(page);
    const title = page.locator(place.title()).first(), edited = place.edit ? page.locator(place.edit).first() : title;
    if (place.blur) { await title.blur(); await expect(title).not.toBeFocused(); }
    await page.evaluate(() => document.fonts.ready);
    const before = await measure(title);
    await title[place.start || "click"]();
    await expectEditLook(edited);
    await page.evaluate(() => window.PencilsAppearance.write({ theme: "dark" }));
    await expectEditLook(edited);
    await page.evaluate(() => window.PencilsAppearance.write({ theme: "light" }));
    await page.mouse.move(2, 880);
    const after = await measure(edited);
    near(after.left, before.left, "the text does not move sideways");
    if (!place.sideways) near(after.middle, before.middle, "the text does not move up or down");
    expect(after.room, "room between the text and the edge of the fill").toBeGreaterThanOrEqual(place.room || 7.5);
    // Nothing round the title cuts its fill.
    expect(await edited.evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (let p = el.parentElement, free = false; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p), q = p.getBoundingClientRect();
        if (free && s.position === "static") continue; // an absolute part is not in the box of a static one
        free = s.position === "absolute";
        if (s.overflowX !== "visible" && (r.left < q.left - 0.6 || r.top < q.top - 0.6)) return p.className || p.id;
      }
      return "";
    }), "no part of the page cuts the fill").toBe("");
  });

test("on a board, a double-click on the title edits the title, and one on the text edits the text", { tag: "@gate" }, async ({ page }) => {
  await open("board", '[data-node="card"] .task-title')(page);
  for (const [node, title, text] of [["card", ".task-title", ".canvas-markdown"], ["note", ".note-title", ".note-body"]]) {
    const at = (part) => page.locator(`[data-node="${node}"] ${part}`.trim());
    await at(title).dblclick();
    await expect(at(title)).toBeFocused();
    await page.keyboard.type("Now: ");
    await page.keyboard.press("Control+Enter");
    await expect(page.locator("#canvas-inline-form")).toHaveCount(0);
    await expect(at(title)).toHaveText(/^Now: /);
    await at("").first().dblclick({ position: { x: 60, y: 125 } });
    await expect(at("#canvas-inline-form .inline-rich")).toBeFocused();
    await expect(at("#canvas-inline-form .inline-rich")).toHaveClass(new RegExp(text.slice(1)));
    await page.keyboard.press("Escape");
    await expect(page.locator("#canvas-inline-form")).toHaveCount(0);
  }
});

test("in a board title every key types, and none is a shortcut of the board", async ({ page }) => {
  await open("board", '[data-node="card"] .task-title')(page);
  for (const [node, part] of [["card", ".task-title"], ["note", ".note-title"]]) {
    const title = page.locator(`[data-node="${node}"] ${part}`);
    await title.dblclick();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("no / new one");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Home");
    await page.keyboard.press("Delete");
    await page.keyboard.type("N");
    await expect(title).toHaveText("No / new on");
    await expect(title).toBeFocused();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await page.keyboard.press("Control+Enter");
    await expect(page.locator("#canvas-inline-form")).toHaveCount(0);
    await expect(title).toHaveText("No / new on");
  }
});

onDevices(["ipad"], () => {
  test("on a board, a double-click opens the edit without the keyboard, and a tap on the title brings it", async ({ page }) => {
    await open("board", '[data-node="card"] .task-title')(page);
    const title = page.locator('[data-node="card"] .task-title');
    await title.dblclick();
    await expect(page.locator("#canvas-inline-form")).toBeVisible();
    expect(await page.evaluate(() => document.activeElement.isContentEditable), "no text field has the focus").toBe(false);
    await title.tap();
    await expect(title).toBeFocused();
  });
});

test("a new card in Week and in Planner has the same look, and Week uses the colour of the card", { tag: "@gate" }, async ({ page }) => {
  await calendar("week")(page);
  const card = await page.locator(`.calendar-timed-card[data-card="${app.stage.id}"]`).boundingBox();
  await page.mouse.click(card.x + card.width / 2, card.y + card.height * 2.6);
  const week = page.locator(".calendar-event-create > input");
  // The whole new event is the fill of the edit (F0.24-93), so its name has no band of its own.
  await expect(week).toBeFocused();
  await expect(week).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(week).toHaveCSS("outline-style", "none");
  await expect(week).toHaveCSS("caret-color", await painted(week, "var(--green)"));
  await expect(page.locator(".calendar-event-create")).toHaveCSS("background-color", await painted(week, "color-mix(in srgb, var(--task-field-color) var(--plan-fill), var(--surface))"));
  await calendar("board")(page);
  await page.locator('.week-board-cell[data-calendar-date="2027-01-08"] [data-week-board-add]').first().click();
  await expectEditLook(page.locator(".week-board-create > input"));
});

test("a field with the pointer over it has a light fill and no line", async ({ page }) => {
  await open("list", row(app.lunch.id))(page);
  const title = page.locator(row(app.lunch.id));
  await title.hover();
  await expect(title).toHaveCSS("background-color", await painted(title, "var(--surface-soft)"));
  expect(await title.evaluate((el) => getComputedStyle(el).borderTopColor)).toMatch(/, 0\)$/);
});

test("a selected Table cell has a ring that is easy to see, and a cell in edit does not", { tag: "@gate" }, async ({ page }) => {
  await open("table", ".spreadsheet")(page);
  const title = page.locator(`[data-table-task="${app.lunch.id}"] input[data-task-field="title"]`), cell = page.locator(`[data-table-task="${app.lunch.id}"] [role="gridcell"]:has(input[data-task-field="title"])`);
  await title.click();
  await expect(cell).toHaveCSS("box-shadow", "none");
  await expect(cell).toHaveCSS("background-color", await painted(title, "var(--surface)"));
  await page.evaluate(() => window.PencilsAppearance.write({ theme: "dark" }));
  await expect(cell).toHaveCSS("background-color", await painted(title, "var(--surface)"));
  await page.keyboard.press("Escape");
  await cell.evaluate((el) => el.focus());
  await expect(cell).toBeFocused();
  await expect(cell).toHaveCSS("outline-style", "solid");
  await expect(cell).toHaveCSS("outline-width", "1px");
  await expect(cell).toHaveCSS("outline-color", await painted(title, "var(--green)"));
});

// The keyboard: [view, the button with the title, the element with the ring, the least room at its left].
const KEYBOARD = [
  ["Kanban", (page) => view(page, "kanban"), () => `.kanban-card[data-card="${app.stage.id}"] .task-title`, () => `.kanban-card[data-card="${app.stage.id}"]`, 10],
  ["Planner", calendar("board"), () => `.week-board-cell .week-board-card[data-card="${app.stage.id}"] .week-board-title`, () => `.week-board-cell .week-board-card[data-card="${app.stage.id}"]`, 4],
  ["Agenda", calendar("agenda"), () => `.agenda-task[data-id="${app.stage.id}"]`, null, 6],
  ["Capacity", async (page) => { await view(page, "capacity"); await page.locator(".capacity-work > summary").first().click(); }, () => `.capacity-task[data-id="${app.stage.id}"]`, null, 6],
];
for (const [name, start, title, ring, room] of KEYBOARD)
  test(`${name}: the keyboard ring is on the edge of the card or row, and not on its words`, { tag: "@gate" }, async ({ page }) => {
    await start(page);
    const button = page.locator(title()).first(), edge = page.locator((ring || title)()).first();
    await expect(button).toBeVisible();
    await expect(edge).toHaveCSS("outline-style", "none");
    // The first mark of the card: an icon, a dot or a letter.
    const mark = () => edge.evaluate((el) => {
      const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), lefts = [];
      while (walk.nextNode()) { range.selectNodeContents(walk.currentNode); for (const r of range.getClientRects()) if (r.width) lefts.push(r.left); }
      for (const icon of el.querySelectorAll("svg, [class*=dot]")) { const r = icon.getBoundingClientRect(); if (r.width) lefts.push(r.left); }
      return { at: Math.min(...lefts), room: Math.min(...lefts) - el.getBoundingClientRect().left, width: el.getBoundingClientRect().width };
    });
    const before = await mark();
    await page.keyboard.press("Tab");
    await button.evaluate((el) => el.focus({ focusVisible: true }));
    await expect(edge).toHaveCSS("outline-style", "solid");
    await expect(edge).toHaveCSS("outline-width", "1px");
    await expect(edge).toHaveCSS("outline-color", await painted(button, "var(--green)"));
    if (ring) await expect(button).toHaveCSS("outline-style", "none");
    const after = await mark();
    near(after.at, before.at, "the card does not move");
    expect(after.room, "room between the ring and the first mark").toBeGreaterThanOrEqual(room);
  });

// [view, the card's root in that view, the part that has its colour, the button that opens it]
const OPEN = [
  ["List", (page) => view(page, "list"), ".task-row", "", ".task-id"],
  ["Kanban", (page) => view(page, "kanban"), ".kanban-card", "", ".task-title"],
  ["Table", (page) => view(page, "table"), ".spreadsheet tr", ' > [data-column-key="title"]', ".table-open"],
  ["Timeline", (page) => view(page, "timeline"), ".timeline-row", " > .timeline-task-label", ".timeline-task-open"],
  ["Month", calendar("month"), ".calendar-task", "", ".calendar-card-title"],
  ["Week", calendar("week"), ".calendar-timed-card", " > .calendar-card-title", ".calendar-card-title"],
  ["Planner", calendar("board"), ".week-board-cell .week-board-card", "", ".week-board-title"],
  ["Agenda", calendar("agenda"), ".agenda-row", "", ".agenda-task"],
];
for (const theme of ["light", "dark"]) for (const [name, start, root, part, button] of OPEN)
  test(`${name}, ${theme}: the card that is open has the selected fill, until it closes`, { tag: "@gate" }, async ({ page }) => {
    await start(page);
    await page.evaluate((theme) => window.PencilsAppearance.write({ theme }), theme);
    const card = page.locator(`${root}[data-card="${app.stage.id}"]`).first(), fill = page.locator(`${root}[data-card="${app.stage.id}"]${part}`).first();
    await expect(card).toBeVisible();
    const colour = () => fill.evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.mouse.move(2, 880);
    const plain = await colour();
    await card.locator(button).first().evaluate((el) => el.click());
    await expect(page.locator("#task-form .title-input")).toBeVisible();
    await expect.poll(colour).not.toBe(plain);
    await page.locator('#task-form [data-action="dialog-close"], .task-dialog [data-action="dialog-close"]').first().click();
    await expect(page.locator("#task-form")).toHaveCount(0);
    await page.mouse.move(2, 880);
    await expect.poll(colour).toBe(plain);
  });

test("a title with an error keeps its red line in edit", async ({ page }) => {
  await open("list", row(app.lunch.id))(page);
  const title = page.locator(row(app.lunch.id));
  await title.fill("");
  await title.press("Enter");
  await expect(title).toHaveAttribute("aria-invalid", "true");
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("border-top-color", await painted(title, "var(--danger)"));
});

test("in Tree, a parent that shows only for its child keeps its shade", async ({ page }) => {
  await open("tree", row(app.quay.id))(page);
  await page.getByRole("searchbox").or(page.getByPlaceholder(/Find a card/)).first().fill("quay");
  const parent = page.locator(`.task-row.tree-context[data-card="${app.stage.id}"]`);
  await expect(parent).toBeVisible();
  await expect(parent).toHaveCSS("background-color", await painted(parent, "var(--surface-soft)"));
});

test("with forced colours, where no fill shows, a title in edit keeps a line", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open("list", row(app.lunch.id))(page);
  await page.locator(row(app.lunch.id)).click();
  await expect(page.locator(row(app.lunch.id))).toHaveCSS("outline-style", "solid");
});

onDevices(["phone"], () => test("on a phone, the title of a card in edit has the fill, and its text keeps its place", async ({ page }) => {
  await view(page, "list");
  await page.locator(`.phone-task-open[data-id="${app.stage.id}"]`).tap();
  const title = page.locator("#task-form .title-input");
  await expect(title).toBeVisible();
  const before = await measure(title);
  await title.tap();
  await expectEditLook(title);
  const after = await measure(title);
  near(after.left, before.left, "the text does not move sideways");
  near(after.middle, before.middle, "the text does not move up or down");
  expect(after.room).toBeGreaterThanOrEqual(7.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}));
