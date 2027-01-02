// A rebuild keeps a scroller where it was through public/keep-scroll.js (F0.23-98): a scroller that
// is rebuilt carries `data-keep-scroll`, and the scrollers around the rebuilt part need no mark. A
// module that writes a scroll position itself goes around that. So every module that writes one is
// in MOVES below, with how many writes it has and why they are not a rebuild's keep.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { keepScroll, keepScrollAround } from "../public/keep-scroll.js";

// `.scrollTop = x`, `.scrollLeft += x`, `[a.scrollLeft, a.scrollTop] = x` and `.scrollTo(`. A keep
// needs one of these: `scrollBy` and `scrollIntoView` cannot put a scroller back.
const WRITE = /\.scroll(?:Top|Left)\s*(?:[-+]?=(?!=)|\]\s*=(?!=))|\.scrollTo\(/g;
export const scrollWrites = (source) => (source.match(WRITE) || []).length;

const MOVES = {
  "app.js": [1, "a new page starts at the top"],
  "board-comments.js": [1, "a new comment shows the end of the list"],
  "board-task-editor.js": [5, "a new card starts at the top, the page returns after the card's board, a focused field and the caret of a long text come into view"],
  "calendar-arrange.js": [1, "Arrange shows the board from its start"],
  "calendar-create.js": [2, "the inline title editor comes into view"],
  "calendar-hours.js": [2, "the hours scroll while a time range is dragged at an edge"],
  "calendar-zoom.js": [3, "zoom keeps the hour under the pointer, and the Week grid is followed while it scrolls"],
  "calendar.js": [18, "a drag scrolls at the edges (6), Week and Planner stand on their first day (1), glide to a day, or go there at once, also past the days drawn (3), show the whole day of a new card (1), and hold their days, hours and rows when days are added, the strip grows or the rows change (4), Month stays on its week (1), and the place down the grid and the Unscheduled board are followed while they scroll, because a redraw can clear them first (2)"],
  "canvas-pro.js": [1, "the outline starts at the top"],
  "date-picker.js": [1, "the chosen time comes to the middle of the list of times"],
  "document-sheet.js": [13, "the sheet draws its own cells from the scroll position"],
  "document-table-embed.js": [4, "the table draws its own cells from the scroll position"],
  "folder-tree.js": [1, "a drag scrolls at the edges"],
  "grid.js": [2, "open: Table's columns menu keeps the sideways position only"],
  "kanban-drag.js": [2, "a drag scrolls at the edges"],
  "kanban-layout.js": [2, "the board settles on a whole column"],
  "navigation.js": [9, "Back and Forward return to the place"],
  "project-create.js": [1, "a step starts at the top"],
  "project-documents.js": [2, "followed while it scrolls: the editor is built later than the page"],
  "project-settings.js": [3, "followed while it scrolls: a section loads later than the page, and a phone goes back to its list of the sections"],
  "scroll-gestures.js": [3, "a drag that scrolls"],
  "search-items.js": [1, "a drag scrolls at the edges"],
  "selection-toolbar.js": [1, "followed while the selection lasts: the canvas can remove the toolbar first"],
  "table-column-drag.js": [5, "the table stays in place while a column is dragged, and scrolls at the edges"],
  "table-tools.js": [2, "open: Table's menus keep the sideways position only"],
  "task-group-order.js": [1, "a drag scrolls at the edges"],
  "tracker-week.js": [1, "a drag scrolls at the edges"],
  "task-reorder.js": [4, "a drag scrolls at the edges (3); open: the view's scroller after a move (1)"],
  "task-timeline.js": [2, "Today comes into view (1), and Timeline is followed while it scrolls, because it is drawn after the page (1)"],
  "task-row-editor.js": [1, "open: the view's scroller after a field change, a different element in each view"],
  "toolbar-scroll.js": [1, "the chosen control comes to the middle"],
};

const scroller = (name, left = 0, top = 0) => ({ dataset: { keepScroll: name }, scrollLeft: left, scrollTop: top, scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; } });
const at = (el) => [el.scrollLeft, el.scrollTop];

test("the pattern counts writes of a scroll position, not reads", () => {
  assert.equal(scrollWrites("a.scrollTop = 1; b.scrollLeft += 2; c.scrollTop -= 3; d.scrollTo(0, 0); [e.scrollLeft, e.scrollTop] = f;"), 5);
  assert.equal(scrollWrites("if (a.scrollTop === b.scrollTop && a.scrollLeft >= 0) x = a.scrollTop; scrollToTask(1);"), 0);
});

test("a marked scroller is put back on the element that carries its name after the rebuild", () => {
  const page = { marked: [scroller("tree", 5, 40), scroller("column", 0, 10), scroller("column", 0, 20), scroller("gone", 0, 30)], querySelectorAll() { return this.marked; } };
  const restore = keepScroll(page);
  // The rebuild: new elements at the start, one name gone, one new.
  const rebuilt = [scroller("column"), scroller("new"), scroller("column"), scroller("tree")];
  page.marked = rebuilt;
  restore();
  assert.deepEqual(rebuilt.map(at), [[0, 10], [0, 0], [0, 20], [5, 40]]);
});

test("the scrollers around a rebuilt part are put back, and those that were not scrolled are left", () => {
  const still = { scrollLeft: 0, scrollTop: 0, parentElement: null, scrollTo() { throw new Error("not scrolled"); } };
  const pane = { ...scroller("", 0, 300), parentElement: still };
  const restore = keepScrollAround({ parentElement: pane });
  pane.scrollTop = 0; // the browser moved it while the part was empty
  restore();
  assert.deepEqual(at(pane), [0, 300]);
});

test("no module in public/ writes a scroll position that is not listed here", () => {
  const found = {};
  for (const file of fs.readdirSync("public").filter((name) => name.endsWith(".js") && name !== "keep-scroll.js")) {
    const count = scrollWrites(fs.readFileSync(`public/${file}`, "utf8"));
    if (count) found[file] = count;
  }
  const listed = Object.fromEntries(Object.entries(MOVES).map(([file, [count]]) => [file, count]));
  assert.deepEqual(found, listed, "A rebuild that keeps a scroller marks it with data-keep-scroll and calls keepScroll (public/keep-scroll.js). List a write of another kind in MOVES, with its reason.");
});
