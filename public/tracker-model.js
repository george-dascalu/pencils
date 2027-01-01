// @ts-check
// A tracker is a card of the type "tracker". Its text holds one line for each entry, and its `log` says what an entry holds:
//   log: ["Kind: Run | Swim", "Time: min", "Mood: 1-5", "Plant: text"]
//   - 2026-12-28 18:30 Kind: Run, Time: 35 min, a note
// With one field the line has no name (`- 2027-01-01 07:12 80.6 kg`), and without fields it says `done`.
// Pencils stores only these lines. Each total and trend comes from them, here, for the page and the server.
/** @typedef {{ name: string, kind: "number" | "choice" | "scale" | "text", unit?: string, options?: string[], min?: number, max?: number }} Field */
/** @typedef {{ at: string, values: Record<string, string | number>, note: string, unread: string[], raw: string }} Entry */
/** @typedef {{ type?: string, log?: string[], show?: string, goal?: number | null, per?: string, body?: string }} Tracker */

export const TRACKER = "tracker";
/** A project can have a card type of its own with this name: only a card that says what it logs is a tracker. @param {Tracker | null | undefined} card */
export const isTracker = (card) => card?.type === TRACKER && card.log != null;
export const TRACKER_KEYS = ["log", "show", "goal", "per"];
// A start for the form. Each part can change after that.
export const PRESETS = {
  Empty: { log: ["Value: number"], show: "line", per: "week" },
  Weight: { log: ["Weight: kg"], show: "line", per: "week" },
  Workout: { log: ["Kind: Run | Swim | Strength", "Time: min", "Distance: km"], show: "total", per: "week" },
  Medicine: { log: ["Dose: tablet"], show: "days", per: "week" },
  Habit: { log: [], show: "days", per: "week" },
  Mood: { log: ["Mood: 1-5"], show: "line", per: "week" },
};

/** @param {string} text @returns {Field} */
function readField(text) {
  const colon = text.indexOf(":"), name = (colon < 0 ? text : text.slice(0, colon)).trim(), rest = colon < 0 ? "" : text.slice(colon + 1).trim(), scale = /^(\d+) ?[-–] ?(\d+)$/.exec(rest);
  if (rest.includes("|")) return { name, kind: "choice", options: rest.split("|").map((one) => one.trim()) };
  if (scale) return { name, kind: "scale", min: Number(scale[1]), max: Number(scale[2]) };
  return rest === "text" ? { name, kind: "text" } : { name, kind: "number", unit: rest === "number" ? "" : rest };
}
/** @param {string[] | null | undefined} log */
export const readFields = (log) => (Array.isArray(log) ? log : []).map((text) => readField(String(text)));
/** @param {Field} field */
export const fieldText = ({ name, kind, unit, options = [], min, max }) => `${name}: ${kind === "choice" ? options.join(" | ") : kind === "scale" ? `${min}-${max}` : kind === "text" ? "text" : unit || "number"}`;
/** @param {Field} field */
export const isNumber = (field) => ["number", "scale"].includes(field.kind);

/** What is wrong with the settings of a tracker, or "". @param {Tracker} card */
export function trackerFault({ log, show, goal, per }) {
  if (log != null && (!Array.isArray(log) || log.length > 8 || log.some((text) => typeof text !== "string" || text.length > 3000))) return 'A tracker logs up to 8 fields. In a file, each one is a text in quotes, such as "Weight: kg".';
  const fields = readFields(log), names = fields.map(({ name }) => name.toLowerCase());
  if (new Set(names).size !== names.length) return "A tracker cannot have two fields with one name.";
  for (const { name, kind, unit = "", options = [], min = 0, max = 0 } of fields) {
    if (!/^[^\d\s,|\n][^,|\n]{0,39}$/.test(name) || name in {}) return "Give each field a name of up to 40 characters that starts with a letter and has no comma.";
    if (kind === "choice" && (options.length > 60 || options.some((one) => !/^[^,\n]{1,40}$/.test(one)) || new Set(options.map((one) => one.toLowerCase())).size !== options.length)) return `Give ${name} 2 to 60 different choices without a comma.`;
    if (kind === "scale" && (min >= max || max > 100)) return `Give ${name} a scale such as 1-5, up to 100.`;
    if (kind === "number" && !/^([^\d,\n][^,\n]{0,19})?$/.test(unit)) return `Give ${name} a unit of up to 20 characters without a comma.`;
  }
  if (show != null && !["line", "total", "days"].includes(show)) return "Show is line, total or days.";
  if (show === "line" && !fields.some(isNumber)) return "A line needs a number or a scale. Add one, or show the days.";
  if (goal != null && (typeof goal !== "number" || !Number.isFinite(goal) || Math.abs(goal) > 1e9 || (show !== "line" && goal <= 0))) return "The goal is a number above 0.";
  if (per != null && !["day", "week", "month"].includes(per)) return "A goal is for each day, week or month.";
  return "";
}

/** @param {string} day */
const realDay = (day) => !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
/** @param {Field} field @param {string} text @returns {string | number | undefined} */
export function readValue(field, text) {
  if (field.kind === "text") return text || undefined;
  if (field.kind === "choice") return field.options?.find((one) => one.toLowerCase() === text.toLowerCase());
  const found = /^([-−]?\d+(?:[.,]\d+)?) ?(.*)$/.exec(text);
  // 1,234 can be one thousand or one and a part, so it is not read.
  if (!found || /,\d{3}$/.test(found[1]) || (found[2] && found[2].toLowerCase() !== field.unit?.toLowerCase())) return undefined;
  const value = Number(found[1].replace("−", "-").replace(",", "."));
  return field.kind === "scale" && (value < Number(field.min) || value > Number(field.max)) ? undefined : value;
}
/** Words that hold a value of some field, but not in a form that says so: they are reported. Such words start with the name of a number, or end with its unit. @param {string} part @param {Field[]} fields @param {boolean} first */
const unclear = (part, fields, first) => (first && /^[-−+.]?\d/.test(part)) || fields.filter(isNumber).some(({ name, unit }) => (/\d/.test(part) && /^[: ]/.test(part.slice(name.length)) && part.toLowerCase().startsWith(name.toLowerCase())) || (unit && part.toLowerCase().endsWith(unit.toLowerCase()) && (first ? /\d$/ : /^[-−+]?[\d.,]*\d$/).test(part.slice(0, -unit.length).trim())));
/** One line of the text as an entry, or null if it is none. @param {string} raw @param {Field[]} fields @returns {Entry | null} */
export function readLine(raw, fields) {
  const line = raw.replace(/[\u00a0\u202f]/g, " ").replace(/\\([^\w\s]|_)/g, "$1").trimEnd(), found = /^ {0,3}[-*+] {1,4}(\d{4}-\d\d-\d\d)(?:[ T]([01]\d|2[0-3]):([0-5]\d))?(:)?(?: (.*))?$/.exec(line), rest = found?.[5] || "";
  // "2027-01-10: new shoes" is a plan and no entry of a habit.
  if (!found || !realDay(found[1]) || /^\d\d:/.test(rest) || (found[4] && !fields.length && !/^done\b/i.test(rest))) return null;
  /** @type {Entry} */
  const entry = { at: found[2] ? `${found[1]} ${found[2]}:${found[3]}` : found[1], values: {}, note: "", unread: [], raw: raw.trimEnd() };
  /** @type {string[]} */
  const note = [];
  rest.trim().split(", ").forEach((part, index) => {
    const field = fields.find(({ name }) => !Object.hasOwn(entry.values, name) && part.toLowerCase().startsWith(`${name.toLowerCase()}:`)), first = index === 0 && !field ? fields[0] : undefined;
    const value = field ? readValue(field, part.slice(field.name.length + 1).trim()) : first && readValue(first, part);
    if (value !== undefined) entry.values[/** @type {Field} */ (field || first).name] = value;
    else if (field || unclear(part, fields, !!first)) entry.unread.push(part);
    else if (part && !(index === 0 && !fields.length && part.toLowerCase() === "done")) note.push(part);
  });
  entry.note = note.join(", ");
  return entry;
}
/** @param {number} value */
export const shownNumber = (value) => String(Number(value.toFixed(2))).replace("-", "−");
/** A trend has one more digit than it can say, so it shows one decimal. @param {number} value */
export const shownTrend = (value) => shownNumber(Number(value.toFixed(1)));
/** @param {Pick<Entry, "at" | "values" | "note">} entry @param {Field[]} fields */
export function writeLine({ at, values, note }, fields) {
  const parts = fields.filter(({ name }) => Object.hasOwn(values, name)).map(({ name, unit }) => `${fields.length > 1 ? `${name}: ` : ""}${values[name]}${unit ? ` ${unit}` : ""}`);
  return `- ${[at, [...(fields.length ? parts : ["done"]), note].filter(Boolean).join(", ")].filter(Boolean).join(" ")}`;
}

/** Two lines with one meaning are one entry. The text editor can write other marks for the same words. @param {Entry} entry */
const meaning = ({ at, values, note, unread }) => JSON.stringify([at, values, unread, note.replace(/[*_]/g, "")]);
/** An entry has a value. Without fields each line with a date is one. @param {Entry} entry @param {Field[]} fields */
const counts = (entry, fields) => !fields.length || Object.keys(entry.values).length > 0;
/** The entries in the order of time. A line with a date or a value that is not clear is in `unread`. @param {string | undefined} body @param {Field[]} fields */
export function readEntries(body, fields) {
  const entries = new Map(), unread = [];
  for (const line of String(body || "").split("\n")) {
    const entry = readLine(line, fields);
    if (entry ? entry.unread.length : (fields.length ? /^ {0,3}[-*+] {1,4}\d{4}-\d\d-\d\d/ : /^ {0,3}[-*+] {1,4}\d{4}-\d\d-\d\d(?!:)/).test(line)) unread.push(line.trimEnd());
    else if (entry && counts(entry, fields) && !entries.has(meaning(entry))) entries.set(meaning(entry), entry);
  }
  return { entries: /** @type {Entry[]} */ ([...entries.values()]).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), unread };
}

/**
 * The text after one change: `add` is a new line, `remove` is a line that is there now, and both together change an entry.
 * @param {string} body @param {{ add?: unknown, remove?: unknown }} change @param {Field[]} fields
 */
export function changeLog(body, { add, remove }, fields) {
  const lines = body.split("\n"), find = (/** @type {unknown} */ line) => {
    const entry = readLine(String(line), fields);
    return entry ? lines.findIndex((one) => { const other = readLine(one, fields); return other && meaning(other) === meaning(entry); }) : -1;
  };
  if (add !== undefined) {
    const entry = typeof add === "string" && add.length <= 4000 && !/[\r\n]/.test(add) ? readLine(add, fields) : null;
    if (!entry || entry.unread.length || !counts(entry, fields) || writeLine(entry, fields) !== add) throw new Error("This is not an entry of this tracker. Give a date and a value.");
  } else if (remove === undefined) throw new Error("Give an entry to add or to remove.");
  if (remove !== undefined) {
    const index = find(remove);
    if (index < 0 && add !== undefined && find(add) >= 0) return body; // the same change a second time, after a lost answer
    if (index < 0) throw Object.assign(new Error("This entry is not in the card now."), { gone: true });
    lines.splice(index, 1, ...(add === undefined ? [] : [String(add)]));
    return lines.join("\n");
  }
  if (find(add) >= 0) return body;
  const text = body.trimEnd(), last = text.slice(text.lastIndexOf("\n") + 1);
  return `${text}${text ? (/^ {0,3}[-*+] /.test(last) ? "\n" : "\n\n") : ""}${add}\n`;
}

/** @param {string} at */
const dayNumber = (at) => Date.parse(at.slice(0, 10)) / 86_400_000;
/** The mean of a day has approximately 10% of the weight, and a gap takes weight from the old values. Each point has the level of its day. @param {{ at: string, value: number }[]} points */
export function trend(points) {
  /** @type {Map<number, number[]>} */
  const days = new Map();
  for (const { at, value } of points) { const day = dayNumber(at), values = days.get(day); if (values) values.push(value); else days.set(day, [value]); }
  let level = 0, last = -Infinity; // the first day has all the weight
  return [...days].flatMap(([day, values]) => {
    level += (1 - Math.exp((last - day) / 9.5)) * (values.reduce((sum, value) => sum + value, 0) / values.length - level);
    last = day;
    return values.map(() => level);
  });
}
/** The change of the trend from the last entry that is 7 days old or older, and the days between, or null without one. @param {{ at: string, value: number }[]} points */
export function lastChange(points) {
  const line = trend(points), end = points.length ? dayNumber(points[points.length - 1].at) : 0, before = points.findLastIndex(({ at }) => end - dayNumber(at) >= 7);
  return before < 0 ? null : { value: line[line.length - 1] - line[before], days: end - dayNumber(points[before].at) };
}
/** @param {string} day @param {number} days */
export const addDays = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
/** The first day of the day, week or month of this day. @param {string} day @param {string} per */
export const periodStart = (day, per) => (per === "month" ? `${day.slice(0, 7)}-01` : per === "week" ? addDays(day, -((new Date(day).getUTCDay() + 6) % 7)) : day);
/** The total of each period up to today: the sum of a number, or how many entries there are. @param {Entry[]} entries @param {Field | null | undefined} field @param {string} per @param {number} count @param {string} today */
export function periods(entries, field, per, count, today) {
  /** @type {{ start: string, value: number }[]} */
  const list = [];
  for (let start = periodStart(today, per); list.length < count; start = periodStart(addDays(start, -1), per)) list.unshift({ start, value: 0 });
  const found = new Map(list.map((one) => [one.start, one]));
  for (const { at, values } of entries) {
    const one = found.get(periodStart(at.slice(0, 10), per));
    if (one) one.value += field ? Number(values[field.name] ?? 0) : 1;
  }
  return list;
}
/** How many days of this period have an entry. @param {Entry[]} entries @param {string} per @param {string} today */
export const dayCount = (entries, per, today) => new Set(entries.map(({ at }) => at.slice(0, 10)).filter((day) => periodStart(day, per) === periodStart(today, per))).size;
