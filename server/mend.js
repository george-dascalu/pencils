// Corrects the properties of a note after Sync merged two versions of it as text. Obsidian Sync does not know what a
// property is, so two edits of one line can give a wrong value, and two new lists can give one property two times.
import YAML from "yaml";
import { hash, now } from "./values.js";

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NOTE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/;
const END = /\n[\d.:TZ-]*[\dZ](?=---(?:\r?\n|$))/; // a merge can put the rest of a time before the line that ends the properties
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/;

// The lines of each property.
function parts(text) {
  const all = [];
  for (const line of text.split(/\r?\n/)) {
    const name = /^([^\s#-][^:]*):(?: |$)/.exec(line)?.[1];
    if (name || !all.length || line.startsWith("#")) all.push({ name, lines: line }); else all.at(-1).lines += `\n${line}`;
  }
  const read = (part) => {
    if (!part.name) return part;
    try { const [[name, value]] = Object.entries(YAML.parse(part.lines)); return { ...part, name, value, good: true }; } catch { return part; } // the name can have quotes
  };
  const found = all.map(read);
  // A merge can put the last lines of a list below the property after it, which has one value. They go back to the list.
  // With a value without quotes, YAML takes them as more words of it.
  for (const [at, part] of found.entries()) if (part.name && !(part.good && typeof part.value !== "string") && Array.isArray(found[at - 1]?.value)) {
    const [first, ...items] = part.lines.split("\n"), list = found[at - 1];
    if (!items.length || /: *[|>][-+\d]*$/.test(first) || !items.every((line) => /^ *- /.test(line))) continue;
    const both = [{ name: list.name, lines: [list.lines, ...items].join("\n") }, { name: part.name, lines: first }].map(read);
    if (both.every(({ good }) => good)) found.splice(at - 1, 2, ...both);
  }
  return found;
}
// Two lists of the same property, for example the comments of two devices, become one list.
export function joined(lists) {
  const found = new Map();
  for (const one of lists.flat()) { const key = one?.id ?? JSON.stringify(one); if (!found.has(key)) found.set(key, one); }
  return [...found.values()];
}

// The properties and the text of a note that the store wrote, or null if Sync damaged them.
export function opened(text) {
  const [, top, body] = NOTE.exec(text.replace(/^\uFEFF/, "")) || [];
  try { return top === undefined ? null : { data: YAML.parse(top), body }; } catch { return null; }
}

// Gives the record as the store reads it and its correct data, or null if the note cannot be corrected. `before` is the
// data of the last correct version. `valid` throws for data that the store refuses.
export function mend(text, before, valid) {
  const whole = text.replace(/^\uFEFF/, ""), first = NOTE.exec(whole), end = END.exec(whole), match = end && !(first?.[1].length < end.index) ? NOTE.exec(whole.replace(END, "\n")) : first;
  if (!match) return null;
  const all = parts(match[1]), kept = [], repaired = {};
  for (const part of all) {
    if (!part.name) { kept.push(part.lines); continue; }
    const twins = all.filter(({ name }) => name === part.name);
    if (twins[0] !== part) continue;
    if (twins.length === 1 && part.good) kept.push(part.lines);
    else if (twins.every(({ good, value }) => good && Array.isArray(value))) repaired[part.name] = joined(twins.map(({ value }) => value));
    else if (part.good && twins.every(({ good, value }) => good && same(value, part.value))) kept.push(part.lines);
    else if (part.name in before) repaired[part.name] = before[part.name];
    else if (part.name === "updated") repaired.updated = now(); // the first save of a note adds these two
    else if (part.name === "version") repaired.version = Math.max(...twins.map(({ value }) => Number(value) || 1));
    else return null; // nobody knows what it was, so the person decides
  }
  const doc = YAML.parseDocument(kept.join("\n")), data = doc.errors.length ? null : doc.toJS({ maxAliasCount: 50 });
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = { data, doc, body: match[2], raw: text, revision: hash(text.replace(/^\uFEFF/, "")) }, right = { ...data, ...repaired };
  const good = (value) => { try { valid(value); return true; } catch { return false; } };
  if (!good(right)) {
    // Each change that is correct with the last correct version stays. Two can need each other, as the two times of a card.
    let fixed = { ...before }, left = Object.keys({ ...before, ...right }).filter((key) => !same(before[key], right[key]));
    const add = (...keys) => {
      const next = { ...fixed, ...Object.fromEntries(keys.map((key) => [key, right[key]]))};
      if (!good(next)) return false;
      fixed = next;
      left = left.filter((key) => !keys.includes(key));
      return true;
    };
    while (left.some((key) => add(key)) || left.some((key, at) => left.slice(at + 1).some((other) => add(key, other))));
    for (const key of left) right[key] = before[key];
    if (!good(right)) return null;
  }
  for (const key of ["created", "updated"]) if (before[key] && !TIME.test(right[key])) right[key] = key === "created" ? before.created : now();
  return { record, data: right };
}
