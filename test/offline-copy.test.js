import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { offlineCopy } from "../public/offline-copy.js";

// One module state, so the steps run in the order of a page's life.
test("a page takes copies at its start and while it shows one, and tells its modules when they are replaced", () => {
  assert.equal(offlineCopy.accepts, true, "a start may open from copies");
  offlineCopy.answered();
  assert.equal(offlineCopy.accepts, false, "the server has answered: no copy from here on");
  offlineCopy.add("/projects/p-1?boards=summary", "2026-10-14T10:00:00.000Z");
  assert.equal(offlineCopy.active, true);
  assert.equal(offlineCopy.accepts, true, "a page that shows copies may take more");
  let told = 0;
  offlineCopy.whenLive(() => told++);
  offlineCopy.clear();
  assert.equal(told, 0, "the sign-in page replaces nothing");
  offlineCopy.add("/overview", "2026-10-14T10:00:00.000Z");
  offlineCopy.leave();
  assert.deepEqual([offlineCopy.active, offlineCopy.accepts, told], [false, false, 1]);
});

// replaceCopy in features.js loads these again from the server; any other module that keeps such an
// answer must drop it itself, or the page shows the copy's data after it says that it is live.
const replaced = ["bookmarks.js", "bottom-bar.js", "home.js", "hotkeys.js", "planning.js", "search-items.js"];
test("every module that keeps an answer the worker has a copy of gives it up when the page turns live", () => {
  const dir = path.resolve("public"), kept = /api\(\s*[`'"]\/(overview|home|visits|bar|bookmarks|hotkeys|search-items)\b(?![^)]*method:)/;
  const readers = fs.readdirSync(dir).filter((file) => file.endsWith(".js") && kept.test(fs.readFileSync(path.join(dir, file), "utf8")));
  assert.ok(readers.length >= replaced.length, "the modules were read");
  assert.deepEqual(readers.filter((file) => !replaced.includes(file) && !fs.readFileSync(path.join(dir, file), "utf8").includes("offlineCopy.whenLive(")), []);
});
