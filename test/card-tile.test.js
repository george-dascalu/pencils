// A card tile's root comes from one function, cardTile in public/card-tile.js (F0.24-2): it writes
// `card-done` for a done card and data-card. A tile that writes its root by hand can forget one of
// them. This test finds a module that writes `card-done` itself, and a module that writes a card's
// root by hand (a tag with data-card): the rows are listed with their reasons. It cannot find a tile
// that writes neither; the card menu does not open on such a tile. It also keeps the list of the
// modules that build a field box (assignee, status and priority in one box): the shared box is
// `inlineTaskFields` in public/task-fields.js, and each box carries `fieldBoxStyle`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cardTile } from "../public/card-tile.js";

const count = (source, pattern) => (source.match(pattern) || []).length;
// The class in a template or a classList call, not a selector (`.card-done`) or a custom property.
const className = (name) => new RegExp(`(?<![-.\\w])${name}(?![-\\w])`, "g");
const modules = fs.readdirSync("public").filter((name) => name.endsWith(".js")).map((name) => [name, fs.readFileSync(`public/${name}`, "utf8")]);
const writers = (pattern, skip) => Object.fromEntries(modules.filter(([name]) => name !== skip).map(([name, source]) => [name, count(source, pattern)]).filter(([, found]) => found));

// The tiles that set `card-done` themselves.
const DONE = {
  "canvas-pro.js": [1, "a board's card is a board object; the board sets the class when the card changes"],
  "task-timeline.js": [1, "a Timeline bar sits inside its row, and the row is the card's root"],
};
// The card roots that a module writes by hand: rows, which are not tiles.
const ROWS = {
  "list-view.js": [1, "a List or Tree row: its title field carries the done style"],
  "grid.js": [1, "a Table row: a spreadsheet row does not fade"],
  "task-timeline.js": [2, "Timeline's rows, scheduled and not: the bar in the row carries the done class"],
};
// An attribute that a template writes on a tag, not one inside a selector (`[data-card="..."]`).
const root = /(?<![\[\w-])data-card="\$\{/g;
// The modules that build a field box, and how many.
const BOXES = {
  "task-fields.js": [1, "the shared box: List and Tree rows, Kanban, Agenda and Planner"],
  "list-view.js": [1, "a phone's row summary: its fields open popups"],
  "app.js": [1, "the card editor: the fields at control height"],
  "calendar-hours.js": [1, "Week's timed card: the box only shows the values"],
  "canvas-pro.js": [1, "a board's card: document scale"],
  "project-documents.js": [1, "a document's card rows: the box only shows the values"],
  "task-relationships.js": [2, "relationship rows and their picker"],
};
const counts = (list) => Object.fromEntries(Object.entries(list).map(([name, [found]]) => [name, found]));

test("a tile's root carries the done class only for a done card, and the card's ID", () => {
  const config = { done: ["done"] };
  assert.equal(cardTile(config, { id: "PEN-1", status: "done" }, "article", "kanban-card", 'draggable="true"', "x"), '<article class="kanban-card card-done" data-card="PEN-1" draggable="true">x</article>');
  assert.equal(cardTile(config, { id: 'a"b', status: "todo" }, "div", "agenda-row ", "", ""), '<div class="agenda-row " data-card="a&quot;b" ></div>');
});

test("the check sees the class, not a selector or a custom property", () => {
  assert.equal(count('`<div class="tile${done ? " card-done" : ""}">`; el.classList.toggle("card-done", done)', className("card-done")), 2);
  assert.equal(count('el.querySelector(".card-done"); style="--field-box-color:red"; el.matches(".live-card-state > .field-box")', className("(?:card-done|field-box)")), 0);
});

test("only cardTile writes the done class of a tile", () => {
  assert.deepEqual(writers(className("card-done"), "card-tile.js"), counts(DONE), "Draw the root of a card tile with cardTile (public/card-tile.js).");
});

test("only a row writes a card's root by hand", () => {
  assert.equal(count('`<div data-card="${esc(t.id)}">`; document.querySelector(`[data-card="${CSS.escape(id)}"]`)', root), 1);
  assert.deepEqual(writers(root, "card-tile.js"), counts(ROWS), "Draw the root of a card tile with cardTile (public/card-tile.js). A row belongs in ROWS, with the place of its done style.");
});

test("a field box comes from task-fields.js or from a module listed here, with fieldBoxStyle", () => {
  assert.deepEqual(writers(className("field-box")), counts(BOXES), "Use inlineTaskFields (public/task-fields.js) for assignee, status and priority in one box.");
  for (const [name, source] of modules) if (name !== "task-colors.js") assert.equal(count(source, /\bfieldBoxStyle\(/g), count(source, className("field-box")), `${name}: each field box carries fieldBoxStyle (public/task-colors.js)`);
});
