// A drag from a handle (a card row, a group, a Table column) is cancelled by the same four things:
// a cancelled pointer, lost capture, Escape and a window that loses focus. One function installs
// them, dragCancels in public/drag-cancel.js (F0.24-3). A drag that wires them by hand can miss one.
// This test finds every module that captures a pointer, the mark of such a drag: it calls
// dragCancels, or it is listed here with the reason for its own code.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { dragCancels } from "../public/drag-cancel.js";

// The modules that capture a pointer and end the drag in their own way, and how many captures.
const BOARD = "the board has its own pointer model, with pens, touches and tools";
const RESIZER = "a resizer, not a drag with a drop: ";
const OWN = {
  "app.js": [1, BOARD],
  "board-grid.js": [1, BOARD],
  "board-layout-tools.js": [1, BOARD],
  "canvas-controls.js": [1, BOARD],
  "canvas-pro.js": [4, BOARD],
  "canvas-tool-drag.js": [1, BOARD],
  "canvas.js": [2, BOARD],
  "connector-edit.js": [1, BOARD],
  "drawing-input.js": [1, BOARD],
  "drawing-offline.js": [1, BOARD],
  "pen-tools.js": [1, BOARD],
  "board-comments.js": [1, `${RESIZER}the width of the comments panel`],
  "board-task-editor.js": [1, `${RESIZER}the width of the card editor`],
  "grid.js": [1, `${RESIZER}the width of a Table column`],
  "project-documents.js": [1, `${RESIZER}the divider of a split document`],
  "task-description-resize.js": [1, `${RESIZER}the height of a description`],
  "calendar.js": [2, "a card: touch moves the capture from the title to the card, and only a loss from the card ends the drag. The backlog's height: a resizer"],
  "calendar-unscheduled.js": [1, `${RESIZER}the size and the place of the list of cards with no date`],
  "calendar-hours.js": [2, "a range of hours: only a loss from its own slot cancels it"],
  "color-picker.js": [1, "the colour pad: each end keeps the colour, so there is no cancel"],
  "document-inline-table.js": [1, "the row and column handles of a table in a document: touch only, after a hold"],
  "home.js": [1, "Home's tiles: an interrupted move keeps its last layout and saves it"],
  "ink-capture.js": [1, "pen input for a sketch: the listeners sit on its canvas and end with it"],
  "task-timeline.js": [4, "Timeline's bar and link drags, on the chart: touch starts after a hold, and they have a cancel of their own. The width of the card list: a resizer"],
};

function listeners() {
  const found = [];
  const target = (name) => ({ addEventListener: (type, run, capture) => found.push({ name, type, run, capture }) });
  globalThis.document = target("document");
  globalThis.window = target("window");
  return (type, event = {}) => found.filter((listener) => listener.type === type).forEach((listener) => listener.run(event));
}
const key = (name) => ({ key: name, stopped: 0, preventDefault() { this.stopped += 1; }, stopImmediatePropagation() { this.stopped += 1; } });

test("the pointer of the drag cancels it, another pointer does not", () => {
  const fire = listeners();
  let drag = 7, cancelled = 0;
  dragCancels(() => drag, () => { cancelled += 1; });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    fire(type, { pointerId: 3 });
    assert.equal(cancelled, 0, `${type} of another pointer`);
    fire(type, { pointerId: 7 });
    assert.equal(cancelled, 1, type);
    cancelled = 0;
  }
  drag = undefined;
  fire("pointercancel", { pointerId: 7 });
  assert.equal(cancelled, 0, "no drag");
});

test("Escape cancels a drag and stops there; without a drag it passes", () => {
  const fire = listeners();
  let drag, cancelled = 0;
  dragCancels(() => drag, () => { cancelled += 1; });
  const free = key("Escape");
  fire("keydown", free);
  assert.deepEqual([cancelled, free.stopped], [0, 0], "no drag");
  drag = 0; // a mouse has pointer ID 0 in some browsers
  const other = key("Enter");
  fire("keydown", other);
  assert.deepEqual([cancelled, other.stopped], [0, 0], "another key");
  const escape = key("Escape");
  fire("keydown", escape);
  assert.deepEqual([cancelled, escape.stopped], [1, 2]);
});

test("a window that loses focus cancels, and the listeners sit where the view asks", () => {
  const found = [];
  const target = (name) => ({ addEventListener: (type, run, capture) => found.push([name, type, capture]) });
  globalThis.document = target("document");
  globalThis.window = target("window");
  dragCancels(() => 1, () => {}, false);
  assert.deepEqual(found, [["document", "pointercancel", false], ["document", "lostpointercapture", false], ["document", "keydown", true], ["window", "blur", undefined]]);
  found.length = 0;
  dragCancels(() => 1, () => {});
  assert.deepEqual(found.slice(0, 2), [["document", "pointercancel", true], ["document", "lostpointercapture", true]], "the capture phase, unless the view asks");
  const fire = listeners();
  let cancelled = 0;
  dragCancels(() => undefined, () => { cancelled += 1; });
  fire("blur");
  assert.equal(cancelled, 1, "cancel runs; the view's cancel does nothing without a drag");
});

test("a module that captures a pointer calls dragCancels or is listed here", () => {
  const found = {};
  for (const name of fs.readdirSync("public").filter((file) => file.endsWith(".js"))) {
    const source = fs.readFileSync(`public/${name}`, "utf8"), count = (source.match(/\.setPointerCapture\(/g) || []).length;
    if (count && !/\bdragCancels\(/.test(source)) found[name] = count;
  }
  assert.deepEqual(found, Object.fromEntries(Object.entries(OWN).map(([name, [count]]) => [name, count])), "Cancel a drag from a handle with dragCancels (public/drag-cancel.js).");
});
