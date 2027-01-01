// Owner feedback, 28 October 2026: assignee, status and priority look the same
// everywhere, using the card editor as the reference (height, width, radius,
// border, tint). Relationship statuses share one width; List and Tree put the
// title right after the ID.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { chooseCardSection } from "../helpers/card-panes.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Field chips", key: "FC" });
  const parent = await store.createTask(project.id, { title: "Parent card", status: "in-progress", priority: "high", assignee: "George" });
  const children = [];
  for (const [i, status] of ["done", "todo", "in-progress", "review"].entries())
    children.push(await store.createTask(project.id, { title: `Child task ${i}`, status, priority: ["low", "medium", "high", "urgent"][i], assignee: i % 2 ? "Alex" : "", parent: parent.id }));
  await store.createTask(project.id, { title: "Loose task with a title long enough to reach the picker's plus button", status: "todo", priority: "medium", assignee: "Alex" });
  return { project, parent, children };
});
const url = (view) => `${app.base}/#project/${app.project.id}/${view}`;

// Opens a view once its rows (or cards) and the app's fonts are ready, so sizes are final.
async function openView(page, view, ready) {
  await page.goto(url(view));
  await page.locator(ready).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
// Geometry and chrome of the first visible match.
const look = (page, selector) => page.evaluate((selector) => {
  const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length);
  if (!el) return null;
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, tinted: cs.backgroundColor !== "rgba(0, 0, 0, 0)", font: cs.fontSize };
}, selector);
// The parent's card editor, with its four relationship rows, is the reference.
async function reference(page) {
  await openView(page, "list", ".task-row");
  await page.locator(`[data-action="task-open"][data-id="${app.parent.id}"]:visible`).first().click();
  await page.locator("#task-form").waitFor();
  await chooseCardSection(page, "Relationships");
  await expect(page.locator("#task-form .task-relationship-row")).toHaveCount(4);
  return {
    assignee: await look(page, "#task-form .task-assignee-choice .task-assignee"),
    status: await look(page, '#task-form select[name="status"]'),
    priority: await look(page, '#task-form [data-task-picker="priority"] .task-picker-trigger'),
  };
}
// Lists (rows, relationships, Table, Kanban) share one smaller chip than the card
// editor, sitting inside its 32/44px target with room above and below (28 Oct 2026).
const LIST = { desktop: { size: 24, priority: 32, status: 104 }, ipad: { size: 32, priority: 40, status: 120 }, phone: { size: 32, priority: 40, status: 120 } };
// Space between a chip and the edges of the box that holds it.
const room = (page, chip, holder) => page.evaluate(([chip, holder]) => {
  const c = [...document.querySelectorAll(chip)].find((e) => e.getClientRects().length);
  const h = c.closest(holder).getBoundingClientRect(), r = c.getBoundingClientRect();
  return { top: Math.round(r.top - h.top), bottom: Math.round(h.bottom - r.bottom), holder: Math.round(h.height) };
}, [chip, holder]);
function listChips(ref, list, chips, label) {
  expect(chips.assignee.h, `${label} assignee ${JSON.stringify(chips.assignee)}`).toBe(list.size);
  expect(chips.assignee.w, `${label} assignee keeps room for its name`).toBeGreaterThanOrEqual(list.size);
  expect(chips.assignee.radius, `${label} assignee is a rounded square like the status`).toBe(ref.status.radius);
  if (chips.status) {
    expect(chips.status.h, `${label} status ${JSON.stringify(chips.status)}`).toBe(list.size);
    expect(chips.status.radius, `${label} status radius`).toBe(ref.status.radius);
    expect(chips.status.tinted, `${label} status fill`).toBe(false);
  }
  expect(chips.priority.h, `${label} priority ${JSON.stringify(chips.priority)}`).toBe(list.size);
  expect(chips.priority.w, `${label} priority width`).toBe(list.priority);
  expect(chips.priority.radius, `${label} priority radius`).toBe(ref.priority.radius);
  expect(chips.priority.tinted, `${label} priority fill`).toBe(false);
  expect(list.size, "lists are smaller than the card editor").toBeLessThan(ref.assignee.h);
}

// Owner request, 30 December 2026 (F0.24-22): the fields are plain text and marks. Nothing has a box,
// a border or a fill; the status has a dot in its colour and the priority its icon in its colour.
test("fields have no box, and only the status dot and the priority icon carry the value's colour", async ({ page }) => {
  await reference(page);
  const paint = (selector, pseudo = null) => page.evaluate(([selector, pseudo]) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length).map((el) => { const cs = getComputedStyle(el, pseudo); return { bg: cs.backgroundColor, border: cs.borderTopColor, width: cs.borderTopWidth, ink: cs.color, content: cs.content }; }), [selector, pseudo]);
  const clear = "rgba(0, 0, 0, 0)";
  const plain = async (box, status, priority, label) => {
    const boxes = await paint(box);
    expect(boxes.length, `${label}: groups`).toBeGreaterThanOrEqual(2);
    for (const el of boxes) expect([el.bg, el.width], `${label}: the group has no fill and no border`).toEqual([clear, "0px"]);
    for (const pseudo of ["::before", "::after"]) for (const el of await paint(box, pseudo)) expect(el.content, `${label}: no box behind the fields`).toBe("none");
    for (const field of [status, priority]) for (const el of await paint(field)) expect([el.bg, el.border], `${label}: ${field} has no fill and no border`).toEqual([clear, clear]);
    expect(new Set((await paint(status)).map((el) => el.ink)).size, `${label}: status text is neutral`).toBe(1);
    expect(new Set((await paint(status, "::before")).map((el) => el.bg)).size, `${label}: the dot has the status's colour`).toBeGreaterThan(1);
    expect(new Set((await paint(priority)).map((el) => el.ink)).size, `${label}: the icon has the priority's colour`).toBeGreaterThan(1);
  };
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => window.PencilsAppearance.write({ theme }), theme);
    // Colours may ease between themes; read them once no transition is running.
    await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === "running"));
    await plain(".task-relationship-metadata.field-box", ".task-relationship-status .field-chip", ".task-relationship-priority .field-chip", `${theme} relationships`);
    expect((await paint("#task-form .task-fields"))[0].bg, `${theme} card fields`).toBe(clear);
    expect((await paint('#task-form select[name="status"]'))[0].bg, `${theme} card status`).toBe(clear);
  }
  await page.evaluate(() => window.PencilsAppearance.write({ theme: "light" }));
  await openView(page, "list", ".task-row");
  await plain(".task-row .row-fields", ".task-row .row-status .field-chip", ".task-row .row-priority .field-chip", "rows");
});

// Owner feedback, 28 October 2026: every task assignee avatar is a rounded square
// with the status corner radius, in every view.
onDevices(["desktop", "phone"], () => test("assignee avatars are rounded squares everywhere", async ({ page, device }) => {
  const ref = await reference(page);
  const radius = (selector) => page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length).map((el) => getComputedStyle(el).borderTopLeftRadius), selector);
  const square = (values, label) => {
    expect(values.length, `${label}: avatar visible`).toBeGreaterThan(0);
    for (const v of values) expect(v !== "50%" && parseFloat(v) >= 4 && parseFloat(v) <= parseFloat(ref.status.radius), `${label} radius ${values}`).toBe(true);
  };
  square(await radius("#task-form .task-assignee"), "card");
  square(await radius(".task-relationship-assignee .task-assignee"), "relationships");
  await openView(page, "list", ".task-row");
  square(await radius(device === "phone" ? ".phone-task .task-assignee" : ".task-row .row-assignee .task-assignee"), "list");
  if (device === "desktop") {
    await openView(page, "kanban", ".kanban-card");
    square(await radius(".kanban-card .task-assignee"), "kanban");
    await openView(page, "table", ".spreadsheet [data-table-task]");
    square(await radius('.spreadsheet td[data-column-key="assignee"] .task-assignee'), "table");
  }
}));

onDevices(["desktop", "ipad"], () => test("each field of the card editor fills its row, as high as a menu's", async ({ page, device }) => {
  const ref = await reference(page);
  const control = device === "desktop" ? 28 : 44; // F0.24-74
  expect([ref.assignee.h, ref.status.h, ref.priority.h]).toEqual([control, control, control]);
  // The priority says its word (F0.24-23), so it is wider than its icon's target.
  expect(ref.priority.w).toBeGreaterThan(control);
}));

onDevices(["desktop", "ipad", "phone"], () => test("relationship rows use the list chips, with one status width and room around them", async ({ page, device }) => {
  const ref = await reference(page);
  const list = LIST[device];
  listChips(ref, list, {
    assignee: await look(page, ".task-relationship-assignee .task-assignee"),
    status: await look(page, ".task-relationship-status .field-chip"),
    priority: await look(page, ".task-relationship-priority .field-chip"),
  }, "relationship");
  const widths = await page.locator(".task-relationship-row .task-relationship-status .field-chip").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
  expect(widths).toHaveLength(4);
  // Phones size each status to its text, as List rows do there (owner request, 30 Oct).
  if (device === "phone") expect(widths.every((w) => w <= list.status) && new Set(widths).size > 1, `status widths follow their text ${widths}`).toBe(true);
  else expect([...new Set(widths)], `status widths ${widths}`).toEqual([list.status]);
  const space = await room(page, ".task-relationship-row .task-relationship-status .field-chip", ".task-relationship-row");
  expect(space.top >= 4 && space.bottom >= 4, `room above and below ${JSON.stringify(space)}`).toBe(true);
  const rows = await page.locator(".task-relationship-row").evaluateAll((els) => els.map((row) => {
    const parts = [...row.querySelectorAll(".task-relationship-key, .task-relationship-title, .task-relationship-assignee, .task-relationship-status, .task-relationship-priority")].map((el) => el.getBoundingClientRect());
    const overlap = parts.some((a, i) => parts.some((b, j) => j > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
    return { overlap, title: Math.round(row.querySelector(".task-relationship-title").getBoundingClientRect().width), right: Math.max(...parts.map((p) => p.right)), rowRight: row.getBoundingClientRect().right };
  }));
  for (const row of rows) {
    expect(row.overlap, `row parts do not overlap ${JSON.stringify(row)}`).toBe(false);
    expect(row.title, `title keeps room ${JSON.stringify(row)}`).toBeGreaterThanOrEqual(80);
    expect(row.right, `row fits ${JSON.stringify(row)}`).toBeLessThanOrEqual(row.rowRight + 1);
  }
  await page.locator("[data-relationship-toggle]").click();
  await page.locator("[data-relationship-picker] input[type=search]").fill("Loose");
  await page.locator("[data-relationship-options] .task-relationship-option").first().waitFor();
  const result = await look(page, "[data-relationship-options] .task-relationship-priority");
  expect([result.h, result.w], "search results use the same chips").toEqual([list.size, list.priority]);
  // Each result's title stops short of its plus (phones lost the room for it).
  const plus = await page.locator("[data-relationship-options] .task-relationship-option").first().evaluate((el) => ({
    icon: el.querySelector(".task-relationship-link > .icon:last-child").getBoundingClientRect().left,
    title: el.querySelector(".task-relationship-title").getBoundingClientRect().right,
  }));
  expect(plus.title, `${device}: the title clears the plus ${JSON.stringify(plus)}`).toBeLessThanOrEqual(plus.icon + 0.5);
}));

onDevices(["desktop", "ipad"], () => test("List and Tree rows use the list chips, keep touch targets and put the title after the ID", async ({ page, device }) => {
  const ref = await reference(page);
  const list = LIST[device];
  const row = `.task-row[data-task-order-row="${app.children[1].id}"]`;
  for (const view of ["list", "tree"]) {
    await openView(page, view, row);
    listChips(ref, list, {
      assignee: await look(page, `${row} .row-assignee .task-assignee`),
      status: await look(page, `${row} .row-status .field-chip`),
      priority: await look(page, `${row} .row-priority .field-chip`),
    }, view);
    const widths = await page.locator(".task-row .row-fields > .row-status .field-chip").evaluateAll((els) => [...new Set(els.filter((el) => el.getClientRects().length).map((el) => Math.round(el.getBoundingClientRect().width)))]);
    expect(widths, `${view} status widths`).toEqual([list.status]);
    for (const part of ["row-status", "row-priority"]) {
      const space = await room(page, `${row} .row-fields > .${part} .field-chip`, `.${part}`);
      expect(space.top >= 4 && space.bottom >= 4, `${view} ${part} has room above and below ${JSON.stringify(space)}`).toBe(true);
      if (device !== "desktop") expect(space.holder, `${view} ${part} keeps a 44px target ${JSON.stringify(space)}`).toBeGreaterThanOrEqual(44);
    }
    const order = await page.locator(row).evaluate((el) => {
      const box = (s) => el.querySelector(`:scope > ${s}`).getBoundingClientRect();
      return { id: box(".task-id"), title: box(".row-title"), assignee: box(".row-fields") };
    });
    expect(Math.abs(order.id.top - order.title.top) < 4 && order.title.left > order.id.left, `${view}: title follows the ID ${JSON.stringify(order)}`).toBe(true);
  }
}));

// Owner feedback, 28 October 2026: the phone Tree summary line uses the
// same chips as every other list.
onDevices(["phone"], () => test("phone Tree summaries use the list chips", async ({ page }) => {
  const ref = await reference(page);
  for (const view of ["tree"]) { // List has one line (phone-list-line.spec.mjs)
    const meta = `.task-row[data-task-order-row="${app.children[1].id}"] .phone-task-meta`;
    await openView(page, view, meta);
    const chips = {
      assignee: await look(page, `${meta} .task-assignee`),
      status: await look(page, `${meta} .phone-task-status`),
      priority: await look(page, `${meta} .phone-task-priority`),
    };
    listChips(ref, LIST.phone, chips, `${view} phone summary`);
    expect(await page.locator(`${meta} .field-box`).evaluate((el) => getComputedStyle(el, "::before").content), "no box, like the other lists").toBe("none");
    await expect(page.locator(`.task-row[data-task-order-row="${app.children[0].id}"] .phone-task-meta .task-assignee`), "unassigned cards show the empty avatar like other lists").toHaveCount(1);
    const row = await page.locator(`.task-row[data-task-order-row="${app.children[1].id}"]`).boundingBox();
    expect(row.height, `rows stay compact: ${row.height}`).toBeLessThanOrEqual(76);
  }
}));

onDevices(["desktop", "ipad"], () => test("Table cells use the list chips with room in each cell", async ({ page, device }) => {
  const ref = await reference(page);
  const list = LIST[device];
  const row = `[data-table-task="${app.children[1].id}"]`;
  await openView(page, "table", row);
  listChips(ref, list, {
    assignee: await look(page, `${row} td[data-column-key="assignee"] .task-assignee`),
    status: await look(page, `${row} td[data-column-key="status"] .table-cell-value`),
    priority: await look(page, `${row} td[data-column-key="priority"] .table-cell-value`),
  }, "table");
  for (const key of ["status", "priority"]) {
    const space = await room(page, `${row} td[data-column-key="${key}"] .table-cell-value`, "td");
    expect(space.top >= 4 && space.bottom >= 4, `${key} cell has room ${JSON.stringify(space)}`).toBe(true);
    const target = await page.locator(`${row} td[data-column-key="${key}"] select`).boundingBox();
    if (device !== "desktop") expect(target.height, `${key} keeps a 44px target`).toBeGreaterThanOrEqual(44);
  }
}));

onDevices(["desktop", "ipad"], () => test("Kanban cards use the list chips", async ({ page, device }) => {
  const ref = await reference(page);
  const card = `[data-drag-task="${app.children[1].id}"]`;
  await openView(page, "kanban", card);
  listChips(ref, LIST[device], { assignee: await look(page, `${card} .task-assignee`), priority: await look(page, `${card} .priority`) }, "kanban");
}));

// Owner request, 30 October 2026: on phones, relationship rows look like Tree rows: the title
// first, then the type icon, ID, the field box at the same size and the due date.
onDevices(["phone"], () => test("on phones relationship rows match the Tree rows' layout and sizes", async ({ page }) => {
  const child = app.children[1];
  const current = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === child.id);
  if (!current.due) await app.store.updateTask(app.project.id, child.id, { revision: current.revision, due: "2026-11-05" });
  const part = (selector) => page.evaluate((selector) => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), font: cs.fontSize, text: el.textContent.trim() };
  }, selector);
  const row = `.task-row[data-task-order-row="${child.id}"]`;
  await openView(page, "tree", row);
  const list = { title: await part(`${row} .phone-task-title`), key: await part(`${row} .phone-task-meta > span:not(.field-box, .due)`), box: await part(`${row} .phone-task-fields`), due: await part(`${row} .phone-task-fields .due`) };
  await page.locator(`[data-action="task-open"][data-id="${app.parent.id}"]:visible`).first().click();
  await chooseCardSection(page, "Relationships");
  const rel = `#task-form .task-relationship-row:has([data-relationship-open="${child.id}"])`;
  await expect(page.locator(rel)).toBeVisible();
  const relation = { title: await part(`${rel} .task-relationship-title`), key: await part(`${rel} .task-relationship-key`), box: await part(`${rel} .task-relationship-metadata`), due: await part(`${rel} .task-relationship-metadata > .due`) };
  const facts = JSON.stringify({ list, relation });
  expect(relation.title.font, `title size ${facts}`).toBe(list.title.font);
  expect(relation.key.font, `ID size ${facts}`).toBe(list.key.font);
  expect(relation.title.y + relation.title.h, `title on its own line above the fields ${facts}`).toBeLessThanOrEqual(relation.box.y + 1);
  expect(relation.key.x, `ID before the fields ${facts}`).toBeLessThan(relation.box.x);
  expect(Math.abs(relation.box.w - list.box.w), `field box width ${facts}`).toBeLessThanOrEqual(2);
  expect([relation.due.text, relation.due.font], `due date ${facts}`).toEqual([list.due.text, list.due.font]);
  // On a 320px phone the ID, box and date still keep apart inside the row.
  await page.setViewportSize({ width: 320, height: 700 });
  const narrow = await page.locator(rel).evaluate((row) => {
    const link = row.querySelector(".task-relationship-link").getBoundingClientRect();
    const parts = [".task-relationship-key", ".task-relationship-metadata"].map((s) => row.querySelector(s).getBoundingClientRect());
    return { apart: parts[1].left >= parts[0].right - 0.5, fits: parts[1].right <= link.right + 0.5 };
  });
  expect(narrow, "320px: ID and box (with the date) keep apart and fit").toEqual({ apart: true, fits: true });
}));

// The phone layout above is for relationship rows only: a document's linked cards keep the card
// type, ID and title on one line in that order.
onDevices(["phone", "desktop"], () => test("a document's linked cards keep type, ID and title on one line", async ({ page, device }) => {
  const doc = await app.store.createDocument(app.project.id, { title: `Linked ${device}`, body: "Notes" });
  const child = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === app.children[2].id);
  await app.store.updateTask(app.project.id, child.id, { revision: child.revision, documents: [...(child.documents || []), doc.id] });
  await page.goto(url(`documents/${doc.id}`));
  const link = page.locator(".document-linked-cards [data-action='task-open']").first();
  await expect(link).toBeVisible();
  const parts = await link.evaluate((el) => [":scope > .icon", ".task-relationship-key", ".task-relationship-title"].map((s) => { const r = el.querySelector(s).getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), middle: Math.round(r.top + r.height / 2) }; }));
  const facts = JSON.stringify(parts);
  expect(parts[0].left < parts[1].left && parts[1].left < parts[2].left, `type, ID, title left to right ${facts}`).toBe(true);
  expect(Math.max(...parts.map((p) => p.middle)) - Math.min(...parts.map((p) => p.middle)), `one line ${facts}`).toBeLessThanOrEqual(4);
}));
