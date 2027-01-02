// The lines of a tracker: what Pencils writes, what it reads from a text that a person wrote, and the numbers from them.
import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, readFields, fieldText, readLine, writeLine, readEntries, changeLog, trackerFault, trend, periods, dayCount, lastChange, isTracker, cellText, copyWeek, suggestions, addDays, byDay, dayText, daysOf, yearly, trackerFor, isOffered } from "../public/tracker-model.js";

const of = (...log) => readFields(log);
const weight = of("Weight: kg"), run = of("Kind: Run | Swim | Strength", "Time: min", "Distance: km");

test("a field is a number with a unit, a choice, a scale or a text", () => {
  assert.deepEqual(of("Weight: kg", "Glasses: number", "Steps", "Kind: Run | Swim", "Mood: 1-5", "Plant: text"), [
    { name: "Weight", kind: "number", unit: "kg" }, { name: "Glasses", kind: "number", unit: "" }, { name: "Steps", kind: "number", unit: "" },
    { name: "Kind", kind: "choice", options: ["Run", "Swim"] }, { name: "Mood", kind: "scale", min: 1, max: 5 }, { name: "Plant", kind: "text" }]);
  for (const text of ["Weight: kg", "Glasses: number", "Kind: Run | Swim", "Mood: 1-5", "Plant: text"]) assert.equal(fieldText(of(text)[0]), text);
});

test("each written line reads back the same", () => {
  const cases = [[["Weight: kg"], { Weight: 80.6 }, "late dinner, 3 friends"], [["Kind: Run | Swim", "Time: min", "Distance: km"], { Kind: "Run", Time: 35, Distance: 5.2 }, "easy"],
    [["Dose: tablet"], { Dose: 1 }, ""], [["Upper: mmHg", "Lower: mmHg"], { Upper: 121, Lower: 79 }, ""], [["Mood: 1-5"], { Mood: 4 }, ""], [[], {}, "chapter 3"], [["Glasses: number"], { Glasses: 2 }, ""],
    [["Plant: text"], { Plant: "Fern" }, "new pot"], [["Volume: m2"], { Volume: -3 }, ""]];
  for (const [log, values, note] of cases) {
    const fields = of(...log), line = writeLine({ at: "2027-01-01 07:12", values, note }, fields), back = readLine(line, fields);
    assert.deepEqual([back.at, back.values, back.note, back.unread], ["2027-01-01 07:12", values, note, []], line);
  }
  assert.equal(writeLine({ at: "2027-01-01 07:12", values: { Weight: 80.6 }, note: "late" }, weight), "- 2027-01-01 07:12 80.6 kg, late");
  assert.equal(writeLine({ at: "2026-12-28 18:30", values: { Kind: "Run", Time: 35 }, note: "" }, run), "- 2026-12-28 18:30 Kind: Run, Time: 35 min");
  assert.equal(writeLine({ at: "2027-01-01", values: {}, note: "" }, []), "- 2027-01-01 done");
});

test("a line that a person wrote is read, or it is reported and never guessed", () => {
  const values = (line, fields) => { const one = readLine(line, fields); return one && [one.values, one.unread]; };
  assert.deepEqual(values("- 2027-01-01 80,6", weight), [{ Weight: 80.6 }, []]);
  assert.deepEqual(values("* 2027-01-01T07:12 80.6kg\r", weight), [{ Weight: 80.6 }, []]);
  assert.deepEqual(values("- 2027-01-01 07:12\u00a080.6\u202fKG", weight), [{ Weight: 80.6 }, []]);
  // The text editor of a card writes a list with more spaces, and a backslash before a mark.
  assert.deepEqual(readLine("-   2027-01-01 07:12 80.6 kg, 5 \\* 3 \\[x\\]", weight).note, "5 * 3 [x]");
  assert.deepEqual(values("- 2027-01-01 kind: run, time: 35 min", run), [{ Kind: "Run", Time: 35 }, []]);
  // A field that came later: the old lines without a name belong to the first field.
  assert.deepEqual(values("- 2027-01-01 80.6 kg", of("Weight: kg", "Fat: %")), [{ Weight: 80.6 }, []]);
  for (const [line, fields, wrong] of [["- 2027-01-01 80.6 lb", weight, "80.6 lb"], ["- 2027-01-01 1,234", weight, "1,234"], ["- 2027-01-01 Mood: 9", of("Mood: 1-5"), "Mood: 9"], ["- 2027-01-01 Kind: Bike", run, "Kind: Bike"]])
    assert.deepEqual(values(line, fields), [{}, [wrong]], line);
  // A number with the unit of a field is a value, and the line says to which field it belongs.
  for (const [line, fields, wrong] of [["- 2026-12-28 18:30 Run, 35 min, 5.2 km", run, ["35 min", "5.2 km"]], ["- 2027-01-01 +3 kg", weight, ["+3 kg"]], ["- 2027-01-01 .5 kg", weight, [".5 kg"]], ["- 2027-01-01 about 80 kg", weight, ["about 80 kg"]],
    ["- 2026-12-28 Kind: Run, Time 35 min", run, ["Time 35 min"]], ["- 2026-12-28 Time: 35 min, Time: 40 min", run, ["Time: 40 min"]], ["- 2027-01-01 weight 80", weight, ["weight 80"]]])
    assert.deepEqual(readLine(line, fields).unread, wrong, line);
  assert.equal(readLine("- 2026-12-28 Kind: Run, time well spent", run).note, "time well spent");
  // In a habit, a date with a colon starts a plan, unless it says "done".
  assert.deepEqual(readEntries("- 2027-01-10: buy new shoes\n- 2027-01-02: done\n- 2027-01-03 read\n", []), { entries: [readLine("- 2027-01-02: done", []), readLine("- 2027-01-03 read", [])], unread: [] });
  assert.equal(readLine("- 2027-01-01 80 kg, lost 2 kg", weight).note, "lost 2 kg");
  assert.deepEqual(values("- 2027-01-01: 80 kg", weight), [{ Weight: 80 }, []]);
  // The text editor of a card writes a backslash before a low line too.
  assert.deepEqual(values("-   2027-01-01 Body\\_fat: 20 %", of("Body_fat: %", "Kind: Long_run | Swim")), [{ Body_fat: 20 }, []]);
  // A field that is gone stays as text of the line.
  assert.deepEqual([readLine("- 2026-12-28 Kind: Run, Time: 35 min", of("Kind: Run")).values, readLine("- 2026-12-28 Kind: Run, Time: 35 min", of("Kind: Run | Swim")).note], [{}, "Time: 35 min"]);
  for (const line of ["A plan", "- buy milk", "- 2027-02-30 80 kg", "- 2027-01-01 25:10 80 kg", "2027-01-01 80 kg", "      - 2027-01-01 80 kg"]) assert.equal(readLine(line, weight), null, line);
});

test("the entries of a text are in the order of time, and the same line counts one time", () => {
  const { entries, unread } = readEntries("My plan\n\n- 2027-01-02 08:00 80 kg\n- 2027-01-01 07:12 81 kg\n- 2027-01-02 08:00 80 kg\n- 2027-01-03 79 lb\n- milk\n- 2027-01-03 a day without a scale\n", weight);
  assert.deepEqual(entries.map(({ at, values }) => [at, values.Weight]), [["2027-01-01 07:12", 81], ["2027-01-02 08:00", 80]], "a line with words only is no entry");
  assert.deepEqual(unread, ["- 2027-01-03 79 lb"]);
  const wrong = ["- 2027-02-30 80 kg", "- 2027-01-01 25:10 80 kg", "- 2027-01-01, 80 kg"];
  assert.deepEqual(readEntries(`- 2027-01-04: a new plan\n${wrong.join("\n")}\n2027-01-01 is a day\n`, weight), { entries: [], unread: wrong }, "a line with a date that is not clear is named");
  assert.equal(entries[1].raw, "- 2027-01-02 08:00 80 kg");
});

test("a log adds, changes and removes one line and leaves the other text", () => {
  const line = "- 2027-01-01 07:12 80.6 kg", next = "- 2027-01-01 07:12 80.9 kg, late";
  assert.equal(changeLog("", { add: line }, weight), `${line}\n`);
  assert.equal(changeLog("Why I do this.", { add: line }, weight), `Why I do this.\n\n${line}\n`);
  assert.equal(changeLog("- 2026-12-31 81 kg", { add: line }, weight), `- 2026-12-31 81 kg\n${line}\n`);
  assert.equal(changeLog(`${line}\n`, { add: line }, weight), `${line}\n`, "a second send of the same entry changes nothing");
  assert.equal(changeLog(`Text\n\n${line}\n- milk\n`, { remove: line, add: next }, weight), `Text\n\n${next}\n- milk\n`);
  assert.equal(changeLog(`Text\n\n${line}\r\n- milk\n`, { remove: line }, weight), "Text\n\n- milk\n");
  // The text editor wrote the list again in its own form.
  const edited = "Text\n\n-   2027-01-01 07:12 80.6 kg, a _big_ dinner\n-   milk";
  assert.equal(changeLog(edited, { remove: "- 2027-01-01 07:12 80.6 kg, a *big* dinner", add: next }, weight), `Text\n\n${next}\n-   milk`);
  assert.equal(changeLog(edited, { add: "- 2027-01-01 07:12 80.6 kg, a *big* dinner" }, weight), edited);
  assert.throws(() => changeLog("Text\n", { remove: line }, weight), /not in the card/);
  assert.equal(changeLog(`${next}\n`, { remove: line, add: next }, weight), `${next}\n`, "a second send of the same change changes nothing");
  // A line with a value that is not clear is a line of its own, and no change takes it.
  const unclear = "- 2027-01-01 07:00 Kind: Run, Time: 35 mins", clear = "- 2027-01-01 07:00 Kind: Run";
  assert.equal(changeLog(`${unclear}\n${clear}\n`, { remove: clear }, run), `${unclear}\n`);
  assert.equal(changeLog(`${unclear}\n`, { add: clear }, run), `${unclear}\n${clear}\n`);
  for (const wrong of ["80 kg", "- 2027-01-01 80 lb", "- 2027-01-01 only words", `${line}\n# Title`, "- 2027-01-01  80.6 kg", 5, `- 2027-01-01 80 kg, ${"a".repeat(4000)}`])
    assert.throws(() => changeLog("", { add: wrong }, weight), /entry/, String(wrong).slice(0, 40));
  assert.throws(() => changeLog("", {}, weight), /entry/);
  assert.equal(changeLog("", { add: "- 2027-01-01 07:12 done, chapter 3" }, []), "- 2027-01-01 07:12 done, chapter 3\n");
});

test("a card is a tracker when it says what it logs", () => {
  assert.deepEqual([{ type: "tracker", log: [] }, { type: "tracker", log: "Rain: mm" }, { type: "tracker" }, { type: "task", log: [] }, null].map(isTracker), [true, true, false, false, false]);
});

test("the settings of a tracker are checked", () => {
  for (const { log, show, per } of Object.values(PRESETS)) assert.equal(trackerFault({ log, show, per }), "");
  assert.equal(trackerFault({}), "");
  assert.equal(trackerFault({ log: [], show: "days", goal: 5, per: "week" }), "");
  const many = (count) => ({ log: [`Exercise: ${Array.from({ length: count }, (_, i) => `An exercise with a long name ${i + 1}`).join(" | ")}`, "Load: kg"] });
  assert.equal(trackerFault(many(60)), "");
  assert.match(trackerFault(many(61)), /2 to 60 different choices/);
  for (const [one, text] of [[{ log: "Weight" }, /up to 8/], [{ log: Array(9).fill("A: kg") }, /up to 8/], [{ log: [5] }, /up to 8/], [{ log: ["Time: min", "time: h"] }, /two fields/], [{ log: [": kg"] }, /name/], [{ log: ["constructor: kg"] }, /name/], [{ log: ["__proto__: kg"] }, /name/], [{ log: ["A, b: kg"] }, /name/], [{ log: ["2 x: kg"] }, /name/],
    [{ log: ["Kind: Run |"] }, /choice/], [{ log: ["Kind: Run | run"] }, /choice/], [{ log: ["Kind: a, b | c"] }, /choice/], [{ log: ["Mood: 5-1"] }, /scale/], [{ log: ["Mood: 0-500"] }, /scale/], [{ log: ["A: k, g"] }, /unit/],
    [{ log: ["Plant: text"], show: "line" }, /number/], [{ log: [], show: "pie" }, /Show/], [{ log: [], goal: "5" }, /goal/], [{ log: [], show: "days", goal: -1 }, /goal/], [{ log: [], per: "year" }, /day, week or month/]])
    assert.match(trackerFault(one), text, JSON.stringify(one));
});

test("the trend follows the values slowly, also over days without an entry", () => {
  const points = Array.from({ length: 30 }, (_, i) => ({ at: `2026-12-${String(i + 1).padStart(2, "0")} 07:00`, value: 80 + (i % 2 ? 1 : -1) }));
  const line = trend(points);
  assert.equal(line[0], 79);
  assert.ok(Math.abs(line.at(-1) - 80) < 0.3);
  const gap = trend([{ at: "2026-01-01", value: 90 }, { at: "2026-12-31", value: 80 }]);
  assert.ok(Math.abs(gap[1] - 80) < 0.01, "after a long gap the old value has no weight");
  // Each value of a day has the same weight, with a time or without one: three sets with more load each are one day.
  assert.deepEqual(trend([{ at: "2027-01-01", value: 20 }, { at: "2027-01-01", value: 23 }, { at: "2027-01-01 18:30", value: 26 }]), [23, 23, 23]);
  const days = trend([{ at: "2026-12-25", value: 20 }, { at: "2027-01-01 07:00", value: 28 }, { at: "2027-01-01 19:00", value: 32 }]);
  assert.deepEqual([days[0], days[1]], [20, days[2]]);
  assert.ok(days[1] > 25 && days[1] < 26, "a week gives the new day approximately half of the weight");
  assert.equal(lastChange([{ at: "2027-01-01", value: 80 }]), null);
  assert.equal(lastChange([{ at: "2026-12-26", value: 80 }, { at: "2027-01-01", value: 80 }]), null);
  // The words name the days that the change took.
  assert.deepEqual(lastChange([{ at: "2026-12-20", value: 80 }, { at: "2027-01-01", value: 80 }]), { value: 0, days: 12 });
  assert.deepEqual(lastChange([{ at: "2026-12-25 07:00", value: 80 }, { at: "2026-12-30 07:00", value: 80 }, { at: "2027-01-01 07:05", value: 80 }]), { value: 0, days: 7 });
  assert.deepEqual(lastChange([{ at: "2026-12-25 19:00", value: 80 }, { at: "2027-01-01 07:00", value: 80 }]), { value: 0, days: 7 }, "the same day of the week, at each time");
});

test("a total is for each day, week or month, and a week starts on Monday", () => {
  const entries = readEntries("- 2026-12-27 Time: 10 min\n- 2026-12-28 Time: 20 min\n- 2027-01-01 Time: 30 min\n- 2027-01-01 18:00 Kind: Swim\n", run).entries;
  assert.deepEqual(periods(entries, run[1], "week", 3, "2027-01-01"), [{ start: "2026-12-14", value: 0 }, { start: "2026-12-21", value: 10 }, { start: "2026-12-28", value: 50 }]);
  assert.deepEqual(periods(entries, run[1], "month", 2, "2027-01-31"), [{ start: "2026-12-01", value: 30 }, { start: "2027-01-01", value: 30 }]);
  assert.deepEqual(periods(entries, run[1], "day", 2, "2027-01-01").map((one) => one.value), [0, 30]);
  assert.deepEqual(periods(entries, null, "week", 1, "2027-01-01"), [{ start: "2026-12-28", value: 3 }], "without a number it counts the entries");
  assert.equal(dayCount(entries, "week", "2027-01-01"), 2);
  assert.equal(dayCount(readEntries("- 2027-01-01 done\n- 2027-01-01 09:00 done\n- 2026-12-29 read\n", []).entries, "week", "2027-01-01"), 2);
});

const MEALS = ["Breakfast: text", "Lunch: text", "Dinner: text"], meals = readFields(MEALS, "week");
const put = (body, set, fields = meals) => changeLog(body, { set }, fields);

test("in a week, words after a comma belong to the meal before them", () => {
  const line = "- 2027-01-04 Breakfast: Porridge, Lunch: Rice, beans and salad, Dinner: [[Bean chilli]], bread";
  assert.deepEqual([readLine(line, meals).values, readLine(line, meals).note, readLine(line, meals).unread], [{ Breakfast: "Porridge", Lunch: "Rice, beans and salad", Dinner: "[[Bean chilli]], bread" }, "", []]);
  assert.equal(writeLine(readLine(line, meals), meals), line);
  // A day that a person prepared by hand, with places that are empty.
  assert.deepEqual([readLine("- 2027-01-04 Breakfast: , Lunch: , Dinner: Pizza", meals).values, readLine("- 2027-01-04 Breakfast: , Lunch: , Dinner: Pizza", meals).unread], [{ Dinner: "Pizza" }, []]);
  // With one meal the line has no name.
  assert.deepEqual(readLine("- 2027-01-04 Rice, beans", readFields(["Dinner: text"], "week")).values, { Dinner: "Rice, beans" });
  // Another look keeps its notes: the words after the comma are no part of the text there.
  assert.deepEqual([readLine("- 2027-01-04 Lunch: Rice, a good day", readFields(MEALS, "days")).values, readLine("- 2027-01-04 Lunch: Rice, a good day", readFields(MEALS)).note], [{ Lunch: "Rice" }, "a good day"]);
  assert.equal(trackerFault({ log: MEALS, show: "week" }), "");
  assert.match(trackerFault({ log: [], show: "week" }), /week needs a field/i);
});

test("a meal goes to its place, and one line holds the day", () => {
  const monday = "- 2027-01-04 Breakfast: Porridge, Lunch: Soup";
  assert.equal(put("", [{ day: "2027-01-04", field: "Lunch", to: "Soup" }]), "- 2027-01-04 Lunch: Soup\n");
  assert.equal(put("My plan.", [{ day: "2027-01-04", field: "Lunch", to: "Rice, beans" }]), "My plan.\n\n- 2027-01-04 Lunch: Rice, beans\n");
  assert.equal(put(`${monday}\n`, [{ day: "2027-01-04", field: "Dinner", to: "Pizza" }]), `${monday}, Dinner: Pizza\n`);
  assert.equal(put(`${monday}\n`, [{ day: "2027-01-04", field: "Lunch", from: "Soup", to: "Salad" }]), "- 2027-01-04 Breakfast: Porridge, Lunch: Salad\n");
  assert.equal(put(`${monday}\n`, [{ day: "2027-01-04", field: "Lunch", from: "Soup" }]), "- 2027-01-04 Breakfast: Porridge\n");
  assert.equal(put("Text\n\n- 2027-01-04 Lunch: Soup\n- milk\n", [{ day: "2027-01-04", field: "Lunch", from: "Soup", to: "" }]), "Text\n\n- milk\n", "a day with no meal has no line");
  // The days are in their order, also when a person plans Friday before Tuesday. Lines below an entry stay with it.
  const two = "- 2027-01-04 Lunch: Soup\n    - with bread\n- 2027-01-08 Lunch: Rice\n\nMy notes\n";
  assert.equal(put(two, [{ day: "2027-01-05", field: "Dinner", to: "Fish" }]), two.replace("- 2027-01-08", "- 2027-01-05 Dinner: Fish\n- 2027-01-08"));
  assert.equal(put(two, [{ day: "2027-01-09", field: "Dinner", to: "Fish" }]), two.replace("Rice\n", "Rice\n- 2027-01-09 Dinner: Fish\n"));
  assert.equal(put(two, [{ day: "2027-01-02", field: "Dinner", to: "Fish" }]), `- 2027-01-02 Dinner: Fish\n${two}`);
  assert.equal(put("- 2027-01-04 Lunch: Soup\n    - with bread\n", [{ day: "2027-01-05", field: "Lunch", to: "Rice" }]), "- 2027-01-04 Lunch: Soup\n    - with bread\n- 2027-01-05 Lunch: Rice\n");
  // A line of the day that Pencils cannot read stays as it is, and the new line comes after it.
  const mixed = readFields(["Lunch: text", "Energy: kcal"], "week"), strange = "- 2027-01-05 Energy: much\n- 2027-01-06 Lunch: Rice\n";
  assert.equal(put(strange, [{ day: "2027-01-05", field: "Lunch", to: "Soup" }], mixed), strange.replace("much\n", "much\n- 2027-01-05 Lunch: Soup\n"));
  // The time of an entry from Log, or from a shortcut, stays.
  assert.equal(put("- 2027-01-04 12:00 Lunch: Soup\n", [{ day: "2027-01-04", field: "Dinner", to: "Fish" }]), "- 2027-01-04 12:00 Lunch: Soup, Dinner: Fish\n");
});

test("two lines of one day are one day, and a change leaves one of each meal", () => {
  const body = "- 2027-01-04 Lunch: Soup\n- 2027-01-04 18:00 Lunch: Bread, Dinner: Fish\n", { entries } = readEntries(body, meals);
  assert.equal(cellText(entries, meals[1]), "Soup, Bread");
  assert.equal(put(body, [{ day: "2027-01-04", field: "Lunch", from: "Soup, Bread", to: "Salad" }]), "- 2027-01-04 Lunch: Salad\n- 2027-01-04 18:00 Dinner: Fish\n");
  assert.equal(put(body, [{ day: "2027-01-04", field: "Lunch", from: "Soup, Bread" }]), "- 2027-01-04 18:00 Dinner: Fish\n");
});

test("a move changes two places together, and its reverse gives the old text back", () => {
  const body = "- 2027-01-04 Lunch: Soup\n- 2027-01-05 Lunch: Rice, Dinner: Fish\n", swap = [{ day: "2027-01-04", field: "Lunch", from: "Soup", to: "Fish" }, { day: "2027-01-05", field: "Dinner", from: "Fish", to: "Soup" }];
  const next = put(body, swap);
  assert.equal(next, "- 2027-01-04 Lunch: Fish\n- 2027-01-05 Lunch: Rice, Dinner: Soup\n");
  assert.equal(put(next, swap.map((one) => ({ ...one, from: one.to, to: one.from }))), body);
  assert.equal(put(next, swap), next, "a second send of the same change changes nothing");
});

test("a place that another device changed stays, and a wrong place is refused", () => {
  const body = "- 2027-01-04 Lunch: Soup\n", day = "2027-01-04";
  // One wrong place stops all of them.
  assert.throws(() => put(body, [{ day, field: "Dinner", to: "Fish" }, { day, field: "Lunch", to: "Rice" }]), (error) => error.gone && /Lunch of this day has other words now/.test(error.message));
  for (const set of [[], {}, "x", null, Array(101).fill({ day, field: "Lunch", to: "a" }), [null], [{ day, field: "Snack", to: "a" }], [{ day: "2027-02-30", field: "Lunch", to: "a" }], [{ day, field: "Lunch", to: "a\nb" }], [{ day, field: "Lunch", to: 5 }], [{ day, field: "Dinner", to: "a".repeat(2001) }]])
    assert.throws(() => put(body, set), /place/, JSON.stringify(set)?.slice(0, 50));
  // The limits themselves are good: 100 places, and 2000 characters.
  const many = Array.from({ length: 100 }, (_, i) => ({ day: addDays("2027-02-01", i), field: "Lunch", to: "a".repeat(2000) }));
  assert.equal(readEntries(put("", many), meals).entries.length, 100);
  // Words that the line cannot hold are refused, and never saved as another meal.
  for (const to of ["Soup, dinner: cake", " ", "Soup "]) assert.throws(() => put("", [{ day, field: "Lunch", to }]), /different way|place/, to);
  assert.throws(() => put("", [{ day, field: "Dinner", to: "18:30 pizza" }], readFields(["Dinner: text"], "week")), /different way/);
  assert.throws(() => put("", [{ day, field: "Energy", to: "much" }], readFields(["Lunch: text", "Energy: kcal"], "week")), /cannot read/);
  assert.equal(put("", [{ day, field: "Energy", to: "500" }], readFields(["Lunch: text", "Energy: kcal"], "week")), "- 2027-01-04 Energy: 500 kcal\n");
});

test("a copy of the week before fills only empty places, and no day that is over", () => {
  const { entries } = readEntries("- 2026-12-28 Lunch: Old\n- 2026-12-30 Breakfast: Eggs, Lunch: Soup\n- 2027-01-02 Dinner: Pizza\n- 2027-01-06 Lunch: Rice\n", meals);
  assert.deepEqual(copyWeek(entries, meals, "2027-01-04", "2027-01-06"), [{ day: "2027-01-06", field: "Breakfast", from: "", to: "Eggs" }, { day: "2027-01-09", field: "Dinner", from: "", to: "Pizza" }]);
  assert.deepEqual(copyWeek(entries, meals, "2027-01-18", "2027-01-06"), []);
  const two = readEntries("- 2026-12-30 Lunch: Soup\n- 2026-12-30 Dinner: Fish\n", meals).entries;
  assert.deepEqual(copyWeek(two, meals, "2027-01-04", "2027-01-06").map(({ to }) => to), ["Soup", "Fish"], "two lines of one day");
});

test("earlier meals come with the most frequent of that place first", () => {
  const { entries } = readEntries("- 2027-01-01 Lunch: Soup, Dinner: Fish\n- 2027-01-02 Lunch: Salad, Dinner: Fish\n- 2027-01-03 Lunch: soup, Dinner: Fish\n- 2027-01-04 Breakfast: Soup\n", meals);
  assert.deepEqual(suggestions(entries, meals[1], "", meals), [{ text: "Soup", count: 2 }, { text: "Salad", count: 1 }, { text: "Fish", count: 0 }]);
  assert.deepEqual(suggestions(entries, meals[1], "S", meals).map(({ text }) => text), ["Soup", "Salad", "Fish"]);
  assert.deepEqual(suggestions(entries, meals[2], "sal", meals).map(({ text }) => text), ["Salad"]);
  assert.deepEqual(suggestions(entries, meals[1], "Salad", meals), [], "what is there already is no help");
  // A choice has its options, and no words of another field.
  const mixed = readFields(["Lunch: text", "Cook: Me | You"], "week"), plan = readEntries("- 2027-01-01 Lunch: Soup, Cook: You\n", mixed).entries;
  assert.deepEqual(suggestions(plan, mixed[1], "", mixed), [{ text: "You", count: 1 }, { text: "Me", count: 0 }]);
});

test("what the page shows in a place is what a change expects there, also with old lines", () => {
  const day = "2027-01-04", shown = (body) => cellText(readEntries(body, meals).entries, meals[1]), change = (body, to) => put(body, [{ day, field: "Lunch", from: shown(body), to }]);
  // The same line two times, and a later hour above an earlier one.
  assert.equal(change(`- ${day} Lunch: Soup\n- ${day} Lunch: Soup\n`, "Fish"), `- ${day} Lunch: Fish\n`);
  const twice = `- ${day} Lunch: Soup, Dinner: Pizza\n`.repeat(2);
  assert.equal(change(twice, "Fish"), `- ${day} Lunch: Fish, Dinner: Pizza\n`, "one line stays, so Dinner is not there two times");
  const hours = `- ${day} 19:00 Lunch: Soup\n- ${day} 12:00 Lunch: Rice\n`;
  assert.equal(shown(hours), "Rice, Soup");
  assert.equal(change(hours, "Fish"), `- ${day} 19:00 Lunch: Fish\n`);
  assert.equal(change(hours, ""), "");
});

test("a note of the day does not stop a meal, and the lines below a meal stay with their day", () => {
  const day = "2027-01-04", mixed = readFields(["Energy: kcal", "Dinner: text"], "week"), noted = `- ${day} Energy: 500 kcal, tasty\n- 2027-01-05 Dinner: Rice\n`;
  assert.equal(put(noted, [{ day, field: "Dinner", to: "Fish" }], mixed), noted.replace("tasty\n", `tasty\n- ${day} Dinner: Fish\n`));
  const below = `- 2027-01-03 Dinner: Rice\n- ${day} Dinner: Pizza\n  - from the shop\n`, set = [{ day, field: "Dinner", from: "Pizza", to: "" }], empty = put(below, set);
  assert.equal(empty, below.replace("Pizza", "").replace("Dinner: \n", "Dinner:\n"));
  assert.equal(put(empty, [{ day, field: "Dinner", from: "", to: "Pizza" }]), below);
  // An empty place of a number is empty too, and no line that Pencils cannot read.
  const count = `- ${day} Energy: 500 kcal\n  - with cake\n`, off = put(count, [{ day, field: "Energy", from: "500 kcal", to: "" }], mixed);
  assert.deepEqual([off, readEntries(off, mixed)], [`- ${day} Energy:\n  - with cake\n`, { entries: [], unread: [] }]);
  assert.equal(put(off, [{ day, field: "Energy", from: "", to: "500" }], mixed), count);
  assert.deepEqual(readEntries(off, readFields(["Energy: kcal", "Dinner: text"])).unread, [`- ${day} Energy:`], "another look says so, as before");
  // The same with one meal, where the line has no name.
  const one = readFields(["Dinner: text"], "week"), alone = `- ${day} Pizza\n  - from the shop\n`;
  assert.equal(put(put(alone, set, one), [{ day, field: "Dinner", from: "", to: "Pizza" }], one), alone);
});

test("a number is no meal, and a long meal does not stop a copy", () => {
  const mixed = readFields(["Dinner: text", "Energy: kcal"], "week"), long = "a".repeat(900), { entries } = readEntries(`- 2027-01-01 Dinner: ${long}, Energy: 500 kcal\n`, mixed);
  assert.deepEqual(suggestions(entries, mixed[0], "", mixed).map(({ text }) => text), [long]);
  assert.equal(put("", copyWeek(entries, mixed, "2027-01-04", "2027-01-04"), mixed), `- 2027-01-08 Dinner: ${long}, Energy: 500 kcal\n`);
});

// The owner, 2 January 2027: "Let's have a tracker for each year".
test("a year at the end of the title is the year of the tracker", () => {
  for (const [title, name, year] of [["Cat food 2027", "Cat food", "2027"], ["Weight", "Weight", ""], ["Weight  2026 ", "Weight", "2026"], ["2027", "2027", ""], ["Room 1234", "Room 1234", ""], ["Run 10", "Run 10", ""]])
    assert.deepEqual(yearly(title), { name, year }, title);
});

test("an entry goes to the tracker of its year, and only the tracker of now is on offer", () => {
  const make = (title, more) => ({ type: "tracker", log: ["Food: g"], project: "p-1", title, ...more });
  const all = make("Cat food"), old = make("Cat food 2026"), now = make("cat food 2027"), next = make("Cat food 2028"), other = make("Cat food 2027", { project: "p-2" }), gone = make("Cat food 2027", { archived: true }), card = { ...make("Cat food 2027"), log: undefined };
  const cards = [next, all, old, now, other, gone, card];
  const title = (from, day, list = cards) => trackerFor(from, list, day).title;
  assert.equal(title(old, "2027-01-01"), "cat food 2027");
  assert.equal(title(now, "2026-12-31"), "Cat food 2026");
  assert.equal(title(all, "2027-01-01"), "Cat food", "one without a year has all the years");
  assert.equal(title(now, "2030-01-01"), "Cat food 2028", "the last one before that day");
  assert.equal(title(next, "2027-06-01", [next]), "Cat food 2028", "there is no other");
  assert.deepEqual(cards.filter((one) => isOffered(one, cards, "2027-03-01")), [all, now, other]);
  assert.deepEqual([old, next].filter((one) => isOffered(one, [old, next], "2027-03-01")), [old], "the old one stays until the new year has one, and a later one waits");
  const ended = [old, make("Cat food 2027", { archived: true })];
  assert.equal(isOffered(old, ended, "2027-03-01"), false, "a person who archives the tracker of this year does not get the old one back");
  assert.equal(title(old, "2027-03-01", [old, gone, now]), "cat food 2027", "one that is in use comes before one in the archive");
  const twins = [make("Walk"), make("Walk")];
  assert.equal(twins.filter((one) => isOffered(one, twins, "2027-03-01")).length, 2, "two trackers of one name both stay");
});

test("the entries of one day are one line", () => {
  const text = (log, show, ...lines) => { const fields = readFields(log, show); return dayText(readEntries(lines.map((line) => `- 2027-01-01 ${line}`).join("\n"), fields).entries, fields, show); };
  assert.equal(text(["Weight: kg"], "line", "07:12 71.4 kg, late"), "71.4 kg");
  assert.equal(text(["Weight: kg"], "line", "07:12 71.4 kg", "21:00 72 kg"), "72 kg, 2×", "a line has its last value");
  assert.equal(text(["Food: g"], "total", "07:00 40 g", "12:00 20.5 g", "18:00 40 g"), "100.5 g, 3×", "a total has the sum");
  assert.equal(text(["Kind: Run | Swim", "Time: min"], "total", "07:00 Kind: Run, Time: 30 min"), "Run, 30 min");
  assert.equal(text(["Kind: Run | Swim", "Time: min"], "total", "07:00 Kind: Run, Time: 30 min", "18:00 Kind: Swim, Time: 20 min"), "50 min, 2×");
  assert.equal(text([], "days", "09:00 done, chapter 3"), "Done");
  assert.equal(text([], "days", "09:00 done", "10:00 done"), "Done, 2×");
  assert.equal(text(["Plant: text"], "days", "09:00 Fern", "10:00 Moss", "11:00 Fern"), "Fern, Moss");
  assert.equal(text(["Breakfast: text", "Lunch: text"], "week", "Lunch: [[d-1|Lentil soup]], bread", "Breakfast: Oats"), "Oats, Lentil soup, bread");
});

test("the days of a card are read again only after a change", () => {
  const card = { type: "tracker", log: ["Food: g"], show: "total", title: "Cat food 2027", body: "- 2027-01-01 07:00 40 g\n- 2027-01-02 07:00 60 g\n" }, first = daysOf(card);
  assert.deepEqual([...first.days.keys()], ["2027-01-01", "2027-01-02"]);
  assert.equal(daysOf(card), first);
  card.body += "- 2027-01-03 07:00 50 g\n";
  assert.equal(daysOf(card).days.size, 3);
  assert.equal(daysOf({ ...card, log: ["Food: g", "food: g"] }).days.size, 0, "a tracker with a wrong setting shows no entry");
});
