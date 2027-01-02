import test from "node:test";
import assert from "node:assert/strict";
import { eventsBetween, readCalendar } from "../server/calendar-read.js";

const calendar = (...lines) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines.flat(), "END:VCALENDAR"].join("\r\n");
const event = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const between = (text, from, to, zone = "Europe/London") => eventsBetween(readCalendar(text), from, to, zone);
const days = (events) => events.map((one) => one.start);
const times = (one) => `${one.start} ${one.start_time}–${one.due_time} ${one.due}`;

test("a day event ends on its last day, and a timed event has the clock of the person", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:Holiday\\, two days", "DTSTART;VALUE=DATE:20270104", "DTEND;VALUE=DATE:20270106"),
    event("UID:b", "SUMMARY:Call", "DTSTART:20270104T150000Z", "DTEND:20270104T153000Z", "LOCATION:Room 1\\; left", "DESCRIPTION:Line 1\\nLine 2", "URL:https://meet.example/x"),
    event("UID:c", "SUMMARY:A very long ti", " tle", "DTSTART;TZID=America/New_York:20270105T190000", "DURATION:PT1H30M"),
  );
  const [holiday, call, long] = between(text, "2027-01-01", "2027-01-31");
  assert.deepEqual([holiday.title, holiday.start, holiday.due, holiday.start_time], ["Holiday, two days", "2027-01-04", "2027-01-05", null]);
  assert.equal(times(call), "2027-01-04 15:00–15:30 2027-01-04");
  assert.deepEqual([call.place, call.text, call.url], ["Room 1; left", "Line 1\nLine 2", "https://meet.example/x"]);
  assert.deepEqual([long.title, times(long)], ["A very long title", "2027-01-06 00:00–01:30 2027-01-06"]);
  assert.equal(times(between(text, "2027-01-05", "2027-01-05", "Asia/Tokyo")[1]), "2027-01-05 00:00–00:30 2027-01-05");
});

test("only the events of the asked days come back", () => {
  const text = calendar(event("UID:a", "SUMMARY:Trip", "DTSTART;VALUE=DATE:20270101", "DTEND;VALUE=DATE:20270111"), event("UID:b", "SUMMARY:Later", "DTSTART;VALUE=DATE:20270201"));
  assert.deepEqual(between(text, "2027-01-10", "2027-01-12").map((one) => one.title), ["Trip"]);
  assert.deepEqual(between(text, "2027-01-11", "2027-01-12"), []);
});

test("a weekly event keeps its clock time when the clocks change", () => {
  const text = calendar(event("UID:a", "SUMMARY:Stand-up", "DTSTART;TZID=Europe/London:20270322T093000", "DTEND;TZID=Europe/London:20270322T094500", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270405T083000Z", "EXDATE;TZID=Europe/London:20270324T093000"));
  const all = between(text, "2027-03-01", "2027-04-30");
  assert.deepEqual(days(all), ["2027-03-22", "2027-03-29", "2027-03-31", "2027-04-05"]);
  assert.ok(all.every((one) => one.start_time === "09:30" && one.due_time === "09:45"));
  assert.deepEqual(between(text, "2027-03-22", "2027-03-29", "UTC").map((one) => one.start_time), ["09:30", "08:30"]);
});

test("the rules that calendars write", () => {
  const rule = (rrule, start = "20270104", from = "2027-01-01", to = "2027-12-31") => days(between(calendar(event("UID:a", "SUMMARY:x", `DTSTART;VALUE=DATE:${start}`, `RRULE:${rrule}`)), from, to));
  assert.deepEqual(rule("FREQ=DAILY;INTERVAL=3;COUNT=3"), ["2027-01-04", "2027-01-07", "2027-01-10"]);
  assert.deepEqual(rule("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=6"), ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11"]);
  assert.deepEqual(rule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=MO;COUNT=4"), ["2027-01-04", "2027-01-10", "2027-01-18", "2027-01-24"]);
  assert.deepEqual(rule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=SU;COUNT=4"), ["2027-01-04", "2027-01-17", "2027-01-18", "2027-01-31"]);
  assert.deepEqual(rule("FREQ=MONTHLY;COUNT=3", "20270131"), ["2027-01-31", "2027-03-31", "2027-05-31"]);
  assert.deepEqual(rule("FREQ=MONTHLY;BYDAY=1MO;COUNT=3"), ["2027-01-04", "2027-02-01", "2027-03-01"]);
  assert.deepEqual(rule("FREQ=MONTHLY;BYDAY=-1FR;COUNT=2", "20270129"), ["2027-01-29", "2027-02-26"]);
  assert.deepEqual(rule("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3", "20270129"), ["2027-01-29", "2027-02-26", "2027-03-31"]);
  assert.deepEqual(rule("FREQ=MONTHLY;BYMONTHDAY=15,-1;COUNT=3", "20270115"), ["2027-01-15", "2027-01-31", "2027-02-15"]);
  assert.deepEqual(rule("FREQ=YEARLY", "20240229", "2027-01-01", "2028-12-31"), ["2028-02-29"]);
  assert.deepEqual(rule("FREQ=YEARLY;BYMONTH=5;BYDAY=1MO", "20200504"), ["2027-05-03"]);
  assert.deepEqual(rule("FREQ=WEEKLY;BYDAY=MO", "20000103", "2027-01-01", "2027-01-15"), ["2027-01-04", "2027-01-11"]);
});

test("one changed, one cancelled and one added date of a repeated event", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:Review", "DTSTART:20270104T100000Z", "DTEND:20270104T110000Z", "RRULE:FREQ=WEEKLY;COUNT=4", "RDATE:20270106T100000Z"),
    event("UID:a", "SUMMARY:Review (moved)", "RECURRENCE-ID:20270111T100000Z", "DTSTART:20270112T140000Z", "DTEND:20270112T150000Z"),
    event("UID:a", "SUMMARY:Review", "STATUS:CANCELLED", "RECURRENCE-ID:20270118T100000Z", "DTSTART:20270118T100000Z"),
  );
  assert.deepEqual(between(text, "2027-01-01", "2027-01-31").map((one) => `${one.title} ${one.start}`), ["Review 2027-01-04", "Review 2027-01-06", "Review (moved) 2027-01-12", "Review 2027-01-25"]);
});

// Outlook names its zones as Windows does, and puts their rules in the file.
test("a zone that only the file explains", () => {
  const zone = ["BEGIN:VTIMEZONE", "TZID:GMT Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T020000", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0000", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10", "END:STANDARD",
    "BEGIN:DAYLIGHT", "DTSTART:16010101T010000", "TZOFFSETFROM:+0000", "TZOFFSETTO:+0100", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"];
  const at = (day) => event(`UID:${day}`, "SUMMARY:x", `DTSTART;TZID=GMT Standard Time:${day}T090000`, `DTEND;TZID="GMT Standard Time":${day}T100000`);
  assert.deepEqual(between(calendar(zone, at("20270115"), at("20270715")), "2027-01-01", "2027-12-31", "UTC").map((one) => one.start_time), ["09:00", "08:00"]);
});

test("an event without a length, a name or a zone still shows, and its alarm does not change it", () => {
  const [one] = between(calendar(event("UID:a", "DTSTART:20270104T100000", "BEGIN:VALARM", "DESCRIPTION:Reminder", "TRIGGER:-PT15M", "END:VALARM")), "2027-01-04", "2027-01-04", "Asia/Tokyo");
  assert.deepEqual([one.title, one.text, times(one)], ["Busy", "", "2027-01-04 10:00–10:00 2027-01-04"]);
});

test("an event without a length at midnight shows on its own day, and only there", () => {
  const text = calendar(event("UID:a", "SUMMARY:New year", "DTSTART:20270105T000000Z")), on = (day) => between(text, day, day, "UTC").map(times);
  assert.deepEqual([on("2027-01-04"), on("2027-01-05"), on("2027-01-06")], [[], ["2027-01-05 00:00–00:00 2027-01-05"], []]);
});

test("an event that ends at midnight does not go on to the next day", () => {
  const text = calendar(event("UID:a", "SUMMARY:Late", "DTSTART:20270105T220000Z", "DTEND:20270106T000000Z"));
  assert.equal(times(between(text, "2027-01-01", "2027-01-31", "UTC")[0]), "2027-01-05 22:00–24:00 2027-01-05");
  assert.deepEqual(between(text, "2027-01-06", "2027-01-31", "UTC"), []);
});

test("a time that the change of the clocks skips moves on by the hour that is not there", () => {
  const at = (zone, day, from, to) => times(between(calendar(event("UID:a", "SUMMARY:x", `DTSTART;TZID=${zone}:${day}T${from}`, `DTEND;TZID=${zone}:${day}T${to}`)), "2027-03-01", "2027-03-31", zone)[0]).slice(11, 22);
  assert.equal(at("America/New_York", "20270314", "023000", "033000"), "03:30–04:30", "it keeps its length");
  assert.equal(at("America/New_York", "20270314", "021500", "043000"), "03:15–04:30");
  assert.equal(at("Europe/London", "20270328", "013000", "033000"), "02:30–03:30");
  assert.equal(at("America/New_York", "20270315", "023000", "033000"), "02:30–03:30");
});

test("a repeat that would keep the server busy is refused, and a step that is no number is not known", () => {
  for (const interval of ["1E-300", "0.000001", "0", "-1", "1.5"]) {
    const read = readCalendar(calendar(event("UID:a", "SUMMARY:x", "DTSTART:20270105T100000Z", `RRULE:FREQ=DAILY;INTERVAL=${interval}`)));
    assert.deepEqual([read.unread, eventsBetween(read, "2027-01-01", "2027-01-31", "UTC").length], [1, 1], interval);
  }
  const many = Array.from({ length: 300 }, (_, i) => event(`UID:${i}`, "SUMMARY:x", "DTSTART:01000105T100000Z", "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=2")), started = Date.now();
  assert.throws(() => between(calendar(...many), "2027-01-01", "2027-01-31"), /repeats/);
  assert.ok(Date.now() - started < 5000, "one event of the 300 takes more than a second without a limit");
  // Ten years of a meeting on each weekday, 200 times: this is a usual company.
  const usual = Array.from({ length: 200 }, (_, i) => event(`UID:${i}`, "SUMMARY:x", "DTSTART:20170102T100000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;COUNT=3000"));
  assert.equal(between(calendar(...usual), "2027-01-04", "2027-01-04").length, 200);
});

test("the old events of a large calendar take no work", (t) => {
  const many = Array.from({ length: 3000 }, (_, i) => event(`UID:${i}`, "SUMMARY:x", `DTSTART;TZID=Europe/London:20${10 + (i % 10)}0105T100000`, `DTEND;TZID=Europe/London:20${10 + (i % 10)}0105T110000`));
  const read = readCalendar(calendar(...many, event("UID:now", "SUMMARY:Now", "DTSTART:20270105T100000Z", "DTEND:20270105T110000Z"))), format = t.mock.method(Intl.DateTimeFormat.prototype, "formatToParts");
  assert.deepEqual(eventsBetween(read, "2027-01-01", "2027-01-31", "UTC").map((one) => one.title), ["Now"]);
  assert.ok(format.mock.callCount() < 50, `${format.mock.callCount()} calculations of a time zone`);
});

test("a rule that is not known shows its first date and is counted", () => {
  const read = readCalendar(calendar(event("UID:a", "SUMMARY:x", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=YEARLY;BYWEEKNO=20")));
  assert.deepEqual([days(eventsBetween(read, "2027-01-01", "2030-01-01", "UTC")), read.unread], [["2027-01-04"], 1]);
});

test("a text that is not a calendar is refused, and a damaged event does not stop the others", () => {
  assert.throws(() => readCalendar("<html>Sign in</html>"), /not a calendar/);
  const read = readCalendar(calendar(event("UID:a", "SUMMARY:x", "DTSTART:soon"), event("UID:b", "SUMMARY:y", "DTSTART;VALUE=DATE:20270104")));
  assert.deepEqual([eventsBetween(read, "2027-01-01", "2027-01-31", "UTC").map((one) => one.title), read.unread], [["y"], 1]);
});

test("many changes of one event, or many single dates, do not keep the server busy", () => {
  const change = (i) => `BEGIN:VEVENT\r\nUID:a\r\nRECURRENCE-ID:${20270101 + (i % 28)}T${String(100000 + (i % 60)).slice(0, 6)}\r\nDTSTART:20270201T100000\r\nEND:VEVENT\r\n`, file = (inside) => readCalendar(`BEGIN:VCALENDAR\r\n${inside}END:VCALENDAR`);
  // The time of the processor, because the other tests run at the same time.
  const quick = (work) => { const at = process.cpuUsage(), answer = work(), { user } = process.cpuUsage(at); assert.ok(user < 3_000_000, `${user / 1000} ms`); return answer; };
  const refused = (calendar) => quick(() => assert.throws(() => eventsBetween(calendar, "2027-01-01", "2027-01-31", "Europe/London"), /too much time/));
  const changes = file(Array.from({ length: 80_000 }, (_, i) => change(i)).join(""));
  assert.equal(quick(() => eventsBetween(changes, "2026-01-01", "2026-01-31", "Europe/London")).length, 0);
  refused(file(`BEGIN:VEVENT\r\nUID:b\r\nDTSTART:20270110T100000\r\n${`RDATE:${Array(1000).fill("20270111T100000").join(",")}\r\n`.repeat(200)}END:VEVENT\r\n`));
  refused(file(Array.from({ length: 3000 }, (_, i) => `${change(i)}BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20270110T100000\r\nEND:VEVENT\r\n`).join("")));
});
