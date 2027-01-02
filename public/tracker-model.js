// @ts-check
// A tracker is a card of the type "tracker". Its text holds one line for each entry, and its `log` says what an entry holds:
//   log: ["Kind: Run | Swim", "Time: min", "Mood: 1-5", "Plant: text"]
//   - 2026-12-28 18:30 Kind: Run, Time: 35 min, a note
// With one field the line has no name (`- 2027-01-01 07:12 80.6 kg`), and without fields it says `done`.
// Pencils stores only these lines. Each total and trend comes from them, here, for the page and the server.
/** @typedef {{ name: string, kind: "number" | "choice" | "scale" | "text", unit?: string, options?: string[], min?: number, max?: number, week?: boolean }} Field */
/** @typedef {{ at: string, values: Record<string, string | number>, note: string, unread: string[], raw: string }} Entry */
/** One place of a week: `from` is what a person saw there, and `to` is what comes there. Without words it is empty. @typedef {{ day: string, field: string, from?: string, to?: string }} Cell */
/** @typedef {{ id?: string, tags?: string[], type?: string, title?: string, project?: string, archived?: boolean, log?: string[], show?: string, goal?: number | null, per?: string, body?: string }} Tracker */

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
  "Meal plan": { log: ["Breakfast: text", "Lunch: text", "Dinner: text"], show: "week", per: "week" },
};

/** @param {string} text @returns {Field} */
function readField(text) {
  const colon = text.indexOf(":"), name = (colon < 0 ? text : text.slice(0, colon)).trim(), rest = colon < 0 ? "" : text.slice(colon + 1).trim(), scale = /^(\d+) ?[-–] ?(\d+)$/.exec(rest);
  if (rest.includes("|")) return { name, kind: "choice", options: rest.split("|").map((one) => one.trim()) };
  if (scale) return { name, kind: "scale", min: Number(scale[1]), max: Number(scale[2]) };
  return rest === "text" ? { name, kind: "text" } : { name, kind: "number", unit: rest === "number" ? "" : rest };
}
/** In a week the words after a comma belong to the text before them ("Lunch: Rice, beans"). In another look they are a note. @param {string[] | null | undefined} log @param {string} [show] */
export const readFields = (log, show) => (Array.isArray(log) ? log : []).map((text) => readField(String(text))).map((field) => (show === "week" ? { ...field, week: true } : field));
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
  if (show != null && !["line", "total", "days", "week"].includes(show)) return "Show is line, total, days or week.";
  if (show === "week" && !fields.length) return "A week needs a field, such as Dinner. Add one, or show the days.";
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
  let open = ""; // the text that takes the words after a comma
  rest.trim().split(", ").forEach((part, index) => {
    const field = fields.find(({ name }) => !Object.hasOwn(entry.values, name) && part.toLowerCase().startsWith(`${name.toLowerCase()}:`)), first = index === 0 && !field ? fields[0] : undefined;
    const value = field ? readValue(field, part.slice(field.name.length + 1).trim()) : first && readValue(first, part);
    if (value !== undefined) { const { name, kind, week } = /** @type {Field} */ (field || first); entry.values[name] = value; open = week && kind === "text" ? name : ""; }
    else if (!field && open) entry.values[open] += `, ${part}`;
    else if (field?.week && part.trim().length === field.name.length + 1) open = ""; // "Lunch:" with no words is an empty place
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

/**
 * The line of an entry from the quick words of a person ("Run, 35 min"), or "" if they do not say for certain what they are. A choice, or a number with
 * its unit, can leave out the name of its field if only one field takes it. Words alone are no entry: they can be a thing to do.
 * @param {string} text @param {string} at @param {Field[]} fields
 */
export function quickLine(text, at, fields) {
  const names = (/** @type {string} */ part, /** @type {Field} */ { name }) => part.toLowerCase().startsWith(`${name.toLowerCase()}:`);
  const parts = text.split(", ").map((part) => {
    const own = fields.some((field) => names(part, field)) ? [] : fields.filter((field) => (field.kind === "choice" || (field.unit && part.toLowerCase().endsWith(field.unit.toLowerCase()))) && readValue(field, part) !== undefined);
    return own.length === 1 ? `${own[0].name}: ${part}` : part;
  });
  const entry = readLine(`- ${at} ${parts.join(", ")}`, fields);
  // In the note, a number alone is a value of no certain field, and the name of a field is a second value for it.
  if (!entry || entry.unread.length || /(?:^|, )[-−+]?\d[\d.,]*(?:, |$)/.test(entry.note) || entry.note.split(", ").some((part) => fields.some((field) => names(part, field)))) return "";
  if (fields.length ? !fields.some((field) => Object.hasOwn(entry.values, field.name) && (field.kind !== "text" || parts.some((part) => names(part, field)))) : !/^done(?:,|$)/i.test(text)) return "";
  const line = writeLine(entry, fields), back = readLine(line, fields);
  return back && !back.unread.length && writeLine(back, fields) === line ? line : "";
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

/** What is in one place of a week. Two lines of one day are one day. @param {Entry[]} entries of one day @param {Field} field */
export const cellText = (entries, { name, unit }) => entries.filter(({ values }) => Object.hasOwn(values, name)).map(({ values }) => `${values[name]}${unit ? ` ${unit}` : ""}`).join(", ");
/** The line of an entry, or an error if these words would read back as something else. @param {Entry} entry @param {Field[]} fields */
function safeLine(entry, fields) {
  const line = writeLine(entry, fields), back = readLine(line, fields), same = (/** @type {Entry} */ one) => JSON.stringify([one.at, fields.map(({ name }) => one.values[name] ?? null), one.note]);
  if (!back || back.unread.length || same(back) !== same(entry)) throw new Error(entry.note ? `The line of this day has the note “${entry.note}”. Change that line in the text of the card.` : "Pencils cannot read these words back. Write them in a different way.");
  return line;
}
/** Puts words in places of a week, or takes them out. One line holds a day, and the days stay in their order. @param {string} body @param {unknown} cells @param {Field[]} fields */
function setCells(body, cells, fields) {
  if (!Array.isArray(cells) || !cells.length || cells.length > 100) throw new Error("Give 1 to 100 places to change.");
  for (const cell of /** @type {Cell[]} */ (cells)) {
    const { day, field: name, from = "", to = "" } = cell || {}, field = fields.find((one) => one.name === name);
    if (!field || !/^\d{4}-\d\d-\d\d$/.test(day) || !realDay(day) || typeof from !== "string" || typeof to !== "string" || to.length > 2000 || /[\r\n]/.test(to)) throw new Error("This is not a place of this tracker.");
    const value = to ? readValue(field, to) : undefined, lines = body.split("\n"), all = lines.flatMap((line, index) => { const entry = readLine(line, fields); return entry ? [{ index, entry }] : []; });
    if (to && value === undefined) throw new Error(`Pencils cannot read “${to}” as ${name}.`);
    const found = all.filter(({ entry }) => entry.at.slice(0, 10) === day && !entry.unread.length), now = cellText(byDay(readEntries(body, fields).entries).get(day) || [], field); // as the page shows it
    if (now === (value === undefined ? "" : cellText([{ at: day, values: { [name]: value }, note: "", unread: [], raw: "" }], field))) continue; // the same change a second time
    if (now !== from) throw Object.assign(new Error(`${name} of this day has other words now.`), { gone: true });
    const first = (/** @type {{ entry: Entry }} */ one) => found.find(({ entry }) => meaning(entry) === meaning(one.entry)) === one, twice = found.filter((one) => !first(one)), holders = found.filter(first).filter(({ entry }) => Object.hasOwn(entry.values, name)), target = holders[0] || found.find(({ entry }) => !entry.note); // words after a note would be a part of it
    if (target) {
      /** @type {(string | null)[]} */
      const next = [...lines];
      for (const { index } of twice) next[index] = null; // the page shows two equal lines as one
      for (const { index, entry } of holders.length ? holders : [target]) {
        const { [name]: _, ...values } = entry.values;
        if (index === target.index && value !== undefined) values[name] = value;
        const below = /^\s+\S/.test(lines[index + 1] ?? ""); // these lines stay with their day, below an empty place
        next[index] = Object.keys(values).length || entry.note ? safeLine({ ...entry, values }, fields) : below ? `- ${entry.at} ${name}:` : null;
      }
      body = next.filter((line) => line !== null).join("\n");
      continue;
    }
    const line = safeLine({ at: day, values: { [name]: /** @type {string | number} */ (value) }, note: "", unread: [], raw: "" }, fields), later = all.find(({ entry }) => entry.at.slice(0, 10) > day);
    if (!all.length) { body = append(body, line); continue; }
    let place = later ? later.index : all[all.length - 1].index + 1;
    while (!later && /^\s+\S/.test(lines[place] ?? "")) place++; // the lines below an entry stay with it
    lines.splice(place, 0, line);
    body = `${lines.join("\n").trimEnd()}\n`;
  }
  return body;
}
/** @param {string} body @param {string} line */
function append(body, line) {
  const text = body.trimEnd(), last = text.slice(text.lastIndexOf("\n") + 1);
  return `${text}${text ? (/^ {0,3}[-*+] /.test(last) ? "\n" : "\n\n") : ""}${line}\n`;
}

/**
 * The text after one change: `add` is a new line, `remove` is a line that is there now, and both together change an entry.
 * `set` changes places of a week, all of them or none.
 * @param {string} body @param {{ add?: unknown, remove?: unknown, set?: unknown }} change @param {Field[]} fields
 */
export function changeLog(body, { add, remove, set }, fields) {
  if (set !== undefined) return setCells(body, set, fields);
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
  return append(body, String(add));
}

/** The entries of each day. @param {Entry[]} entries @returns {Map<string, Entry[]>} */
export function byDay(entries) {
  const days = new Map();
  for (const entry of entries) { const day = entry.at.slice(0, 10), list = days.get(day); if (list) list.push(entry); else days.set(day, [entry]); }
  return days;
}
/** The changes that fill the empty places of a week from the week before. A day that is over stays as it was. @param {Entry[]} entries @param {Field[]} fields @param {string} week its Monday @param {string} today @returns {Cell[]} */
export function copyWeek(entries, fields, week, today) {
  const days = byDay(entries), text = (/** @type {string} */ day, /** @type {Field} */ field) => cellText(days.get(day) || [], field);
  return Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((day) => day >= today)
    .flatMap((day) => fields.map((field) => ({ day, field: field.name, from: text(day, field), to: text(addDays(day, -7), field) })).filter(({ from, to }) => !from && to));
}
/** What was in the places before, for a person who types. First the most frequent of this place, with its count, and then those of other places. @param {Entry[]} entries @param {Field} field @param {string} typed @param {Field[]} fields */
export function suggestions(entries, field, typed, fields) {
  /** @type {Map<string, { text: string, count: number, all: number }>} */
  const found = new Map((field.options || []).map((text) => [text.toLowerCase(), { text, count: 0, all: 0 }]));
  for (const entry of entries) for (const one of fields) {
    if (!Object.hasOwn(entry.values, one.name) || (one !== field && (field.kind !== "text" || one.kind !== "text"))) continue;
    const text = cellText([entry], one), key = text.toLowerCase(), now = found.get(key) || { text, count: 0, all: 0 };
    found.set(key, { ...now, all: now.all + 1, count: now.count + (one.name === field.name ? 1 : 0) });
  }
  const words = typed.trim().toLowerCase();
  return [...found].filter(([key]) => key.includes(words) && key !== words).map(([, one]) => one).sort((a, b) => b.count - a.count || b.all - a.all || a.text.localeCompare(b.text)).map(({ text, count }) => ({ text, count }));
}

/** The values of an entry. An entry without a field only says that a person did it. @param {Pick<Entry, "values">} entry @param {Field[]} fields */
export const entryText = ({ values }, fields) => fields.filter(({ name }) => Object.hasOwn(values, name)).map(({ name, unit }) => `${typeof values[name] === "number" ? shownNumber(values[name]) : values[name]}${unit ? ` ${unit}` : ""}`).join(", ") || (fields.length ? "" : "Done");
/** A link has only its name. @param {string} text */
export const plainLinks = (text) => text.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1");
/** The entries of one day in one line: the total or the last value of the first number, or the words. @param {Entry[]} entries of one day @param {Field[]} fields @param {string} [show] */
export function dayText(entries, fields, show) {
  if (show === "week") return plainLinks(fields.map((field) => cellText(entries, field)).filter(Boolean).join(", "));
  if (entries.length === 1) return plainLinks(entryText(entries[0], fields));
  const field = fields.filter(isNumber).find(({ name }) => entries.some(({ values }) => Object.hasOwn(values, name)));
  if (!field) return fields.length ? plainLinks([...new Set(entries.map((entry) => entryText(entry, fields)))].join(", ")) : `Done, ${entries.length}×`;
  const values = entries.filter(({ values }) => Object.hasOwn(values, field.name)).map(({ values }) => Number(values[field.name])), value = show === "total" && field.kind === "number" ? values.reduce((sum, one) => sum + one, 0) : values[values.length - 1];
  return `${shownNumber(value)}${field.unit ? ` ${field.unit}` : ""}, ${entries.length}×`;
}
/** @type {WeakMap<Tracker, { body?: string, log?: string[], show?: string, fields: Field[], entries: Entry[], days: Map<string, Entry[]> }>} */
const known = new WeakMap();
/** The entries of a card and their days. A view asks for them at each draw, so the text is read only after a change. @param {Tracker} card */
export function daysOf(card) {
  const old = known.get(card), { body, log, show } = card;
  if (old && old.body === body && old.log === log && old.show === show) return old;
  const fields = trackerFault(card) ? [] : readFields(log, show), entries = trackerFault(card) ? [] : readEntries(body, fields).entries, now = { body, log, show, fields, entries, days: byDay(entries) };
  known.set(card, now);
  return now;
}

/** A tracker can have one year: the year at the end of its title. "Cat food 2027" has the name "Cat food". @param {string} [title] */
export function yearly(title = "") {
  const found = /^(.*\S)\s+((?:19|20)\d\d)$/.exec(title.trim());
  return { name: found ? found[1] : title.trim(), year: found ? found[2] : "" };
}
/** The tracker for the entries of this day: of those with the same name in the same project, the last one that is not of a later year. One without a year has all the years, and one in the archive still has its year. @template {Tracker} T @param {T} card @param {T[]} cards @param {string} day @returns {T} */
export function trackerFor(card, cards, day) {
  const year = (/** @type {T} */ one) => yearly(one.title).year, name = (/** @type {T} */ one) => yearly(one.title).name.toLowerCase();
  if (!year(card)) return card;
  const same = cards.filter((one) => isTracker(one) && year(one) && one.project === card.project && name(one) === name(card) && year(one) <= day.slice(0, 4)), last = same.map(year).sort().at(-1), found = same.filter((one) => year(one) === last);
  return found.includes(card) ? card : found.find((one) => !one.archived) || found[0] || card;
}
/**
 * Where an entry of this day goes: `to`, or a new tracker for the year of the day. `starts` is then the card to make, with the fields of `to`.
 * Its request has one name, so a second try or another device gets the same tracker. No year after this one starts, because such a day is a typing error.
 * @template {Tracker} T @param {T} card @param {T[]} cards @param {string} day @param {string} today
 */
export function yearHome(card, cards, day, today) {
  const { name, year } = yearly(card.title), wanted = day.slice(0, 4);
  if (!year || wanted === year) return { to: card, starts: null };
  const to = trackerFor(card, cards, day), found = yearly(to.title).year === wanted;
  if (found || wanted < year || wanted > today.slice(0, 4)) return { to: found ? to : card, starts: null };
  return { to, starts: { title: `${name} ${wanted}`, type: TRACKER, log: to.log, show: to.show, goal: to.goal, per: to.per, tags: to.tags, creation_request: `after-${to.id}-${wanted}` } };
}
/** True for a tracker that takes the entries of this day. @template {Tracker} T @param {T} card @param {T[]} cards @param {string} day */
export const isOffered = (card, cards, day) => isTracker(card) && !card.archived && yearly(card.title).year <= day.slice(0, 4) && trackerFor(card, cards, day) === card;
/** The trackers of a view that take an entry on this day. A plan is written in its own place, and a data source can be closed for changes. @template {Tracker} T @param {{ tasks: T[], data_sources?: { id: string, write?: boolean }[] | null }} state @param {string} day */
export const logTrackers = ({ tasks, data_sources }, day) => tasks.filter((card) => isOffered(card, tasks, day) && card.show !== "week" && !trackerFault(card) && !data_sources?.some(({ id, write }) => id === card.project && !write));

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
