// The rules of a card's dates and times (F0.25-15), for the fields of the dates panel (task-time-fields.js) and
// for the calendar and the list of times that open in it (date-picker.js). A range without times has no time keys.
import { calendarTimeMove, minuteTime, timeMinutes } from "./calendar-time.js";
import { formatDay } from "./format-date.js";
import { DAY, shiftDate, stamp } from "./timeline-dates.js";

const QUARTER = 15;
const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "");
const timed = (range) => range.start_time !== undefined || range.due_time !== undefined;
const days = ({ start, due }) => (stamp(due) - stamp(start)) / DAY;
const unclear = (range) => timed(range) && !["start_time", "due_time"].every((field) => isTime(range[field]));

export const inRange = (value, start, due) => !!start && !!due && value >= start && value <= due;

// A time as a person types it: "1645", "945", "9:00" or "9". Null for a text that is no time.
export function readTime(text) {
  const [, hour, minute = "00"] = /^(\d{1,2})[:.]?(\d{2})?$/.exec(text.trim()) || [];
  const time = hour && `${hour.padStart(2, "0")}:${minute}`;
  return isTime(time) ? time : null;
}

// The minutes from the start to the end, or null for a range that is not complete.
const minutes = (range) => !range.start || !range.due || unclear(range) ? null
  : days(range) * 1440 + (timed(range) ? timeMinutes(range.due_time) - timeMinutes(range.start_time) : 0);

const words = (total) => [[Math.floor(total / 1440), "day"], [Math.floor(total % 1440 / 60), "hour"]]
  .map(([count, unit]) => count && `${count} ${unit}${count > 1 ? "s" : ""}`).concat(total % 60 && `${total % 60} min`).filter(Boolean).join(" ");
export function lengthText(range) {
  const length = minutes(range);
  if (length === null || length < 0) return "";
  return words(timed(range) ? length : length + 1440);
}

// The end for a new start: the range keeps the length that it had before the edit, if it had one.
export function moveEnd(before, now) {
  const length = minutes(before);
  if (length === null || length < 0) return { due: before.due < now.start ? now.start : before.due, ...(timed(before) && { due_time: before.due_time }) };
  if (!timed(before)) return { due: shiftDate(now.start, days(before)) };
  const { due, due_time } = calendarTimeMove(before, now.start, timeMinutes(now.start_time), 0, 1);
  return { due, due_time };
}

// The first fault of a range, with the field to correct. `locked`: a source keeps the end.
export function rangeFault(range, locked = false) {
  const { start, due, start_time: from, due_time: to } = range;
  if (unclear(range)) return { field: isTime(from) ? "due_time" : "start_time", text: "Write a time, such as 16:45." };
  if (!start || !due) return null;
  if (start > due) return locked ? { field: "start", text: `The start is after the end. Choose ${formatDay(due)} or earlier.` } : { field: "due", text: `The end is before the start. Choose ${formatDay(start)} or later.` };
  if (!timed(range) || minutes(range) > 0) return null;
  const first = timeMinutes(from) + QUARTER;
  return { field: "due_time", text: `The end must be after the start. Choose ${first < 1440 ? `${minuteTime(first)} or later` : "a later day for the end"}.` };
}

// The times to choose from. On one day the ends begin after the start, and each end has its length.
export function timeSteps(range, field) {
  const end = field === "due_time", own = isTime(range[field]) ? timeMinutes(range[field]) : -1;
  const first = end && range.start === range.due && isTime(range.start_time) ? timeMinutes(range.start_time) + QUARTER : 0;
  const steps = [];
  for (let at = first < 1440 ? first : 0; at < 1440; at += QUARTER) steps.push(at);
  if (own >= steps[0] && !steps.includes(own)) steps.push(own);
  return steps.sort((a, b) => a - b).map(minuteTime).map((time) => ({ time, length: end ? lengthText({ ...range, due_time: time }) : "" }));
}
