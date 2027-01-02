// A project's cards as an iCalendar file (RFC 5545), for calendar apps to subscribe to.
import { oneTime } from "./model.js";

const text = (value) => String(value ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "").replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
// As the app's Calendar reads a card (timedCard and calendarRange): timed only with both dates and both
// times, and one date alone is that day.
const timed = (task) => !!(task.start && task.due && task.start_time && task.due_time);
const dayAfter = (date) => new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
const day = (date) => date.replaceAll("-", "");
// Local wall-clock time without a zone, as cards keep it: a calendar shows the same hours anywhere.
const local = (date, time) => `${day(date)}T${time.replace(":", "")}00`;
const utc = (value) => {
  const date = new Date(value ?? 0);
  return `${(Number.isNaN(+date) ? new Date(0) : date).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
};

// A line holds 75 bytes; the space that starts a continuation is one of them.
function fold(line) {
  let out = "", size = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (size + bytes > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += character;
    size += bytes;
  }
  return out;
}

function event(task, done) {
  return [
    "BEGIN:VEVENT",
    `UID:${task.id}@pencils`,
    `DTSTAMP:${utc(task.updated)}`,
    `LAST-MODIFIED:${utc(task.updated)}`,
    ...(timed(task)
      ? [`DTSTART:${local(task.start, task.start_time)}`, ...(oneTime(task) ? [] : [`DTEND:${local(task.due, task.due_time)}`])]
      : [`DTSTART;VALUE=DATE:${day(task.start || task.due)}`, `DTEND;VALUE=DATE:${day(dayAfter(task.due || task.start))}`]),
    `SUMMARY:${done.includes(task.status) ? "✓ " : ""}${text(task.title)}`,
    "END:VEVENT",
  ];
}

export function calendarFeed({ title, tasks, done }) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pencils//Calendar feed//EN",
    `X-WR-CALNAME:${text(title)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M",
    ...tasks.filter((task) => !task.archived && (task.start || task.due)).flatMap((task) => event(task, done)),
    "END:VCALENDAR",
  ].map((line) => fold(line) + "\r\n").join("");
}
