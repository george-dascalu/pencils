// One formatting toolbar everywhere (description, comments, documents, board text) with the same control set. In a card's text
// and its comments nothing scrolls (F0.24-98): the tools that do not fit are in a "…" menu, and the menu is there only for them
// (F0.25-16). The toolbar of a document scrolls sideways with snap and edge indicators on narrow screens.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openList } from "../helpers/menu-controls.mjs";
import { chooseCardPane } from "../helpers/card-panes.mjs";
import { richTool } from "../helpers/rich-tools.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Toolbar project", key: "TB" });
  const tasks = [];
  for (let i = 0; i < 4; i++) tasks.push(await store.createTask(project.id, { title: `Toolbar task ${i}` }));
  const doc = await store.createDocument(project.id, { title: "Toolbar document", body: "First line\n\nSecond line" });
  const quote = await store.createTask(project.id, { title: "Saved quote", body: "> Saved words\n" });
  const code = await store.createTask(project.id, { title: "Saved code", body: "```\nline one\nline two\n```\n" });
  return { project, tasks, doc, quote, code };
});
const open = async (page, view, wait) => {
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  await page.locator(wait).first().waitFor();
};
const openTask = async (page, id) => {
  await page.locator(`[data-action="task-open"][data-id="${id}"]:visible`).first().click();
  await page.locator("#task-form .task-description .inline-rich").waitFor();
};
// The formatting controls every surface must offer, in order, in one line.
const FORMATTING = ["Text style", "Bold", "Italic", "Strikethrough", "Highlight", "Inline code", "Bullet list", "Numbered list", "Checklist", "Link", "Code block", "Divider"];
const ROW = [...FORMATTING, "Markdown"]; // the description and the notes, which have no Preview (F0.22-96)
const STYLES = ["Paragraph", "Heading 1", "Heading 2", "Heading 3", "Quote"];
const names = (page, scope) => page.evaluate((scope) => [...document.querySelectorAll(`${scope} .rich-toolbar :is(button, summary)`)]
  .filter((el) => !el.closest(".selection-popover") && !el.matches("[data-rich-scroll]") && el.getClientRects().length)
  .map((el) => el.getAttribute("aria-label")), scope);
const moreItems = (page, scope) => page.evaluate((scope) => [...document.querySelectorAll(`${scope} .rich-more-menu .selection-popover button`)].map((el) => el.getAttribute("aria-label")), scope);
const styleItems = (page, scope) => page.evaluate((scope) => [...document.querySelectorAll(`${scope} .rich-format-menu .selection-popover button`)].map((el) => el.getAttribute("aria-label")), scope);

test("the description, comments and documents share one formatting control set", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[0].id);
  expect(await names(page, ".task-description"), "the description").toEqual(ROW);
  expect(await styleItems(page, ".task-description")).toEqual(STYLES);
  await expect(page.locator(".task-description .rich-more-menu"), "all its tools fit, so it has no menu").toBeHidden();
  await page.locator('[data-feature="task-comments"]').click();
  await expect(page.locator(".comment-rich-tools .rich-more-menu > summary")).toBeVisible();
  // The narrow composer has the tools that do not fit in its menu. Comments have Preview too.
  const row = await names(page, ".comment-rich-tools"), menu = await moreItems(page, ".comment-rich-tools");
  const all = [...ROW, "Preview"];
  expect(row, "comment composer").toEqual([...all.filter((name) => row.includes(name)), "More tools"]);
  expect(menu).toEqual(all.filter((name) => !row.includes(name)));
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await open(page, "documents", ".documents-workspace");
  await openList(page);
  await page.locator(`[data-document-open="${app.doc.id}"]`).first().click();
  // Since 0.19.31 the title is a hidden field; the document's formatting bar marks it open.
  await page.locator("#document-form .document-formatting .rich-toolbar").waitFor();
  const documentNames = await names(page, ".document-formatting");
  expect(documentNames.slice(0, FORMATTING.length), `document toolbar: ${documentNames.join(", ")}`).toEqual(FORMATTING);
  expect(await styleItems(page, ".document-formatting")).toEqual(STYLES);
  expect(documentNames, "documents keep their own view modes instead of the rich/Markdown toggle").not.toContain("Markdown");
  await expect(page.locator(".rich-more-menu, [data-document-format-select]"), "a document has no More menu or style select").toHaveCount(0);
});

test("controls sit in tight groups, with room between the groups and no lines or band", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[0].id);
  const layout = await page.evaluate(() => {
    const groups = [...document.querySelectorAll(".task-description .rich-toolbar .selection-group")].filter((g) => g.getClientRects().length);
    const gaps = [], between = groups.slice(1).map((group, i) => group.getBoundingClientRect().left - groups[i].getBoundingClientRect().right);
    for (const group of groups) {
      const items = [...group.querySelectorAll(":scope > button, :scope > details > summary, :scope > details")].filter((el) => el.getClientRects().length);
      for (let i = 1; i < items.length; i++) gaps.push(items[i].getBoundingClientRect().left - items[i - 1].getBoundingClientRect().right);
    }
    const separators = groups.slice(1).filter((g) => parseFloat(getComputedStyle(g).borderLeftWidth) > 0).length;
    return { groups: groups.length, maxGap: Math.max(...gaps), minBetween: Math.min(...between), separators, band: getComputedStyle(document.querySelector(".task-description .task-rich-tools")).backgroundColor };
  });
  expect(layout.groups, `several groups: ${JSON.stringify(layout)}`).toBe(5);
  expect(layout.maxGap, `buttons inside a group sit together: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(2);
  expect(layout.minBetween, `groups are apart: ${JSON.stringify(layout)}`).toBeGreaterThanOrEqual(4);
  expect(layout.separators, `no lines: ${JSON.stringify(layout)}`).toBe(0);
  expect(layout.band, "no grey band").toBe("rgba(0, 0, 0, 0)");
});

test("the new rich controls round-trip to Markdown", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[1].id);
  const source = page.locator('#task-form textarea[name="body"]');
  const select = (text) => page.evaluate((text) => {
    const rich = document.querySelector(".task-description .inline-rich");
    rich.focus();
    rich.innerHTML = `<p>${text}</p>`;
    document.getSelection().selectAllChildren(rich.firstElementChild);
  }, text);
  const apply = async (text, label, expected) => {
    await select(text);
    await richTool(page.locator(".task-description"), label);
    await expect.poll(async () => (await source.inputValue()).trim(), label).toMatch(expected);
  };
  await apply("shine", "Highlight", /^==shine==$/);
  await apply("mono", "Inline code", /^`mono`$/);
  await apply("todo", "Checklist", /^-\s+\[ \] todo$/m);
  await apply("block", "Code block", /^```\n?block\n?```$/m);
  await apply("after", "Divider", /---/);
  await select("title");
  await page.locator(".task-description .rich-format-menu > summary").click();
  await page.locator('.task-description .rich-format-menu [aria-label="Heading 3"]').click();
  await expect(source, "Heading 3 writes a level-3 heading").toHaveValue(/^### title$/m);
  await expect(page.locator(".task-description :is(.rich-format-menu, .rich-more-menu)[open]"), "a menu closes after a choice").toHaveCount(0);
});

test("the new document controls write Markdown", async ({ page }) => {
  await open(page, "documents", ".documents-workspace");
  await page.locator("#document-form .document-formatting .rich-toolbar").waitFor();
  await page.locator(".document-codemirror .cm-content").click();
  await page.keyboard.press("Control+End");
  await page.locator('.document-formatting .rich-toolbar [aria-label="Checklist"]').click();
  await page.locator('.document-formatting .rich-toolbar [aria-label="Highlight"]').click();
  const body = page.locator("#document-form [name=body]");
  await expect(body).toHaveValue(/- \[ \] .*==/);
  await page.locator(".document-formatting .rich-format-menu > summary").click();
  await page.locator('.document-formatting .rich-format-menu [aria-label="Heading 2"]').click();
  await expect(body).toHaveValue(/## /);
  await expect(page.locator(".document-formatting .rich-format-menu[open]"), "the style menu closes after a choice").toHaveCount(0);
});

// The tools of a card's text that do not fit go into the "…" menu, and come back when there is room.
const fits = (page, scope) => page.evaluate((scope) => {
  const bar = document.querySelector(`${scope} .rich-toolbar`), r = bar.getBoundingClientRect();
  const seen = [...bar.querySelectorAll(":is(button, summary)")].filter((el) => el.getClientRects().length && !el.closest(".selection-popover")).map((el) => ({ name: el.getAttribute("aria-label"), box: el.getBoundingClientRect() }));
  return {
    scrolls: bar.scrollWidth > bar.clientWidth || ["auto", "scroll"].includes(getComputedStyle(bar).overflowX),
    inside: seen.every(({ box }) => box.left >= r.left - 1 && box.right <= r.right + 1),
    rows: new Set(seen.map(({ box }) => Math.round(box.top))).size,
    arrows: document.querySelectorAll(`${scope} [data-rich-scroll]`).length,
    free: r.right - Math.max(...seen.map(({ box }) => box.right)) - seen[1].box.width - 10, // less than 0: one more tool and the gap before its group do not fit
    small: seen.filter(({ box }) => Math.min(box.width, box.height) < 44).map(({ name }) => name),
    row: seen.map(({ name }) => name),
  };
}, scope);
// A width that the panel does not change when it finds its place again, as it does with one in its style attribute.
const forceWidth = (page, width) => page.evaluate(async (width) => {
  const sheet = new CSSStyleSheet();
  if (width) sheet.replaceSync(`.task-dialog { width: ${width}px !important; min-width: 0 !important; }`);
  document.adoptedStyleSheets = [sheet];
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); // the tools find their places one frame after the new width
}, width);
test("a narrow panel puts the tools that do not fit into the … menu, and a wide one takes them back @gate", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[2].id);
  const scope = ".task-description";
  await expect.poll(async () => (await fits(page, scope)).row, "all the tools, and no menu").toEqual(ROW);
  // The tools leave one at a time, those used least first, and the menu has them in the order of the row.
  const leave = ["Markdown", "Divider", "Code block", "Inline code", "Strikethrough", "Numbered list", "Link", "Highlight", "Italic", "Bullet list", "Bold"];
  const counts = new Set();
  for (const width of [520, 480, 440, 400, 360, 320, 280, 240]) {
    await forceWidth(page, width);
    await expect.poll(async () => { const { scrolls, inside, rows, arrows } = await fits(page, scope); return { scrolls, inside, rows, arrows }; }, `at ${width}px`).toEqual({ scrolls: false, inside: true, rows: 1, arrows: 0 });
    const { row, free } = await fits(page, scope), moved = ROW.filter((name) => !row.includes(name));
    counts.add(moved.length);
    expect(moved, `at ${width}px the tools used least leave first`).toEqual(ROW.filter((name) => leave.slice(0, moved.length).includes(name)));
    expect(row.includes("More tools"), `at ${width}px the menu is there only for tools that do not fit`).toBe(moved.length > 0);
    if (moved.length) {
      expect(await moreItems(page, scope), `at ${width}px, in the order of the row`).toEqual(moved);
      expect(free, `at ${width}px the row has no room for one more tool`).toBeLessThan(1);
    }
  }
  expect(counts.size, "the row changes with its width").toBeGreaterThan(3);
  expect((await fits(page, scope)).row, "the text style, the checklist and the menu stay").toEqual(expect.arrayContaining(["Text style", "Checklist", "More tools"]));
  // A tool of the menu still works, and the link field opens from there.
  await page.locator(`${scope} .inline-rich`).click();
  await page.keyboard.type("word");
  await page.keyboard.press("ControlOrMeta+a");
  await richTool(page.locator(scope), "Link");
  await expect(page.locator(`${scope} .rich-link-field`)).toBeVisible();
  await expect(page.getByLabel("Link URL")).toBeFocused();
  await page.keyboard.type("https://example.com");
  await page.keyboard.press("Enter");
  await expect(page.locator('#task-form textarea[name="body"]')).toHaveValue("[word](https://example.com)");
  await forceWidth(page, 0);
  await expect.poll(async () => (await fits(page, scope)).row, "each tool is in its place again").toEqual(ROW);
});

// The "…" button needs room too: a row measured with it kept the menu where all the tools fit without it.
test("the … menu goes away at the first width with room for all the tools, also when it is open", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[2].id);
  const scope = ".task-description", more = page.locator(`${scope} .rich-more-menu > summary`);
  await expect.poll(async () => (await fits(page, scope)).row).toEqual(ROW);
  await page.locator(`${scope} .inline-rich`).click(); // the tools show while a person writes
  let width = 600;
  while (await more.isHidden() && width > 300) await forceWidth(page, width -= 8); // each call waits for the new fit
  expect(width, "the menu is there when one tool has no room").toBeGreaterThan(300);
  await more.click();
  await expect(page.locator(`${scope} .rich-more-menu > .selection-popover`)).toBeVisible();
  await more.focus();
  await forceWidth(page, width + 8);
  await expect.poll(async () => (await fits(page, scope)).row, `at ${width + 8}px`).toEqual(ROW);
  await expect(page.locator(`${scope} .rich-more-menu > .selection-popover:popover-open`), "no open menu without its button").toHaveCount(0);
  await expect(page.locator(`${scope} .rich-toolbar button:focus`), "the focus stays in the row").toHaveCount(1);
});

test("Markdown is in the row when it has room, or in the … menu, and the way back to Rich text is in the row", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[0].id);
  const scope = page.locator(".task-description"), markdown = scope.getByRole("button", { name: "Markdown", exact: true }), more = scope.locator(".rich-more-menu > summary");
  for (const width of [0, 300]) {
    await forceWidth(page, width);
    await scope.locator(".inline-rich").click();
    await expect(width ? more : markdown).toBeVisible();
    await expect(width ? markdown : more).toBeHidden();
    await richTool(scope, "Markdown");
    await expect(page.locator('#task-form textarea[name="body"]')).toBeFocused();
    await expect(more).toBeHidden();
    await scope.getByRole("button", { name: "Rich text", exact: true }).click();
    await expect(scope.locator(".inline-rich")).toBeFocused();
    await expect(width ? more : markdown, "as before").toBeVisible();
    await expect(width ? markdown : more).toBeHidden();
  }
});

onDevices(["desktop", "phone"], () => test("the field for a link has its name at the start and its button inside the panel @gate", async ({ page, device }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[3].id);
  const scope = page.locator(".task-description");
  await scope.locator(".inline-rich")[device === "phone" ? "tap" : "click"]();
  await richTool(scope, "Link");
  const field = scope.locator(".rich-link-field"), box = async (selector) => field.locator(selector).boundingBox();
  await expect(field).toBeVisible();
  const panel = await field.boundingBox(), label = await box("label"), input = await box("input"), save = await box("[data-rich-link-save]");
  expect(save.x).toBeGreaterThanOrEqual(input.x + input.width);
  expect(save.x + save.width, "the button is inside the panel").toBeLessThanOrEqual(panel.x + panel.width - 4);
  expect(label.x, "the name is above the start of the field").toBeCloseTo(input.x, 0);
  expect(input.width, "there is room for an address").toBeGreaterThan(140);
  if (device === "phone") expect(Math.min(save.width, save.height)).toBeGreaterThanOrEqual(44);
}));

onDevices(["desktop", "phone"], () => test("each row of the … menu of a comment has the width of the menu, and Preview keeps the focus", async ({ page, device }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[1].id);
  await chooseCardPane(page, "comments");
  const scope = page.locator(".comment-rich-tools"), more = scope.locator(".rich-more-menu > summary"), preview = scope.getByRole("button", { name: "Preview", exact: true });
  await more[device === "phone" ? "tap" : "click"]();
  await expect(preview).toBeVisible();
  const rows = await scope.locator(".rich-more-menu > .selection-popover").evaluate((panel) => [...panel.querySelectorAll("button")].map((row) => ({ name: row.textContent, free: panel.clientWidth - 8 - Math.round(row.getBoundingClientRect().width), cut: row.scrollWidth > row.clientWidth })));
  expect(rows.length).toBeGreaterThan(5);
  for (const row of rows) expect(row).toMatchObject({ free: 0, cut: false });
  expect((await more.locator(".icon").boundingBox()).width, "the icon has the size of the others").toBe((await scope.getByRole("button", { name: "Bold", exact: true }).locator(".icon").boundingBox()).width);
  if (device === "phone") return;
  await preview.press("Enter");
  await expect(scope.getByRole("button", { name: "Back to edit", exact: true })).toBeFocused();
}));

// The owner's request of 2 January 2027 (F0.25-16): on an iPad the row was half empty, with a menu beside the free room.
onDevices(["ipad", "ipad-portrait"], () => test("on iPad the text of a card and its full page have every tool in the row, and no … menu", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[2].id);
  const scope = ".task-description", whole = { scrolls: false, inside: true, rows: 1, small: [], row: ROW };
  const state = async () => { const { scrolls, inside, rows, small, row } = await fits(page, scope); return { scrolls, inside, rows, small, row }; };
  await page.locator(`${scope} .inline-rich`).tap();
  await expect.poll(state).toEqual(whole);
  await page.getByRole("button", { name: "Expand description", exact: true }).tap();
  await expect(page.locator(".task-dialog")).toHaveAttribute("data-description-expanded");
  await expect.poll(state, "the full page too").toEqual(whole);
}));

onDevices(["phone"], () => test("on phones each tool of a card's text and comments has 44px, and nothing scrolls", async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.tasks[2].id);
  const quiet = { scrolls: false, inside: true, rows: 1, arrows: 0, small: [] }, state = async (scope) => { const { row, free, ...rest } = await fits(page, scope); return rest; };
  await page.locator(".task-description .inline-rich").tap();
  await expect.poll(() => state(".task-description")).toEqual(quiet);
  await chooseCardPane(page, "comments");
  await page.locator(".comment-rich-tools").waitFor();
  await expect.poll(() => state(".comment-rich-tools")).toEqual(quiet);
}));

onDevices(["phone"], () => test("on phones the toolbar of a document scrolls sideways with snapping and edge indicators", async ({ page }) => {
  await open(page, `documents/${app.doc.id}`, "#document-form");
  const scope = "#document-formatting";
  const state = () => page.evaluate((scope) => {
    const scroller = document.querySelector(`${scope} .rich-toolbar`);
    const cs = getComputedStyle(scroller);
    const r = scroller.getBoundingClientRect();
    const items = [...scroller.querySelectorAll(":is(button, summary)")].filter((el) => el.getClientRects().length && !el.closest(".selection-popover"));
    const edge = r.left;
    const partial = items.filter((el) => { const b = el.getBoundingClientRect(); return b.left < edge - 1 && b.right > edge + 1; }).length;
    const groups = [...scroller.querySelectorAll(".selection-group")].filter((el) => el.getClientRects().length);
    const aligned = [...items, ...groups].some((el) => Math.abs(el.getBoundingClientRect().left - edge) <= 1.5);
    return { overflow: cs.overflowX, snap: cs.scrollSnapType, width: Math.round(r.width), scrollWidth: scroller.scrollWidth, scrollLeft: Math.round(scroller.scrollLeft), start: !!document.querySelector(`${scope} [data-rich-scroll="start"]:not([hidden])`), end: !!document.querySelector(`${scope} [data-rich-scroll="end"]:not([hidden])`), partialAtStart: partial, aligned, more: document.querySelectorAll(`${scope} .rich-more-menu`).length };
  }, scope);
  const toolbar = page.locator(`${scope} .rich-toolbar`);
  // The end indicator appears once the toolbar has measured its overflow.
  await expect(page.locator(`${scope} [data-rich-scroll="end"]`)).toBeVisible();
  const initial = await state();
  expect(["auto", "scroll"], `toolbar scrolls horizontally: ${JSON.stringify(initial)}`).toContain(initial.overflow);
  expect(initial.snap, "snap on the x axis").toMatch(/x/);
  expect(initial.scrollWidth, "there is more toolbar than fits").toBeGreaterThan(initial.width + 20);
  expect(initial.more, "no More menu").toBe(0);
  expect(!initial.start && initial.end, `only the end indicator shows at the start: ${JSON.stringify(initial)}`).toBe(true);
  await toolbar.evaluate((el) => el.scrollBy({ left: 37, behavior: "instant" }));
  // Scroll snapping settles the toolbar on a control's edge.
  await expect.poll(async () => { const s = await state(); return s.start && s.end && s.partialAtStart === 0 && s.aligned; }, "snaps with both indicators").toBe(true);
  const mid = await state();
  expect(mid.start && mid.end, `both indicators show mid-way: ${JSON.stringify(mid)}`).toBe(true);
  // The indicators are full 44px touch targets (AGENTS.md).
  const arrows = await page.locator(`${scope} [data-rich-scroll]`).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  expect(arrows.every(([w, h]) => w >= 44 && h >= 44), `scroll indicators are 44px targets: ${JSON.stringify(arrows)}`).toBe(true);
  expect(mid.partialAtStart, `no control is cut off at the left edge after snapping: ${JSON.stringify(mid)}`).toBe(0);
  expect(mid.aligned, "a control starts exactly at the left edge").toBe(true);
  const before = mid.scrollLeft;
  await page.locator(`${scope} [data-rich-scroll="end"]`).tap();
  await expect.poll(async () => (await state()).scrollLeft, "the end indicator scrolls on").toBeGreaterThan(before);
  await toolbar.evaluate((el) => el.scrollTo({ left: 1e4, behavior: "instant" }));
  await expect.poll(async () => { const s = await state(); return [s.start, s.end]; }, "only the start indicator shows at the end").toEqual([true, false]);
}));

// Engines edit a quote in different ways, so this also runs in Firefox and WebKit.
test("a saved quote becomes a paragraph, and a code block that goes away keeps its lines", { tag: "@gate" }, async ({ page }) => {
  await open(page, "list", ".task-row");
  await openTask(page, app.quote.id);
  const scope = page.locator("#task-form .task-description"), source = scope.locator('[name="body"]');
  await scope.locator(".inline-rich blockquote").click();
  await scope.locator(".rich-format-menu > summary").click();
  await scope.locator(".rich-format-menu").getByRole("button", { name: "Paragraph" }).click();
  await expect(source).toHaveValue(/^Saved words\s*$/);
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await open(page, "list", ".task-row");
  await openTask(page, app.code.id);
  await scope.locator(".inline-rich pre").click();
  await richTool(scope, "Code block");
  await expect(source).toHaveValue(/^line one\s*\nline two\s*$/);
});
