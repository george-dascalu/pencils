// One line of text as a card, for the inbox note of Obsidian (plugin/src/inbox.js) and the capture from a phone (capture.js):
//   Garden bug: Fix the gate tomorrow 14:00-15:30 #tools
// Before the first colon: the project, the type, or both. At the end: a date and a time. Anywhere: #tags.
// A word that can mean something else stays in the title, because a person sees the card later and not at once.
// With the name of a tracker before the colon, a line can be an entry of it: "Weight: 71.4 kg" (F0.25-32).
import { fieldOn } from "../public/card-fields.js";
import { canParent, childType } from "../public/hierarchy-model.js";
import { isTracker, quickLine, readFields, trackerFault, yearHome, yearly } from "../public/tracker-model.js";
import { schema, validDate } from "./model.js";

const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]{1,80})(?![\p{L}\p{N}_/-])/gu;
const isTag = (tag) => /[^\d/_-]/.test(tag); // as in Obsidian: #12 is the number of something
export const lineTags = (text) => [...text.matchAll(TAG)].map(([, tag]) => tag).filter(isTag);

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const CLOCK = "(?:[01]?\\d|2[0-3]):[0-5]\\d|(?:[01]?\\d(?::[0-5]\\d)?) ?[ap]m";
const last = (words) => new RegExp(`(?:^|[\\s,])(?:due:? )?(?:(?:on|by|at|from|for) )?(?:${words})$`, "i");
const days = (words) => last(`(${words}|${WEEK.join("|")})|(\\d{4}-\\d\\d-\\d\\d)|(\\d\\d?)(?:st|nd|rd|th)? (${MONTH})(?: (\\d{4}))?`);
const DATE = days("today|tomorrow"), ENTRY_DATE = days("today|tomorrow|yesterday");
const TIME = last(`(${CLOCK})(?: ?(?:-|–| to ) ?(${CLOCK}))?`);
// Words that say a day or a time inside a note or a text. An entry with them can be of a different day than its line.
const DAY = new RegExp(`\\b(?:ago|yesterday|today|tomorrow|tonight|every|days? (?:before|back)|(?:last|next|this) (?:night|week(?:end)?|month|year|morning|afternoon|evening|${WEEK.map((day) => day.slice(0, 3)).join("|")})|${WEEK.join("|")}|\\d{4}-\\d\\d-\\d\\d|\\d\\d?(?:st|nd|rd|th)? (?:${MONTH})|(?:${MONTH}) \\d\\d?|(?:at|by|from|since|until|before|after) (?:${CLOCK}))\\b`, "i");
// "every Monday", "the first Friday", "a week from Monday" and "the day after tomorrow" are not one certain day.
const UNSURE = /(?:^|\s)(?:next|last|this|every|each|any|other|first|second|third|fourth|\d(?:st|nd|rd|th)|weeks?|not|no|after|before|until|till|since|of|the|and|or|to|black|good|easter|[-–&+])$/i;

const two = (number) => String(number).padStart(2, "0");
const clock = (minutes) => `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;
const dayOf = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`; // where this runs, and not in UTC
const later = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

function readDate([, word, iso, day, month, year], now) {
  const today = dayOf(now), name = word?.toLowerCase();
  if (name) return name === "today" ? today : later(today, name === "tomorrow" ? 1 : name === "yesterday" ? -1 : (WEEK.indexOf(name) - now.getDay() + 7) % 7 || 7);
  const of = (year) => `${year}-${two(MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1)}-${two(day)}`;
  const date = iso || of(year || now.getFullYear()), next = iso || year || date >= today ? date : of(now.getFullYear() + 1);
  return validDate(next) && next.startsWith("2") ? next : null;
}
// The minutes of the day where the time starts and ends. A time without an end takes one hour, as in the Calendar.
// "3:16" can be the afternoon or a verse, so an hour before 7 needs two digits or "am".
function readTime([, from, to]) {
  const half = (text) => /[ap]m$/i.exec(text)?.[0].toLowerCase();
  if (to && !half(from) !== !half(to)) return null; // "2:00-3:00pm"
  const minutes = (text) => {
    const [hour, minute = 0] = text.match(/\d+/g).map(Number);
    if (!half(text)) return /^[1-6]:/.test(text) ? NaN : hour * 60 + minute;
    return hour < 1 || hour > 12 ? NaN : (hour % 12 + (half(text) === "pm" ? 12 : 0)) * 60 + minute;
  };
  const start = minutes(from), end = to ? minutes(to) : start + 60;
  return Number.isNaN(start + end) || start === end ? null : [start, end > start ? end : end + 1440];
}

// The date or the time at the end of a text, and the text before it. Without a value, it is not sure.
function ending(text, words, read) {
  const match = words.exec(text);
  if (!match) return null;
  const before = text.slice(0, match.index).trim(), left = before.replace(/[\s,;–-]+$/, "");
  return { left, value: UNSURE.test(before) || words.test(left) ? null : read(match) }; // "Monday, Tuesday" are two
}

// When an entry was, and the words before that: a day before today can have no time, and without a day and a time it is now.
// Null for a day or a time that is not sure or that is not over, because such a line is a plan.
function entryTime(text, now) {
  const today = dayOf(now), clockNow = clock(now.getHours() * 60 + now.getMinutes());
  let words = text, day = "", time = "";
  for (;;) {
    const date = !day && ending(words, ENTRY_DATE, (match) => readDate(match, now)), hour = !date && !time && ending(words, TIME, (match) => (match[2] ? null : readTime(match))), end = date || hour;
    if (!end) break;
    if (!end.value || !end.left) return null;
    if (date) day = end.value; else time = clock(end.value[0]);
    words = end.left;
  }
  const at = `${day || today} ${time || (!day || day === today ? clockNow : "")}`.trim();
  return at > `${today} ${clockNow}` ? null : { at, words, timed: Boolean(day || time) };
}

const plain = (text) => String(text ?? "").toLowerCase().replace(/[\s,/_-]+/g, " ").trim();
const MOST_TAGS = 29; // the store takes 30, and a capture adds "inbox"

// Gives the function that reads a line. `projects` are the ones that can take a card, and `project` is the ID of the
// one for a line that names none. `now` is when the person wrote the line. `cards` has the cards of the projects: a line
// that is for certain an entry of one of them has `entry` too (for logLine in services/tasks.js), beside the fields of the card
// that it becomes if that tracker does not take it.
export function lineReader(projects, project, cards = []) {
  const homes = projects.flatMap((one) => { try { return [{ ...one, schema: schema(one.schema) }]; } catch { return []; } }); // the note of a project can have an error
  const index = (names) => {
    const found = new Map();
    for (const home of homes) for (const name of new Set(names(home).filter(Boolean).map(plain))) found.set(name, found.has(name) ? null : home); // a name of two projects names none
    return found;
  };
  const keys = index(({ id, key }) => [id, key]), titles = index(({ title }) => [title]), named = (words) => keys.get(words) || titles.get(words);
  const typed = (home, words) => home && fieldOn(home.schema, "type") && home.schema.types.find((type) => plain(type) === words && canParent(home.schema, type));
  const open = (card) => !card.archived && card.show !== "week" && !trackerFault(card), trackers = cards.filter((card) => isTracker(card) && homes.some(({ id }) => id === card.project));
  const entryOf = (words, text, now) => {
    const time = text.length <= 1000 && entryTime(text, now);
    if (!time) return null;
    const places = new Map();
    for (const card of trackers.filter(open)) {
      const { id, key, title } = homes.find((one) => one.id === card.project), before = ["", id, key, title].filter((one) => one != null).map(plain);
      if (![card.title, yearly(card.title).name].some((name) => before.some((one) => `${one} ${plain(name)}`.trim() === words))) continue;
      const place = yearHome(card, trackers, time.at.slice(0, 10), dayOf(now));
      places.set(place.to.id, place);
    }
    const [place] = places.values(); // with two trackers, the line does not say which one
    if (places.size !== 1 || !open(place.to) || DAY.test(time.words)) return null;
    const fields = readFields(place.to.log), add = quickLine(time.words, time.at, fields);
    // After a note or a text, a day or a time can be a part of these words ("same as yesterday").
    const clear = fields.filter(({ kind }) => kind !== "text"), sure = !time.timed || ((clear.length || !fields.length) && quickLine(time.words.split(", ").at(-1), time.at, clear));
    return add && sure ? { ...place, add, timed: time.timed } : null;
  };
  return (text, now = new Date()) => {
    let home = homes.find(({ id }) => id === project), type, entry, line = text.trim();
    const [, before, rest] = /^([^:]{1,200}):\s+(.*\S)$/.exec(line) || [];
    if (rest) {
      const words = plain(before), parts = words.split(" ");
      let found = named(words);
      for (let i = parts.length - 1; i > 0 && !found; i--) {
        const one = named(parts.slice(0, i).join(" "));
        type = typed(one, parts.slice(i).join(" "));
        if (type) found = one;
      }
      if (!found) { type = typed(home, words); if (type) found = home; }
      if (found) { home = found; line = rest; } else entry = entryOf(words, rest, now);
    }
    const has = (field) => !home || fieldOn(home.schema, field), tags = has("tags") ? [...new Set(lineTags(line))].slice(0, MOST_TAGS) : [];
    const bare = tags.length ? line.replace(TAG, (all, tag) => (tags.includes(tag) ? "" : all)).trim() : line;
    let title = bare.replace(/\s+/g, " "), day = null, time = null;
    // Only the project knows if it has dates, and a time needs the two of them. A pasted page is no line of a person.
    const due = home && has("due") && line.length <= 1000, times = due && has("start");
    while (due) {
      const date = !day && ending(title, DATE, (match) => readDate(match, now)), hour = !date && times && !time && ending(title, TIME, readTime), end = date || hour;
      if (!end || (hour && !hour.value && hour.left)) break;
      if (!end.value || !end.left) { day = time = null; break; } // a day that is not sure, or a line without a title: all of it stays
      if (date) day = date.value; else time = hour.value;
      title = end.left;
    }
    if (!day && !time) title = bare || line;
    const start = day || dayOf(now);
    return {
      project: home?.id ?? project, title, tags, ...(home && { type: type || childType(home.schema, null) }), ...(day && { due: day }),
      ...(time && { start, start_time: clock(time[0]), due: later(start, Math.floor(time[1] / 1440)), due_time: clock(time[1]) }),
      ...(entry && { entry }),
    };
  };
}
