// One date vocabulary for the whole app: "14 Oct" for days (with the year when
// it differs from today), "14 Oct 2026, 19:18" for timestamps, and the short form
// below for a card's date in a row, tile or chip. Date inputs keep the browser locale.
const sameYear = (date) => date.getFullYear() === new Date().getFullYear();
const dayOptions = (date) => ({ day: "numeric", month: "short", ...(sameYear(date) ? {} : { year: "numeric" }) });

export function formatDay(value) {
  if (!value) return "";
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, dayOptions(date));
}

export function formatMonth(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export function formatDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Date unavailable";
  return `${date.toLocaleDateString(undefined, dayOptions(date))}, ${date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
}

// A card's date in a row, tile or chip: "10 Jan", or "Mar '28" for a date more than 2 months before
// this month or more than 9 months after it. Those 12 months hold each day and month one time, so a
// date with no year names one day. The longest text has 7 characters and fits the field box.
export function formatShortDay(value, today = new Date()) {
  if (!value) return "";
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  const months = (date.getFullYear() - today.getFullYear()) * 12 + date.getMonth() - today.getMonth();
  return months >= -2 && months <= 9
    ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : `${date.toLocaleDateString(undefined, { month: "short" })} '${String(date.getFullYear()).slice(-2)}`;
}
