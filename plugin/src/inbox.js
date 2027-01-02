// The inbox note, for a quick line from a phone, a widget or another app: each line becomes a card, of the project
// that the line names or of the one in the settings, or an entry of a tracker (the words of a line: server/card-line.js).
import path from "node:path";
import { cardsOn } from "../../public/card-fields.js";
import { TRACKER } from "../../public/tracker-model.js";
import { lineReader } from "../../server/card-line.js";
import { hash } from "../../server/values.js";

export const INBOX = "Inbox.md";
const LINE = /^(?:[-*+] |\d+[.)] )?(?:\[ \] )?(?:(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)[ ,:–-]*)?(\S.*)$/;
const EMPTY = /^(?:[-*+] |\d+[.)] )?(?:\[ \] )?\d{4}-\d\d-\d\d[T ]\d\d:\d\d[\d:.Z+-]*$/; // a time and no text
const LONGEST = 300; // of a title

// A heading, a completed line and an empty line stay. An indented line goes with the line above it, also after an empty line.
// `read` makes the fields of a card from the text and the time of a line.
export function inboxLines(text, read = (name) => ({ title: name })) {
  const items = [], rest = [];
  let above = null, empty = []; // the text of the card above, or the lines that stay; and the empty lines after it
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) { empty.push(line); continue; }
    if (above && /^\s/.test(line)) { above.push(...empty.splice(0), above === rest ? line : line.replace(/^(\t| {1,4})/, "")); continue; }
    rest.push(...empty.splice(0));
    const [, time, name] = /^#+ |^\s*(?:[-*+] )?\[[xX]\]/.test(line) || !/[\p{L}\p{N}]/u.test(line) || EMPTY.test(line.trim()) ? [] : LINE.exec(line.trim()) || [];
    above = name ? [] : rest;
    if (name) items.push({ line, time, name, more: above }); else rest.push(line);
  }
  rest.push(...empty);
  return {
    cards: items.map(({ line, time, name, more }) => {
      const { title, entry, ...fields } = read(name, time), long = title.length > LONGEST;
      return {
        ...fields,
        title: long ? `${title.slice(0, LONGEST - 1)}…` : title,
        body: [...(time ? [time] : []), ...(long ? [title] : []), ...more].join("\n"), // the time can be a date that the person needs
        // Sync can bring a line back. A line with a time is one of its kind, so it makes one card only.
        ...(time && { creation_request: `inbox-${hash(line.trim()).slice(0, 32)}` }),
        ...(entry && !more.length && { entry }), // an entry is one line, so a line with more text below it is a card
      };
    }),
    rest: rest.some((line) => line.trim()) ? rest.join("\n") : "",
  };
}

// The cards, the entries and the shorter note are one save. Gives the numbers of the two. `changed` is when the person wrote the note:
// "tomorrow" counts from the time of its line, or from then, because the home device can read the note days later.
export function takeInbox(store, project, changed = new Date()) {
  return store.mutate(async () => {
    const file = path.join(store.root, INBOX), note = await store.read(file);
    if (!inboxLines(note.body).cards.length) return { cards: 0, entries: 0 };
    const open = (await store.list()).projects.filter((one) => !one.personal && !one.archived && cardsOn(one.schema));
    const lists = await Promise.all(open.filter(({ schema }) => schema?.types?.includes(TRACKER)).map(({ id }) => store.children(id, "tasks", { shared: true }))), read = lineReader(open, project, lists.flatMap(({ items }) => items));
    const { cards, rest } = inboxLines(note.body, (name, time) => {
      const at = new Date(time || NaN);
      return read(name, Number.isNaN(at.getTime()) ? changed : at);
    });
    const first = new Map(); // the line that gave an entry
    let entries = 0;
    for (const { project: home, entry, ...card } of cards) {
      // A line with a time that Sync brings back is the same entry. Two lines that give one entry can be two meals, so the second one is a card.
      const line = card.creation_request, key = entry && `${entry.to.id} ${entry.add}`;
      if (entry && !first.has(key)) first.set(key, line);
      if (entry && await store.logLine(entry.to.project, entry, Boolean(line) && !entry.timed && first.get(key) === line)) entries++;
      else await store.createTask(home, card, { assign: true });
    }
    await store.write(file, note.data, rest, note);
    return { cards: cards.length - entries, entries };
  });
}
