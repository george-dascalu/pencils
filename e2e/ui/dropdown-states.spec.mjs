// Each control that opens a menu shows its states in one way (owner request, F0.24-81): a soft fill under
// the pointer and while its menu is open, one ring from the keyboard with room round the words, and no
// line after a choice with the pointer. A chosen row of a menu has a fill and its tick, and no line.
import { test, expect, useApp } from "../fixtures.mjs";
import { openSidebar } from "../helpers/menu-controls.mjs";

const DAY = "2027-01-06"; // a Wednesday
const app = useApp(async (store) => {
  const org = await store.createOrganisation({ title: "Harbour", people: [{ id: "mara", name: "Mara Lind" }, { id: "tomas", name: "Tomas Berg" }], teams: [{ id: "team", name: "Team", members: ["mara", "tomas"] }] });
  const project = await store.createProject({ title: "Harbour Festival", key: "FEST", organisation: org.id, teams: ["team"] }), p = project.id;
  const stage = await store.createTask(p, { title: "Build the stage", status: "in-progress", priority: "high", assignee: "Mara Lind", start: DAY, due: DAY, start_time: "09:00", due_time: "11:00", tags: ["Stage"] });
  const quay = await store.createTask(p, { title: "Mark the quay", parent: stage.id, status: "todo", priority: "low", assignee: "Tomas Berg", due: DAY });
  const board = (await store.snapshot(p)).boards[0] || await store.createBoard(p, { title: "Site plan" });
  await store.updateBoard(p, board.id, { revision: board.revision, edges: [], nodes: [{ id: "card", type: "task", task: stage.id, x: 80, y: 60, w: 360, h: 190 }] });
  return { p, stage, quay };
});

const view = async (page, name) => { await page.goto("about:blank"); await page.goto(`${app.base}/#project/${app.p}/${name}`); await expect(page.locator("#view-content, #settings-panel").first()).toBeVisible(); };
const calendar = (mode) => async (page) => { await view(page, "calendar"); await page.locator("#calendar-mode").selectOption(mode); };
const openCard = async (page) => { await view(page, "list"); await page.locator(`.task-row .task-id[data-id="${app.stage.id}"]`).click(); await expect(page.locator("#task-form .title-input")).toBeVisible(); };
const planner = (rows) => async (page) => { await calendar("board")(page); await page.locator("#week-board-rows").selectOption(rows, { force: true }); await expect(page.locator(`.week-board[data-rows="${rows}"]`)).toBeVisible(); };
const at = (name) => (page) => view(page, name);

test.beforeEach(async ({ page }) => page.clock.install({ time: new Date(`${DAY}T08:00:00`) }));

// The lines and the fill that a person sees round a control: on it, on the parts round it, and on what they
// draw behind them. `room` is the space from the words to the line (at a zoom of 100%), `cut` says that a container hides a part.
const look = (control) => control.evaluate((el) => {
  const clear = (colour) => colour === "transparent" || /[,/] ?0\)$/.test(colour), probe = document.createElement("i");
  el.parentElement.append(probe);
  const colour = (value) => { probe.style.cssText = `position:absolute;background:${value}`; return getComputedStyle(probe).backgroundColor; };
  const accent = colour("var(--green)"), soft = [colour("var(--surface-soft)"), colour("color-mix(in srgb, var(--side-ink) 12%, transparent)")], lines = [], fills = [];
  for (let node = el, depth = 0; depth < 3; node = node.parentElement, depth++) for (const part of [null, "::before", "::after"]) {
    const style = getComputedStyle(node, part), rect = node.getBoundingClientRect(), scale = node.offsetWidth ? rect.width / node.offsetWidth : 1;
    if (part && style.content === "none" || !part && style.opacity === "0") continue;
    const box = part ? { left: rect.left + parseFloat(style.left) * scale, top: rect.top + parseFloat(style.top) * scale, width: parseFloat(style.width) * scale, height: parseFloat(style.height) * scale } : { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    const grow = (width) => ({ node, within: part ? node : node.parentElement, left: box.left - width, top: box.top - width, right: box.left + box.width + width, bottom: box.top + box.height + width });
    if (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) && !clear(style.outlineColor)) lines.push(grow(parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)));
    else if (parseFloat(style.borderTopWidth) && style.borderTopColor === accent || style.boxShadow.startsWith(accent) && style.boxShadow.endsWith("inset")) lines.push(grow(0));
    if (!clear(style.backgroundColor)) fills.push(style.backgroundColor);
    for (const chip of part ? [] : node.querySelectorAll(":scope > :is(.field-chip, .task-assignee, .due)")) if (!clear(getComputedStyle(chip).backgroundColor)) fills.push(getComputedStyle(chip).backgroundColor);
  }
  probe.remove();
  const line = lines[0];
  let room = null, cut = false;
  if (line) {
    const words = [], walk = document.createTreeWalker(line.node, NodeFilter.SHOW_TEXT), range = document.createRange();
    while (walk.nextNode()) if (walk.currentNode.data.trim() && !walk.currentNode.parentElement.closest("option, [hidden], .sr-only, .field-name, .control-label, .task-picker-popover")) { range.selectNodeContents(walk.currentNode); words.push(...range.getClientRects()); }
    if (el.tagName === "SELECT" && getComputedStyle(el).opacity !== "0") { const style = getComputedStyle(el), rect = el.getBoundingClientRect(); words.push({ left: rect.left + Math.min(parseFloat(style.paddingLeft), parseFloat(style.backgroundPosition.split(", ")[1]) || Infinity), right: rect.right - parseFloat(style.paddingRight) }); }
    for (const chip of line.node.querySelectorAll(".field-chip-status")) { const rect = chip.getBoundingClientRect(); words.push({ left: rect.left + parseFloat(getComputedStyle(chip).paddingLeft), right: rect.left }); } // its dot
    if (words.length) room = Math.min(Math.min(...words.map((word) => word.left)) - line.left, line.right - Math.max(...words.map((word) => word.right))) / (line.node.getBoundingClientRect().width / line.node.offsetWidth);
    for (let node = line.within; node && node !== document.body; node = node.parentElement) { const style = getComputedStyle(node), rect = node.getBoundingClientRect(); if (style.overflowX !== "visible" && (line.left < rect.left - .5 || line.right > rect.right + .5) || style.overflowY !== "visible" && (line.top < rect.top - .5 || line.bottom > rect.bottom + .5)) cut = true; }
  }
  return { lines: lines.length, soft: fills.some((fill) => soft.includes(fill)), room, cut };
});

const card = "#task-form .task-metadata", list = ".task-row", board = '[data-node="card"]';
const places = [
  ["the assignee of a card", openCard, `${card} select[name="assignee"]`],
  ["the status of a card", openCard, `${card} select[name="status"]`],
  ["the priority of a card", openCard, `${card} .task-picker-trigger`],
  ["the dates of a card", openCard, `${card} [data-task-dates-open]`],
  ["the type of a card", openCard, "#task-form .task-identity .task-picker-trigger"],
  ["an assignee in List", at("list"), `${list} [data-row-field="assignee"]`],
  ["a status in List", at("list"), `${list} [data-row-field="status"]`],
  ["a priority in List", at("list"), `${list} [data-row-field="priority"]`],
  ["a date in List", at("list"), `${list} [data-row-dates]`],
  ["an assignee in Kanban", at("kanban"), '.kanban-card [data-row-field="assignee"]'],
  ["a date in Kanban", at("kanban"), ".kanban-card [data-row-dates]"],
  ["a status in Planner", planner("assignee"), '.week-board-cell [data-row-field="status"]'],
  ["an assignee in Planner", planner("status"), '.week-board-cell [data-row-field="assignee"]'],
  ["an assignee on a board", at("board"), `${board} [data-canvas-task-field="assignee"]`],
  ["a status on a board", at("board"), `${board} [data-canvas-status]`],
  ["a priority on a board", at("board"), `${board} [data-canvas-task-field="priority"]`],
  ["a date on a board", at("board"), `${board} .canvas-task-date:last-of-type .date-picker-trigger`],
  ["the swimlanes of Kanban", at("kanban"), "#kanban-group"],
  ["Filters", at("list"), ".board-menu > summary.icon-summary"],
  ["Sort", at("list"), "#sort-button"],
  ["Group in Table", at("table"), '.board-menu > summary:has-text("Group")'],
  ["the range of Timeline", at("timeline"), ".range-trigger"],
  ["the Layout menu of Week", calendar("week"), "#calendar-mode-button"],
  ["the rows of the Planner", calendar("board"), ".calendar-icon-select > button"],
  ["the month of the Calendar", calendar("month"), ".period-field > .date-picker-trigger"],
  ["a choice in Settings", at("settings"), "#settings-panel select"],
  ["the icon of a card type in Settings", at("settings/hierarchy"), ".symbol-select > select"],
  ["the project in the sidebar", async (page) => { await view(page, "list"); await openSidebar(page); }, ".project-switch select"],
];
const dark = places.filter(([name]) => /^the (assignee|dates) of a card|^a (status|date) in List|^a date in Kanban|^a status on a board|^the swimlanes/.test(name)).map(([name, start, selector]) => [`${name}, dark and Compact`, async (page) => {
  await start(page);
  await page.evaluate(() => window.PencilsAppearance.write({ theme: "dark", density: "compact" }));
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
}, selector]);
for (const [name, start, selector] of [...places, ...dark]) test(`${name}: a soft fill, one ring from the keyboard, and no line after a choice with the pointer`, { tag: "@gate" }, async ({ page }) => {
  await start(page);
  const control = page.locator(selector).locator("visible=true").first();
  await expect(control).toBeVisible();
  const state = () => look(control);
  await page.mouse.move(2, 2);
  expect(await state(), "at rest").toMatchObject({ lines: 0 });
  await control.hover();
  await expect.poll(state, "under the pointer").toMatchObject({ lines: 0, soft: true });
  await control.click();
  await page.mouse.move(2, 2);
  await expect.poll(state, "its menu is open").toMatchObject({ lines: 0, soft: true });
  const other = page.locator('.select-menu [role="option"]:not([aria-selected="true"]):visible, .task-picker-popover [role="option"]:not([aria-selected="true"]):visible').first();
  if (await other.count()) await other.click();
  else await control.click();
  await page.mouse.move(2, 2);
  await expect(page.locator(".select-menu:visible, .task-picker-popover:visible")).toHaveCount(0);
  await expect.poll(state, "after a choice with the pointer").toMatchObject({ lines: 0 });
  // A save can draw the card again, which takes the focus away: then give it again.
  await expect(async () => {
    await control.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await control.focus();
    const keys = await state();
    expect(keys, "from the keyboard").toMatchObject({ lines: 1, cut: false });
    expect(keys.room ?? 6, "room from the words to the ring").toBeGreaterThanOrEqual(5.5);
  }).toPass({ timeout: 8000 });
});

test("the values of a card have boxes of one size", { tag: "@gate" }, async ({ page }) => {
  await openCard(page);
  const size = (selector) => page.locator(`${card} ${selector}`).evaluateAll((all) => all.map((el) => { const box = el.getBoundingClientRect(); return [box.left, box.width, box.height].map(Math.round).join(" "); }));
  const boxes = await size(":is(.task-assignee-choice, .field > select, .task-picker-trigger, .task-dates-value)");
  expect(boxes).toHaveLength(4);
  expect(boxes[0].split(" ")[1], "as wide as a menu").toBe("220");
  const tags = (await size(".tag-combo"))[0].split(" ").map(Number);
  expect(tags[0], "the tags start in the same place").toBe(Number(boxes[0].split(" ")[0]));
  expect(tags[1], "the tags have the whole row").toBeGreaterThan(500);
  // A long name of a status, or of the project of a new card, is not cut while the row has room.
  const long = await page.locator(`${card} .field > select`).evaluate((el) => {
    const option = el.selectedOptions[0], text = option.text;
    option.text = "Waiting for the harbour office to answer";
    const sizes = [el.clientWidth, el.scrollWidth];
    option.text = text;
    return sizes;
  });
  expect(long[0], "a long name makes its box longer").toBeGreaterThan(240);
  expect(long[1], "and it is not cut").toBeLessThanOrEqual(long[0]);
  const dates = page.locator(`${card} .task-dates-value`);
  await dates.evaluate((el) => { el.textContent = "31 December 2026, 09:00 – 30 January 2027, 17:30"; });
  expect((await dates.boundingBox()).width, "a long value makes its box longer").toBeGreaterThan(260);
  expect((await dates.boundingBox()).height, "and it stays one line").toBe(Number(boxes[0].split(" ")[2]));
  expect(new Set(boxes).size, boxes.join(", ")).toBe(1);
});

for (const [name, start, selector] of places.filter(([name]) => /^the (status|priority|assignee|type) of a card|^a status in List|^the swimlanes/.test(name))) test(`the menu of ${name} marks the chosen row with a fill and a tick, without a line`, async ({ page }) => {
  await start(page);
  await page.locator(selector).first().click();
  const chosen = page.locator('.select-menu [aria-selected="true"]:visible, .task-picker-popover [aria-selected="true"]:visible');
  await expect(chosen).toBeVisible();
  const style = await chosen.evaluate((el) => { const c = getComputedStyle(el), box = el.closest(".select-menu, .task-picker-popover").getBoundingClientRect(), tick = el.querySelector(".icon:last-child").getBoundingClientRect(); return { line: c.outlineStyle !== "none" || !/[,/] ?0\)$/.test(c.borderTopColor) && c.borderTopColor !== "transparent", filled: !/[,/] ?0\)$/.test(c.backgroundColor), width: box.width, tick: tick.right <= innerWidth && tick.width > 0 }; });
  expect(style).toMatchObject({ line: false, filled: true, tick: true });
  if (/of a card$/.test(name)) expect(style.width, "the menus of a card have one width").toBeCloseTo(220, 0);
});

test("a cell of Table has one line round it, and its menu adds none", { tag: "@gate" }, async ({ page }) => {
  await view(page, "table");
  const control = page.locator('.spreadsheet td[data-column-key="status"] select').first(), state = () => look(control);
  await control.hover();
  await expect.poll(state, "under the pointer").toMatchObject({ lines: 0, soft: true });
  await control.click();
  await expect(page.locator(".select-menu")).toBeVisible();
  await expect.poll(state, "its menu is open").toMatchObject({ lines: 1, soft: false });
  await page.keyboard.press("Escape");
  await expect.poll(state, "from the keyboard").toMatchObject({ lines: 1, soft: false });
});

test("the lists of the sidebar keep their arrow in the dark theme", async ({ page }) => {
  await view(page, "list");
  await page.evaluate(() => window.PencilsAppearance.write({ theme: "dark" }));
  await openSidebar(page);
  for (const name of ["organisation", "project"]) await expect(page.locator(`.${name}-switch select`)).toHaveCSS("background-image", /^url/);
});

test("a button in the tags of a card has the only ring", async ({ page }) => {
  await openCard(page);
  const remove = page.locator(`${card} .tag-chip button`).first();
  await page.keyboard.press("Tab");
  await remove.focus();
  expect(await look(remove)).toMatchObject({ lines: 1 });
  await page.locator(`${card} .tag-combo-input`).focus();
  expect(await look(page.locator(`${card} .tag-combo-input`))).toMatchObject({ lines: 1, cut: false });
});

test("the dates of a card have a ring on the field in use only", async ({ page }) => {
  await openCard(page);
  await page.locator(`${card} [data-task-dates-open]`).click();
  const field = page.locator('.task-date-range input[type="date"]:visible').first();
  await field.focus();
  await page.keyboard.press("ArrowRight");
  expect(await field.evaluate((el) => { const range = el.closest(".task-date-range"); return [range, ...range.querySelectorAll("*")].filter((part) => { const style = getComputedStyle(part); return style.outlineStyle !== "none" && parseFloat(style.outlineWidth); }).length; })).toBe(1);
});
