// The lines of a tracker: what Pencils writes, what it reads from a text that a person wrote, and the numbers from them.
import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, readFields, fieldText, readLine, writeLine, readEntries, changeLog, trackerFault, trend, periods, dayCount, lastChange, isTracker } from "../public/tracker-model.js";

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
