// UX review, 29 December 2026: a date in a row, tile or chip was cut ("23 Jan…") once it carried
// a year. Those places use one short form: day and month, or month and a two-digit year for a date
// more than 2 months before this month or more than 9 months after it. Those 12 months hold each day
// and month one time, so a date with no year names one day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatShortDay, formatDayTitle, formatDay } from "../public/format-date.js";

const today = new Date("2026-12-29T12:00:00");
const dayMonth = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

test("a date from 2 months back to 9 months ahead shows its day and month, with no year", () => {
  for (const value of ["2026-12-29", "2027-01-10", "2027-09-30", "2026-10-01"]) assert.equal(formatShortDay(value, today), dayMonth(value));
  assert.doesNotMatch(formatShortDay("2027-01-10", today), /27/);
});

test("a date outside those months shows its month and a two-digit year", () => {
  for (const [value, year] of [["2027-10-01", "27"], ["2028-03-05", "28"], ["2026-09-30", "26"], ["2026-02-01", "26"], ["2025-12-31", "25"]]) {
    const text = formatShortDay(value, today), month = new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: "short" });
    assert.equal(text, `${month} '${year}`);
    assert.ok(text.length <= 8, text);
  }
});

test("no two dates that show a day and month share their text", () => {
  const seen = new Map(), pad = (n) => String(n).padStart(2, "0");
  for (const d = new Date("2025-06-01T12:00:00"); d < new Date("2028-06-01T12:00:00"); d.setDate(d.getDate() + 1)) {
    const value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, text = formatShortDay(value, today);
    if (/'\d\d$/.test(text)) continue;
    assert.ok(!seen.has(text), `"${text}" is both ${seen.get(text)} and ${value}`);
    seen.set(text, value);
  }
  assert.equal(seen.size, 365);
});

test("no date gives no text, and a value that is no date stays as it is", () => {
  assert.equal(formatShortDay("", today), "");
  assert.equal(formatShortDay(null, today), "");
  assert.equal(formatShortDay("soon", today), "soon");
});

test("the heading of a day says Today and Yesterday, then the date", () => {
  const now = new Date("2026-12-30T00:20:00");
  assert.equal(formatDayTitle("2026-12-30T00:01:00", now), "Today");
  assert.equal(formatDayTitle("2026-12-29T23:59:00", now), "Yesterday");
  assert.equal(formatDayTitle("2026-12-28T12:00:00", now), formatDay("2026-12-28"));
  assert.equal(formatDayTitle("2026-12-31T12:00:00", now), formatDay("2026-12-31"), "a clock that is ahead");
});
