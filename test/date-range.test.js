// The rules of the dates panel (F0.25-15): the end keeps its distance to the start, a fault says what to do,
// and the list of times has the length beside each end.
import test from "node:test";
import assert from "node:assert/strict";
import { inRange, lengthText, moveEnd, rangeFault, readTime, timeSteps } from "../public/date-range.js";
import { dateRangeText } from "../public/task-time-fields.js";
import { formatDay } from "../public/format-date.js";

const day = { start: "2027-01-03", due: "2027-01-03" }, hour = { ...day, start_time: "15:45", due_time: "16:45" };

test("a person types a time in a short form", () => {
  for (const [text, time] of [["1645", "16:45"], ["945", "09:45"], ["9:00", "09:00"], ["9", "09:00"], [" 16.45 ", "16:45"], ["00:00", "00:00"], ["23:59", "23:59"]]) assert.equal(readTime(text), time, text);
  for (const text of ["", "24:00", "16:60", "16:4", "noon", "12345"]) assert.equal(readTime(text), null, text);
});

test("a new start moves the end by the same length", () => {
  assert.deepEqual(moveEnd(hour, { start: "2027-01-03", start_time: "16:45" }), { due: "2027-01-03", due_time: "17:45" });
  assert.deepEqual(moveEnd(hour, { start: "2027-01-05", start_time: "15:45" }), { due: "2027-01-05", due_time: "16:45" });
  assert.deepEqual(moveEnd(hour, { start: "2027-01-03", start_time: "23:30" }), { due: "2027-01-04", due_time: "00:30" }, "past midnight");
  assert.deepEqual(moveEnd({ start: "2027-01-03", due: "2027-01-06" }, { start: "2027-01-30" }), { due: "2027-02-02" }, "days only");
  assert.deepEqual(moveEnd({ start: "", due: "2027-01-06" }, { start: "2027-01-04" }), { due: "2027-01-06" }, "without a length the end stays");
  assert.deepEqual(moveEnd({ start: "", due: "2027-01-06" }, { start: "2027-01-08" }), { due: "2027-01-08" }, "and a start after it takes it along");
  assert.deepEqual(moveEnd({ ...hour, due_time: "15:00" }, { start: "2027-01-03", start_time: "14:00" }), { due: "2027-01-03", due_time: "15:00" }, "an end before the start has no length to keep, so it stays");
});

test("the length of a range in words", () => {
  const text = (range) => lengthText({ ...hour, ...range });
  assert.equal(text({}), "1 hour");
  assert.equal(text({ due_time: "18:15" }), "2 hours 30 min");
  assert.equal(text({ due_time: "16:00" }), "15 min");
  assert.equal(text({ due: "2027-01-04" }), "1 day 1 hour");
  assert.equal(text({ due: "2027-01-05", due_time: "15:45" }), "2 days");
  assert.equal(lengthText(day), "1 day");
  assert.equal(lengthText({ ...day, due: "2027-01-05" }), "3 days");
  for (const range of [{ start: "2027-01-03", due: "" }, { ...hour, due_time: "15:00" }, { ...hour, due_time: "1" }, { ...day, due: "2027-01-01" }]) assert.equal(lengthText(range), "", JSON.stringify(range));
});

test("a fault names the field and the way out", () => {
  assert.equal(rangeFault(hour), null);
  assert.equal(rangeFault({ start: "", due: "2027-01-03" }), null);
  const year = new Date().getFullYear(), from = { start: `${year}-01-05`, due: `${year}-01-03` };
  const [fifth, third] = [5, 3].map((date) => new Date(year, 0, date, 12).toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  assert.deepEqual(rangeFault(from), { field: "due", text: `The end is before the start. Choose ${fifth} or later.` });
  assert.deepEqual(rangeFault(from, true), { field: "start", text: `The start is after the end. Choose ${third} or earlier.` }, "where a source keeps the end");
  assert.deepEqual(rangeFault({ ...hour, due_time: "15:30" }), { field: "due_time", text: "The end must be after the start. Choose 16:00 or later." });
  assert.deepEqual(rangeFault({ ...hour, due_time: "15:45" }), { field: "due_time", text: "The end must be after the start. Choose 16:00 or later." });
  assert.deepEqual(rangeFault({ ...hour, start_time: "23:50", due_time: "10:00" }), { field: "due_time", text: "The end must be after the start. Choose a later day for the end." });
  assert.deepEqual(rangeFault({ ...hour, start_time: "1" }), { field: "start_time", text: "Write a time, such as 16:45." });
  assert.deepEqual(rangeFault({ ...hour, due_time: "" }), { field: "due_time", text: "Write a time, such as 16:45." });
});

test("the list of times goes in quarters, and the ends of one day begin after the start", () => {
  const starts = timeSteps(hour, "start_time"), ends = timeSteps(hour, "due_time");
  assert.equal(starts.length, 96);
  assert.deepEqual([starts[0], starts.at(-1)], [{ time: "00:00", length: "" }, { time: "23:45", length: "" }]);
  assert.deepEqual(ends.slice(0, 2), [{ time: "16:00", length: "15 min" }, { time: "16:15", length: "30 min" }]);
  assert.equal(ends.at(-1).time, "23:45");
  const odd = { ...hour, start_time: "10:07", due_time: "10:30" };
  assert.deepEqual(timeSteps(odd, "start_time").slice(40, 42).map(({ time }) => time), ["10:00", "10:07"], "the time of the card is in the list");
  assert.deepEqual(timeSteps(odd, "due_time").slice(0, 3).map(({ time }) => time), ["10:22", "10:30", "10:37"]);
  const night = timeSteps({ ...hour, due: "2027-01-04" }, "due_time");
  assert.deepEqual([night.length, night[0]], [96, { time: "00:00", length: "8 hours 15 min" }]);
  assert.equal(timeSteps({ ...hour, start_time: "23:50" }, "due_time").length, 96, "no time is left on this day: all of them, for the next day");
});

test("the days of a range", () => {
  assert.equal(inRange("2026-11-04", "2026-11-03", "2026-11-05"), true);
  assert.equal(inRange("2026-11-06", "2026-11-03", "2026-11-05"), false);
  assert.equal(inRange("2026-11-04", "", "2026-11-05"), false);
});

test("a card's dates are one text", () => {
  const year = new Date().getFullYear(), a = `${year}-01-15`, b = `${year}-01-22`, [A, B] = [a, b].map(day => formatDay(day));
  assert.equal(dateRangeText({}), "");
  assert.equal(dateRangeText({ start: a }), `Start ${A}`);
  assert.equal(dateRangeText({ start: "", due: a }), `Due ${A}`);
  assert.equal(dateRangeText({ start: a, due: a }), A);
  assert.equal(dateRangeText({ start: a, due: b }), `${A} – ${B}`);
  assert.equal(dateRangeText({ start: a, due: a, start_time: "09:00", due_time: "17:30" }), `${A}, 09:00 – 17:30`);
  assert.equal(dateRangeText({ start: a, due: b, start_time: "14:00", due_time: "15:00" }), `${A}, 14:00 – ${B}, 15:00`);
});
