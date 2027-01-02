import test from "node:test";
import assert from "node:assert/strict";
import { edgeScroll } from "../public/calendar-carry.js";

const EDGES = { left: 50, right: 1000, top: 200, bottom: 800 }, SIZE = { day: 140, hour: 64 };
// Holds the pointer there for this long, at 60 frames in a second. Returns how far the days and the hours went.
function hold(d, sc, x, y, ms, from = 0) {
  const start = { ...sc };
  Object.assign(d, { x, y });
  for (let time = from; time <= from + ms; time += 16) edgeScroll(d, sc, EDGES, SIZE, time);
  return [sc.scrollLeft - start.scrollLeft, sc.scrollTop - start.scrollTop];
}

// Review of F0.25-29: Week opens at 07:00, and an all-day card had no way to an earlier hour.
test("a card from the all-day row moves the hours up at their top edge", () => {
  const sc = { scrollLeft: 0, scrollTop: 448 };
  assert.deepEqual(hold({ originX: 400, originY: 185 }, sc, 400, 400, 1000), [0, 0], "in the middle of the hours nothing moves");
  assert.ok(hold({ originX: 400, originY: 185 }, sc, 400, 206, 2000)[1] < -64, "more than one hour up");
  assert.deepEqual(hold({ originX: 400, originY: 210 }, sc, 400, 205, 2000), [0, 0], "a card that lies at the edge does not");
});

test("in a corner each direction waits for itself", () => {
  const sc = { scrollLeft: 0, scrollTop: 0 }, d = { originX: 400, originY: 400 };
  assert.ok(hold(d, sc, 400, 798, 2000)[1] > 64);
  assert.equal(hold(d, sc, 998, 798, 200, 2016)[0], 0, "the days wait");
  assert.ok(hold(d, sc, 998, 798, 2000, 2232)[0] > 70, "and then move");
});
