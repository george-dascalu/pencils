import test from "node:test";
import assert from "node:assert/strict";
import { calendarRange, calendarDateChange, calendarWeeks, agendaGroups, isoWeek } from "../public/calendar-model.js";

test("calendar moves preserve duration across DST and month/year boundaries", () => {
  assert.deepEqual(calendarDateChange({ start: "2026-10-24", due: "2026-10-27" }, "2026-10-25", "2026-11-02"), { start: "2026-11-01", due: "2026-11-04" });
  assert.deepEqual(calendarDateChange({ start: "2026-12-30", due: "2027-01-03" }, "2026-12-31", "2027-01-02"), { start: "2027-01-01", due: "2027-01-05" });
  assert.deepEqual(calendarDateChange({ due: "2026-10-16" }, "2026-10-16", "2026-10-19"), { due: "2026-10-19" });
  assert.deepEqual(calendarDateChange({ start: "2026-10-16" }, "2026-10-16", "2026-10-19"), { start: "2026-10-19" });
  assert.deepEqual(calendarDateChange({}, null, "2026-10-19"), { due: "2026-10-19" });
});
test("resize handles anchor the opposite date and never invert a range", () => {
  const task = { start: "2026-10-12", due: "2026-10-15" };
  assert.deepEqual(calendarDateChange(task, null, "2026-10-20", "start"), { start: "2026-10-15" });
  assert.deepEqual(calendarDateChange(task, null, "2026-10-01", "due"), { due: "2026-10-12" });
  assert.deepEqual(calendarDateChange({ due: "2026-10-15" }, null, "2026-10-17", "due"), { start: "2026-10-15", due: "2026-10-17" });
  assert.deepEqual(calendarDateChange({ start: "2026-10-15" }, null, "2026-10-12", "start"), { start: "2026-10-12", due: "2026-10-15" });
});
test("month segments pack without overlaps and expose only two resize ends", () => {
  const tasks = [{ id: "span", start: "2026-09-29", due: "2026-10-07" }, { id: "overlap", due: "2026-10-02" }, { id: "weekend", start: "2026-10-03", due: "2026-10-04" }, { id: "start", start: "2026-10-06" }];
  for (const weekends of [true, false]) {
    const weeks = calendarWeeks(tasks, "2026-10-01", weekends);
    assert.equal(weeks.length, 6);
    assert.equal(weeks[0].days.length, weekends ? 7 : 5);
    const segments = weeks.flatMap(w => w.segments);
    assert.equal(segments.filter(s => s.task.id === "span" && s.resizeStart).length, 1);
    assert.equal(segments.filter(s => s.task.id === "span" && s.resizeEnd).length, 1);
    assert.equal(segments.some(s => s.task.id === "weekend"), weekends);
    for (const week of weeks) for (const a of week.segments) for (const b of week.segments)
      if (a !== b && a.lane === b.lane) assert.ok(a.to < b.from || b.to < a.from);
  }
});
// UX review, 29 December 2026: Agenda listed a card that began on Monday and ends today under Monday.
test("agenda lists a card that began earlier and still runs today under today", () => {
  const tasks = [{ id: "runs", start: "2026-12-28", due: "2026-12-29" }, { id: "past", due: "2026-12-28" }, { id: "today", due: "2026-12-29" }, { id: "later", start: "2026-12-31", due: "2027-01-02" }, { id: "long", start: "2026-12-01", due: "2027-01-20" }];
  const days = (today) => agendaGroups(tasks, "2026-12-28", "2027-01-03", true, today).map(([day, tasks]) => [day, tasks.map(t => t.id)]);
  assert.deepEqual(days("2026-12-29"), [["2026-12-28", ["past"]], ["2026-12-29", ["runs", "today", "long"]], ["2026-12-31", ["later"]]]);
  // Without today (Planner), and when today is outside the days shown, a card stays on its first day shown.
  assert.deepEqual(days(), [["2026-12-28", ["runs", "past", "long"]], ["2026-12-29", ["today"]], ["2026-12-31", ["later"]]]);
  assert.deepEqual(days("2027-01-10"), days());
});
test("with weekends hidden, Agenda keeps a card that runs today when today is a weekend day", () => {
  // 2 January 2027 is a Saturday: the card stays on its first shown day, as it does without today.
  const tasks = [{ id: "runs", start: "2026-12-28", due: "2027-01-03" }];
  const days = (today) => agendaGroups(tasks, "2026-12-28", "2027-01-03", false, today).map(([day, list]) => [day, list.map(t => t.id)]);
  assert.deepEqual(days("2027-01-02"), [["2026-12-28", ["runs"]]]);
  assert.deepEqual(days("2026-12-30"), [["2026-12-30", ["runs"]]]);
});
test("agenda includes ongoing and start-only cards without duplicating them", () => {
  const tasks = [{ id: "ongoing", start: "2026-09-20", due: "2026-11-01" }, { id: "start", start: "2026-10-20" }, { id: "weekend", due: "2026-10-24" }, { id: "unscheduled" }];
  assert.deepEqual(agendaGroups(tasks, "2026-10-19", "2026-10-25", false).flatMap(([, tasks]) => tasks.map(t => t.id)), ["ongoing", "start"]);
  assert.equal(calendarRange(tasks[3]), null);
  assert.deepEqual(agendaGroups(tasks, "2026-10-24", "2026-10-25", false), []);
});

// Owner request, 30 October 2026: a Week layout shows the anchor's week alone.
test("the week layout holds the anchor's week, with the part of a longer card inside it", () => {
  const tasks = [{ id: "span", start: "2026-10-23", due: "2026-10-28" }, { id: "in", due: "2026-10-30" }, { id: "out", due: "2026-11-03" }];
  const weeks = calendarWeeks(tasks, "2026-10-28", true, { week: true });
  assert.equal(weeks.length, 1);
  assert.deepEqual(weeks[0].days, ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"]);
  assert.deepEqual(weeks[0].segments.map((s) => [s.task.id, s.from, s.to]), [["span", 0, 2], ["in", 4, 4]]);
});

// F0.23-54: Week can show 1 or 3 days from the chosen one, given as the days to lay out.
test("a week of given days lays out only those days, with the part of a longer card inside them", () => {
  const tasks = [{ id: "span", start: "2026-10-23", due: "2026-10-28" }, { id: "in", due: "2026-10-30" }, { id: "out", due: "2026-10-31" }];
  const weeks = calendarWeeks(tasks, "2026-10-28", true, { days: ["2026-10-28", "2026-10-29", "2026-10-30"] });
  assert.equal(weeks.length, 1);
  assert.deepEqual(weeks[0].days, ["2026-10-28", "2026-10-29", "2026-10-30"]);
  assert.deepEqual(weeks[0].segments.map((s) => [s.task.id, s.from, s.to]), [["span", 0, 0], ["in", 2, 2]]);
});

test('resizing an overnight timed card by date keeps a positive time range', () => {
  const task={start:'2026-11-02',due:'2026-11-04',start_time:'23:00',due_time:'01:00'};
  assert.deepEqual(calendarDateChange(task,null,'2026-11-04','start'),{start:'2026-11-03'});
  assert.deepEqual(calendarDateChange(task,null,'2026-11-02','due'),{due:'2026-11-03'});
  const one={...task,start:'2026-11-03',due:'2026-11-03',start_time:'15:45',due_time:'15:45'};
  for(const end of ['start','due']) assert.deepEqual(calendarDateChange(one,null,'2026-11-03',end),{[end]:'2026-11-03'},'a card with one time stays on its day');
});

test("a run of weeks starts at the week holding `from` and ISO week numbers follow Monday weeks", () => {
  const weeks = calendarWeeks([], "2026-11-04", true, { from: "2026-10-01", count: 10 });
  assert.equal(weeks.length, 10);
  assert.equal(weeks[0].days[0], "2026-09-28");
  assert.equal(isoWeek("2026-11-04"), 45);
  assert.equal(isoWeek("2026-12-31"), 53);
  assert.equal(isoWeek("2027-01-03"), 53);
  assert.equal(isoWeek("2027-01-04"), 1);
  assert.equal(isoWeek("2024-12-30"), 1);
});

test("the entries of a tracker have one row in the strip, below the cards in view", () => {
  const entry = (tracker, day) => ({ id: `${tracker} ${day}`, tracker, start: day, due: day }), card = (id, start, due) => ({ id, start, due });
  const [week] = calendarWeeks([card("a", "2027-01-04", "2027-01-05"), card("b", "2027-01-05", "2027-01-05"), entry("food", "2027-01-04"), entry("food", "2027-01-06"), entry("run", "2027-01-06"), entry("run", "2027-01-08"), card("late", "2027-01-07", "2027-01-07")], "2027-01-04", true, { week: true });
  const lane = Object.fromEntries(week.segments.map((one) => [one.task.id, one.lane]));
  assert.deepEqual(lane, { a: 0, b: 1, "food 2027-01-04": 2, "food 2027-01-06": 2, "run 2027-01-06": 3, "run 2027-01-08": 3, late: 0 });
  assert.equal(week.lanes, 4);
});
