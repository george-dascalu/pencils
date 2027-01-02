// Reads the events of an iCalendar file (RFC 5545) for the days that a person looks at (F0.24-61). icalendar.js writes one.
// A wall time is the clock on the wall as a number, as if it were UTC; an instant is a real moment.
import { Problem } from "./problem.js";

const MINUTE = 60_000, DAY = 86_400_000, WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"], MOST = 5000;
const WORK = 2_000_000, TIME = 50; // the days that one answer can look at: a file must not keep the server busy. A time zone costs as much as 50
const spend = (work, cost) => { if ((work.left -= cost) < 0) throw new Problem(413, "This calendar has too many repeats and dates. It needs too much time."); };
const key = (wall) => new Date(wall).toISOString().slice(0, 10), clock = (wall) => new Date(wall).toISOString().slice(11, 16);
const weekday = (wall) => new Date(wall).getUTCDay(), midnight = (wall) => Math.floor(wall / DAY) * DAY;

const formats = new Map();
function offsetAt(zone, instant) {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
  const part = Object.fromEntries(formats.get(zone).formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(instant / 1000) * 1000;
}
// The instant of a wall time. A time that comes two times is the first one. A time that the clocks skip moves on with them
// (RFC 5545, 3.3.5): 02:30 is then 03:30.
function instantIn(place, wall) {
  const before = offsetAt(place, wall - DAY), after = offsetAt(place, wall - before);
  return wall - (after !== before && offsetAt(place, wall - after) === after ? after : before);
}
const known = (zone) => { try { offsetAt(zone, 0); return true; } catch { return false; } };

// A line is NAME;PARAMETER=value:text. A long line goes on in the next one after a space.
function line(text) {
  const [, name, rest] = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^";:])*)*:.*)$/s.exec(text) || [];
  if (!name) return null;
  const params = {};
  let at = 0;
  for (const match of rest.matchAll(/;([\w-]+)=("[^"]*"|[^";:]*(?:,(?:"[^"]*"|[^";:]*))*)/gy)) { params[match[1].toUpperCase()] = match[2].replaceAll('"', ""); at = match.index + match[0].length; }
  return { name: name.toUpperCase(), params, value: rest.slice(at + 1) };
}
const words = (value = "") => value.replace(/\\([nN\\;,])/g, (_, one) => (one.toLowerCase() === "n" ? "\n" : one));

function moment({ value, params }) {
  const [, y, m, d, h, min, s, utc] = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/.exec(value) || [];
  const wall = Date.UTC(y, m - 1, d, h || 0, min || 0, s || 0);
  if (!y || Number.isNaN(wall)) throw new Error("Not a date");
  return { wall, day: h === undefined, zone: utc ? "UTC" : params.TZID || null };
}
const moments = (lines = []) => lines.flatMap((one) => one.value.split(",").map((value) => moment({ ...one, value: value.split("/")[0] })));
function length(value) {
  const [, minus, w, d, h, m, s] = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value) || [];
  return (minus === "-" ? -1 : 1) * ((w || 0) * 7 * DAY + (d || 0) * DAY + (h || 0) * 60 * MINUTE + (m || 0) * MINUTE + (s || 0) * 1000);
}

// A repeat as calendars write it. Null: a rule that this file does not know.
function rule(text) {
  if (text.length > 1000) return null;
  const parts = Object.fromEntries(text.split(";").filter(Boolean).map((part) => part.toUpperCase().split("=")));
  const { FREQ: freq, INTERVAL = 1, COUNT, UNTIL, BYDAY, BYMONTH, BYMONTHDAY, BYSETPOS, WKST = "MO", ...others } = parts;
  const numbers = (list) => list?.split(",").map(Number), days = BYDAY?.split(",").map((one) => ({ nth: Number(one.slice(0, -2)) || 0, day: WEEKDAYS.indexOf(one.slice(-2)) }));
  const yearly = freq === "YEARLY" && days && !BYMONTH; // it counts the weekdays of the whole year
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq) || Object.keys(others).length || yearly || !/^0*[1-9]\d{0,3}$/.test(INTERVAL) || days?.some(({ day }) => day < 0)) return null;
  return { freq, interval: Number(INTERVAL), count: Number(COUNT) || Infinity, until: UNTIL && moment({ value: UNTIL, params: {} }), days, months: numbers(BYMONTH), dates: numbers(BYMONTHDAY), places: numbers(BYSETPOS), week: WEEKDAYS.indexOf(WKST) };
}
const sizeOf = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
function daysOfMonth(year, month, { days, dates }, usual) {
  const first = Date.UTC(year, month, 1), size = sizeOf(year, month), all = Array.from({ length: size }, (_, i) => first + i * DAY);
  const dated = dates && new Set(dates.map((date) => (date < 0 ? size + date + 1 : date)));
  if (!days && !dated) return usual <= size ? [all[usual - 1]] : [];
  const fits = (wall, i) => days.some(({ nth, day }) => weekday(wall) === day && (!nth || (nth > 0 ? Math.floor(i / 7) + 1 === nth : Math.floor((size - 1 - i) / 7) + 1 === -nth)));
  return all.filter((wall, i) => (!dated || dated.has(i + 1)) && (!days || fits(wall, i)));
}
// The wall times of a repeat from `from` to `to`, its first one included. work.left: the days that it can still look at.
function repeats(start, one, from, to, work) {
  const first = midnight(start), time = start - first, date = new Date(first), y = date.getUTCFullYear(), m = date.getUTCMonth(), monday = first - ((weekday(first) - one.week + 7) % 7) * DAY;
  const onDay = (wall) => (!one.days || one.days.some(({ day }) => day === weekday(wall))) && (!one.dates || one.dates.includes(new Date(wall).getUTCDate()) || one.dates.includes(new Date(wall).getUTCDate() - sizeOf(new Date(wall).getUTCFullYear(), new Date(wall).getUTCMonth()) - 1));
  const inMonth = (wall) => !one.months || one.months.includes(new Date(wall).getUTCMonth() + 1);
  const period = {
    DAILY: (n) => [first + n * DAY].filter((wall) => onDay(wall) && inMonth(wall)),
    WEEKLY: (n) => Array.from({ length: 7 }, (_, i) => monday + (n * 7 + i) * DAY).filter((wall) => (one.days ? onDay(wall) : weekday(wall) === weekday(first)) && inMonth(wall)),
    MONTHLY: (n) => daysOfMonth(y, m + n, one, date.getUTCDate()).filter(inMonth),
    YEARLY: (n) => [...(one.months || [m + 1])].sort((a, b) => a - b).flatMap((month) => daysOfMonth(y + n, month - 1, one, date.getUTCDate())),
  }[one.freq];
  const longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[one.freq] * DAY * one.interval, last = Math.min(to, one.until ? one.until.wall + (one.until.day ? DAY - 1 : 0) : Infinity);
  const found = [], cost = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 31 * (one.months?.length || 1) }[one.freq];
  let count = 1; // the first date is one of them, also if the rule does not have it
  if (start >= from && start <= last) found.push(start);
  // A count needs each date from the start; without one, the search starts near the asked days.
  for (let n = one.count === Infinity ? Math.max(0, Math.floor((from - first) / longest) - 1) : 0; count < one.count; n++) {
    spend(work, cost);
    let walls = period(n * one.interval);
    if (one.places) walls = walls.filter((_, i) => one.places.includes(i + 1) || one.places.includes(i - walls.length));
    for (const wall of walls) {
      if (wall + time <= start) continue;
      if (wall + time > last || count >= one.count) return found;
      count++;
      if (wall + time >= from) found.push(wall + time);
    }
    if (first + n * one.interval * (one.freq === "YEARLY" ? 365 : one.freq === "MONTHLY" ? 28 : longest / DAY / one.interval) * DAY - 7 * DAY > last) return found;
  }
  return found;
}

export function readCalendar(text) {
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) throw new Problem(400, "This link is not a calendar. Use the address that ends in .ics.");
  const open = [], events = [], zones = Object.create(null);
  let unread = 0;
  for (const raw of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const one = line(raw);
    if (!one) continue;
    if (one.name === "BEGIN") open.push({ kind: one.value.toUpperCase(), lines: {}, parts: [] });
    else if (one.name === "END") {
      const part = open.pop();
      open.at(-1)?.parts.push(part);
      try {
        if (part?.kind === "VEVENT") events.push(event(part.lines));
        if (part?.kind === "VTIMEZONE") zones[part.lines.TZID?.[0].value] = part.parts.map(({ lines }) => ({ wall: moment(lines.DTSTART[0]).wall, rule: lines.RRULE && rule(lines.RRULE[0].value), dates: moments(lines.RDATE), to: offset(lines.TZOFFSETTO[0].value), from: offset((lines.TZOFFSETFROM || lines.TZOFFSETTO)[0].value) }));
      } catch { unread++; }
    } else if (open.length) (open.at(-1).lines[one.name] ||= []).push(one);
  }
  return { events, zones, unread: unread + events.filter((one) => one.repeat === null).length };
}
const offset = (value) => { const [, sign, h, m] = /^([+-])(\d\d)(\d\d)/.exec(value); return (sign === "-" ? -1 : 1) * (h * 60 + Number(m)) * MINUTE; };
function event(lines) {
  const one = (name) => lines[name]?.[0], start = moment(one("DTSTART")), end = one("DTEND") && moment(one("DTEND"));
  const url = [one("URL")?.value, one("X-GOOGLE-CONFERENCE")?.value, one("X-MICROSOFT-SKYPETEAMSMEETINGURL")?.value].find((value) => /^https?:\/\//i.test(value || "")) || "";
  return {
    uid: one("UID")?.value || "", title: words(one("SUMMARY")?.value).trim().slice(0, 300) || "Busy", place: words(one("LOCATION")?.value).slice(0, 300), text: words(one("DESCRIPTION")?.value).slice(0, 2000), url,
    start, end, length: one("DURATION") && length(one("DURATION").value), repeat: one("RRULE") && rule(one("RRULE").value),
    not: moments(lines.EXDATE), also: moments(lines.RDATE), instead: one("RECURRENCE-ID") && moment(one("RECURRENCE-ID")), cancelled: one("STATUS")?.value.toUpperCase() === "CANCELLED",
  };
}

// The events of the days from..to, on the clock of `zone`, with the dates and times of a card.
export function eventsBetween({ events, zones }, from, to, zone) {
  const offsets = new Map(), work = { left: WORK };
  // The rules of a zone in the file: the last change before this wall time says its offset. A time that the clocks skip
  // comes before the change, so it moves on with them.
  const fromFile = (name, wall) => {
    const year = new Date(wall).getUTCFullYear(), at = `${name} ${year}`;
    if (!offsets.has(at)) offsets.set(at, zones[name].flatMap((part) => [part.wall, ...part.dates.map((one) => one.wall), ...(part.rule ? repeats(part.wall, part.rule, Date.UTC(year - 1, 0, 1), Date.UTC(year + 1, 0, 1), work) : [])].map((start) => ({ start: start + Math.max(0, part.to - part.from), to: part.to }))).sort((a, b) => a.start - b.start));
    spend(work, offsets.get(at).length / 10);
    return (offsets.get(at).findLast(({ start }) => start <= wall) || offsets.get(at)[0])?.to || 0;
  };
  const zoned = new Map(), real = (name) => { if (!zoned.has(name)) zoned.set(name, known(name)); return zoned.get(name); };
  const instant = ({ wall, zone: name }) => {
    if (name && !real(name) && zones[name]?.length) return wall - fromFile(name, wall);
    return instantIn(name && real(name) ? name : zone, wall);
  };
  const wallOf = (at, name) => at + (name && !real(name) && zones[name]?.length ? fromFile(name, at) : offsetAt(name && real(name) ? name : zone, at));
  const first = Date.parse(from), last = Date.parse(to) + DAY - 1, found = [], changed = new Map();
  const mark = (one) => { spend(work, TIME); return one.day ? one.wall : instant(one); };
  for (const { uid, instead } of events) if (instead) changed.get(uid)?.push(instead) ?? changed.set(uid, [instead]);
  for (const one of events) {
    if (one.cancelled) continue;
    const { start } = one, day = start.day, onWall = one.end ? one.end.wall - start.wall : one.length || (day ? DAY : 0);
    // Most events of a calendar are old. The clock of an event can be another one than that of the person, so three days
    // more on each side count as near, and the time zones are work for only those.
    const near = (wall, end = wall) => wall <= last + 3 * DAY && end + Math.max(onWall, 0) >= first - 3 * DAY;
    if (!near(start.wall, one.repeat ? one.repeat.until?.wall ?? Infinity : start.wall) && !one.also.some(({ wall }) => near(wall))) continue;
    // An event whose start moves on with the clocks keeps its length.
    const others = (!one.instead && changed.get(one.uid)) || [];
    spend(work, TIME + others.length / 10);
    const exact = one.end && !day ? instant(one.end) - instant(start) : onWall, size = exact > 0 ? exact : Math.max(onWall, 0);
    const not = new Set(one.instead ? [] : [...one.not, ...others].filter(({ wall }) => near(wall)).map(mark));
    const until = one.repeat?.until && { ...one.repeat.until, ...(one.repeat.until.zone && !day && { wall: wallOf(one.repeat.until.wall, start.zone) }) };
    const walls = one.repeat ? repeats(start.wall, { ...one.repeat, until }, first - size - 2 * DAY, last + 2 * DAY, work) : [start.wall];
    for (const at of [...walls.map((wall) => ({ ...start, wall })), ...(one.instead ? [] : one.also)]) {
      if (!near(at.wall)) continue;
      const moment = mark(at);
      if (not.has(moment)) continue;
      not.add(moment); // a date that the rule and the list both have shows one time
      const begin = day ? at.wall : moment + offsetAt(zone, moment), close = day ? at.wall + Math.max(size, DAY) - DAY : size ? Math.max(moment + size + offsetAt(zone, moment + size), begin + 15 * MINUTE) : begin;
      if (begin > last || close < first || (!day && size && close === first)) continue;
      // The end at midnight is the end of the day before.
      const ends = !day && size && close === midnight(close) ? { due: key(close - DAY), due_time: "24:00" } : { due: key(close), due_time: day ? null : clock(close) };
      found.push({ id: `${one.uid} ${moment}`, title: one.title, place: one.place, text: one.text, url: one.url, start: key(begin), start_time: day ? null : clock(begin), ...ends });
      if (found.length > MOST) throw new Problem(413, `This calendar has more than ${MOST} events in these days.`);
    }
  }
  return found.sort((a, b) => a.start.localeCompare(b.start) || (a.start_time || "").localeCompare(b.start_time || "") || a.title.localeCompare(b.title));
}
