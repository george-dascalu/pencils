// The inbox note, for a quick line from a phone, a widget or another app: each line becomes a card of one project.
import path from "node:path";
import { hash } from "../../server/values.js";

export const INBOX = "Inbox.md";
const LINE = /^(?:[-*+] |\d+[.)] )?(?:\[ \] )?(?:(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)[ ,:–-]*)?(\S.*)$/;
const EMPTY = /^(?:[-*+] |\d+[.)] )?(?:\[ \] )?\d{4}-\d\d-\d\d[T ]\d\d:\d\d[\d:.Z+-]*$/; // a time and no text
const LONGEST = 300; // of a title

// A heading, a completed line and an empty line stay. An indented line goes with the line above it, also after an empty line.
export function inboxLines(text) {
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
    cards: items.map(({ line, time, name, more }) => ({
      title: name.length > LONGEST ? `${name.slice(0, LONGEST - 1)}…` : name,
      body: [...(time ? [time] : []), ...(name.length > LONGEST ? [name] : []), ...more].join("\n"), // the time can be a date that the person needs
      // Sync can bring a line back. A line with a time is one of its kind, so it makes one card only.
      ...(time && { creation_request: `inbox-${hash(line.trim()).slice(0, 32)}` }),
    })),
    rest: rest.some((line) => line.trim()) ? rest.join("\n") : "",
  };
}

// The cards and the shorter note are one save. Gives the number of cards.
export function takeInbox(store, project) {
  return store.mutate(async () => {
    const file = path.join(store.root, INBOX), note = await store.read(file), { cards, rest } = inboxLines(note.body);
    if (!cards.length) return 0;
    for (const card of cards) await store.createTask(project, card, { assign: true });
    await store.write(file, note.data, rest, note);
    return cards.length;
  });
}
