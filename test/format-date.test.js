// UX review, 29 December 2026: a date in a row, tile or chip was cut ("23 Jan…") once it carried
// a year. Those places use one short form: day and month, or month and a two-digit year for a date
// more than 11 months from today.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatShortDay } from "../public/format-date.js";

const today = new Date("2026-12-29T12:00:00");
const dayMonth = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

test("a date within 11 months of today shows its day and month, with no year", () => {
  for (const value of ["2026-12-29", "2027-01-10", "2027-11-30", "2026-01-05"]) assert.equal(formatShortDay(value, today), dayMonth(value));
  assert.doesNotMatch(formatShortDay("2027-01-10", today), /27/);
});

test("a date more than 11 months from today shows its month and a two-digit year", () => {
  for (const [value, year] of [["2027-12-01", "27"], ["2028-03-05", "28"], ["2025-12-31", "25"]]) {
    const text = formatShortDay(value, today), month = new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: "short" });
    assert.equal(text, `${month} '${year}`);
    assert.ok(text.length <= 8, text);
  }
});

test("no date gives no text, and a value that is no date stays as it is", () => {
  assert.equal(formatShortDay("", today), "");
  assert.equal(formatShortDay(null, today), "");
  assert.equal(formatShortDay("soon", today), "soon");
});
