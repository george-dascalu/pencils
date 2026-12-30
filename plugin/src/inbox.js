// The inbox note, for a quick line from a phone, a widget or another app: each line becomes a card of one project.
import path from "node:path";
import { hash } from "../../server/values.js";

export const INBOX = "Inbox.md";
const LINE = /^(?:[-*+] |\d+[.)] )?(?:\[ \] )?(?:(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)[ ,:–-]*)?(\S.*)$/;
const LONGEST = 300; // of a title

// A heading, a completed line and an empty line stay. An indented line is a part of the text of the card above it.
export function inboxLines(text) {
  const items = [], rest = [];
  let above = null; // the card of the line before
  for (const line of text.split(/\r?\n/)) {
    if (above && /^\s+\S/.test(line)) { above.more.push(line.replace(/^(\t| {1,4})/, "")); continue; }
    const [, time, name] = /^#+ |^\s*(?:[-*+] )?\[[xX]\]/.test(line) || !/[\p{L}\p{N}]/u.test(line) ? [] : LINE.exec(line.trim()) || [];
    above = name ? { line, time, name, more: [] } : null;
    if (above) items.push(above); else rest.push(line);
  }
  return {
    cards: items.map(({ line, time, name, more }) => ({
      title: name.length > LONGEST ? `${name.slice(0, LONGEST - 1)}…` : name,
      body: [...(name.length > LONGEST ? [name] : []), ...more].join("\n"),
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
