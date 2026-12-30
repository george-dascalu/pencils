// One attribute names the card that an element shows: `data-card="<id>"` on the card's root, in
// every view (F0.23-99; public/card-root.js). The card menu and the row editor read it, so a new card
// surface needs no line in their code. Each view keeps an attribute of its own for its drag
// (`VIEW` below). This test fails when a root has no `data-card`, when a copy of a card drops the
// view's attribute and keeps `data-card`, and when a module finds "the card of an element" from the
// views' attributes again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CARD, cardRoot } from "../public/card-root.js";

const VIEW = "task-order-row|drag-task|calendar-card|timeline-row";
const VIEW_DATA = "taskOrderRow|dragTask|calendarCard|timelineRow";
const count = (source, pattern) => (source.match(pattern) || []).length;
// An attribute that a template writes on a tag (` data-x="${...}"`), not one inside a selector (`[data-x="..."]`).
const written = (names) => new RegExp(`(?<![\\[\\w-])data-(?:${names})="\\$\\{`, "g");
// The name as a string of its own: removeAttribute("data-x"), or a list of names to remove.
const named = (names) => new RegExp(`"data-(?:${names})"`, "g");
// The views' attributes that one line names, as `data-x` or as `dataset.x`.
const distinct = (line, pattern) => new Set([...line.matchAll(pattern)].map((match) => match[1])).size;
export const aroundTheHelper = (line) => distinct(line, new RegExp(`data-(${VIEW})\\b`, "g")) > 1 || distinct(line, new RegExp(`dataset\\.(${VIEW_DATA})\\b`, "g")) > 1;

const modules = fs.readdirSync("public").filter((name) => name.endsWith(".js")).map((name) => [name, fs.readFileSync(`public/${name}`, "utf8")]);

test("the helper reads the card from the nearest root", () => {
  const root = { dataset: { card: "PEN-7" } };
  const inside = { closest: (selector) => (selector === CARD ? root : null) };
  assert.equal(cardRoot(inside)?.dataset.card, "PEN-7");
  assert.equal(cardRoot({ closest: () => null }), null);
  assert.equal(cardRoot(null), null);
});

test("the checks see a root without data-card and a lookup by the views' attributes", () => {
  assert.equal(count('<div data-drag-task="${esc(t.id)}">', written(VIEW)), 1);
  assert.equal(count('querySelector(`[data-drag-task="${CSS.escape(id)}"]`)', written(VIEW)), 0);
  assert.equal(count('<div data-drag-task="${esc(t.id)}" data-card="${esc(t.id)}">', written("card")), 1);
  assert.equal(count('`<article class="x" data-card="${esc(t.id)}" ${attributes}>`', written("card")), 1);
  assert.equal(aroundTheHelper("const id = el.dataset.taskOrderRow || el.dataset.dragTask;"), true);
  assert.equal(aroundTheHelper('el.closest("[data-task-order-row], [data-calendar-card]")'), true);
  assert.equal(aroundTheHelper('row.dataset.taskOrderRow === other.dataset.taskOrderRow && row.matches("[data-task-order-row]")'), false);
});

test("every card root that a view writes carries data-card, and a copy drops both", () => {
  let roots = 0;
  for (const [name, source] of modules) {
    if (name === "card-tile.js") continue; // the function that writes data-card for a tile
    roots += count(source, written(VIEW));
    // Line by line, so a root with data-card cannot hide one without it. A tile's root comes from
    // cardTile (public/card-tile.js), which writes data-card; test/card-tile.test.js lists the rows.
    source.split("\n").forEach((line, index) =>
      assert.ok(count(line, written("card")) + count(line, /\bcardTile\(/g) >= count(line, written(VIEW)), `${name}:${index + 1}: a tag with data-${VIEW.split("|").join(", data-")} also needs data-card="<id>" on the same line, from cardTile or by hand`));
    assert.equal(count(source, named("card")), count(source, named(VIEW)), `${name}: a copy that drops the view's attribute also drops "data-card"`);
  }
  assert.ok(roots >= 9, "the views' card roots were found");
});

test("no module finds the card of an element from the views' attributes", () => {
  const found = [];
  for (const [name, source] of modules) if (name !== "card-root.js") source.split("\n").forEach((line, index) => { if (aroundTheHelper(line)) found.push(`${name}:${index + 1}`); });
  assert.deepEqual(found, [], "Read data-card: cardRoot in public/card-root.js, or a selector with [data-card].");
});
