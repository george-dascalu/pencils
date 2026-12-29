// One call says that a background redraw must wait, because a redraw would drop an edit, a press, a
// drag or an open menu: `refreshBlocked()` in public/features.js (F0.22-42). A second list of the
// same conditions drifts. The 30-second check had one, and it left out the focused field and the
// saves in flight, so text typed while it loaded the project could be lost (F0.23-100). This test
// finds every place that tests four or more of the hold flags together, and allows only the gate
// and the lists named in OWN.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const FLAGS = "dialog|boardTaskEditor|canvasEditing|headerMenu|selectionToolbarOpen|kanbanDragging|timelineSelecting|taskReordering|toolDragging|cameraAnimating|boardSaves|boardConflict|settingsDirty|settingsSaving";
// `state.loading` is not in the list: Back also tests it with three drag flags, to refuse a move.
// A read of a flag, not a write: `state.dialog`, `!state.kanbanDragging`, not `state.dialog = x`.
const READ = new RegExp(`state\\.(${FLAGS})\\b(?!\\s*=(?!=))`, "g");
// The lists in one source: runs of lines, no more than 2 lines apart, that read 4 or more flags.
export function holdLists(source) {
  const runs = [];
  source.split("\n").forEach((line, index) => {
    const flags = [...line.matchAll(READ)].map((match) => match[1]);
    if (!flags.length) return;
    const last = runs.at(-1);
    if (last && index - last.end <= 2) { last.end = index; flags.forEach((flag) => last.flags.add(flag)); }
    else runs.push({ end: index, flags: new Set(flags) });
  });
  return runs.filter((run) => run.flags.size >= 4).length;
}

const OWN = {
  "features.js": "the gate itself: refreshBlocked()",
  "canvas-pro.js": "a board's own check for other people's changes (canRefresh): it must run while a drawing tool is chosen, which the gate holds for",
};

test("the check sees a copy of the list, and leaves single flags alone", () => {
  assert.equal(holdLists("if (\n  state.dialog ||\n  state.canvasEditing ||\n  state.kanbanDragging ||\n  state.toolDragging\n) return;"), 1);
  assert.equal(holdLists("if (state.dialog) return;\nstate.kanbanDragging = true;\nstate.toolDragging = false;\nstate.headerMenu = null;\nif (state.taskReordering) return;"), 0);
  assert.equal(holdLists("if (state.dialog || state.headerMenu) a();\n\n\n\n\nif (state.toolDragging || state.boardSaves) b();"), 0);
});

test("only the gate lists what a background redraw waits for", () => {
  const found = {};
  for (const file of fs.readdirSync("public").filter((name) => name.endsWith(".js"))) {
    const lists = holdLists(fs.readFileSync(`public/${file}`, "utf8"));
    if (lists) found[file] = lists;
  }
  assert.deepEqual(found, Object.fromEntries(Object.keys(OWN).map((file) => [file, 1])), "Call features.refreshBlocked() (ctx.refreshBlocked in a feature module). Add a new condition to it, not to a second list.");
});
