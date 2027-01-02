// A merge of Obsidian Sync reads a note, loads two versions from the network, and then writes the joined text with no second
// look. A save of this device in that time is not in the file after it. So each device keeps its saves of the last seconds,
// and does such a save again. A board has its own way (`returned` in vault-boards.js), because Sync does not merge it.
import fs from "node:fs/promises";
import path from "node:path";
import { opened, same } from "./mend.js";

const KEEP = 10_000, TURNS = 3; // two devices that put back their own values must come to an end
const OWN = new Set(["id", "kind", "project", "updated", "version"]), TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const timeOf = (text) => /^updated: *["']?([^"'\r\n]*)/m.exec(text)?.[1].trim();

// Nobody made this text from the last save: Sync wrote over it. A text from a later save has the same `updated`, or a later one, but a
// merge by letters can also make a time that is no time. And the text before a save is the undo of a person.
function lost(text, saves) {
  const time = timeOf(text), last = saves.at(-1);
  return Boolean(last) && last.turn < TURNS && !(TIME.test(time) && time >= timeOf(last.to)) && !saves.some(({ from, to }) => text === from || text === to);
}
const recent = (store, address) => (store.recent.get(address) || []).filter(({ at }) => at > Date.now() - KEEP);

// The saves of one change, when it is complete: [address, the text before, the text after, how many times this is a repair]. This device
// can save a note again before it looks at the text of Sync. True: then the saves before that one must come back.
export function keepSaves(store, saves) {
  let found = false;
  for (const address of [...store.recent.keys()]) if (!recent(store, address).length) store.recent.delete(address);
  for (const [address, from, to, turn] of saves) {
    const all = recent(store, address), over = from !== all.at(-1)?.to && lost(from, all);
    if (over) store.undone.set(address, [...(store.undone.get(address) || []), ...all]);
    found ||= over;
    store.recent.set(address, [...(over ? [] : all), { at: Date.now(), from, to, turn }]);
  }
  return found;
}
// For each change from outside.
export async function overwritten(store, file) {
  const address = store.address(file);
  if (store.readOnly || !(store.recent.has(address) || store.undone.has(address))) return;
  await store.correct(async () => {
    const saves = recent(store, address), now = path.join(store.root, store.placeOf(address)), text = await fs.readFile(now, "utf8").catch(() => "");
    if (!text.trim()) return; // Sync writes it now, or it is gone
    if (lost(text, saves)) { store.undone.set(address, [...(store.undone.get(address) || []), ...saves]); store.recent.delete(address); }
    if (store.undone.has(address)) await again(store, address, now);
  });
}
// Also the notes that Sync damaged, after the home device corrected them.
export async function redo(store) {
  for (const address of [...store.undone.keys()]) await store.correct(() => again(store, address, path.join(store.root, store.placeOf(address)))).catch((error) => { if (!(error.status < 500)) throw error; });
}
async function again(store, address, file) {
  const saves = store.undone.get(address), now = await store.read(file).catch((error) => { if (error.status < 500 && error.status !== 404) return null; store.undone.delete(address); throw error; });
  if (!saves || !now) return; // damaged: it waits for the home device
  let { data, body } = now;
  for (const { from, to } of saves) {
    const [old, mine] = [opened(from), opened(to)];
    if (!old || !mine) continue; // the correction of a damaged note: the home device does it again
    data = fields(data, old.data, mine.data);
    body = lines(body, old.body, mine.body);
  }
  const valid = await store.checks(address), good = (data) => { try { valid(data); return true; } catch { return false; } };
  if (!good(data)) { // each property that fits stays
    const all = data;
    data = now.data;
    for (const key of Object.keys(all)) if (!same(all[key], now.data[key]) && good({ ...data, [key]: all[key] })) data = { ...data, [key]: all[key] };
  }
  if (!same(data, now.data) || body !== now.body) {
    // Not the time of today: another program on this computer also looks for its own saves, and a later time says that it has them.
    const time = TIME.test(now.data.updated) ? now.data.updated : timeOf(saves[0].from);
    store.repairing = saves.at(-1).turn + 1;
    try { await store.write(file, { ...data, ...(TIME.test(time) && { updated: new Date(Date.parse(time) + 1).toISOString() }) }, body, now); } finally { store.repairing = 0; }
  }
  store.undone.delete(address); // the repair is a save of its own
}

// Does the change from `old` to `mine` again. A property that has another value now is the work of another device and stays.
function fields(now, old, mine) {
  const data = { ...now };
  for (const key of Object.keys({ ...old, ...mine })) if (!OWN.has(key) && !same(old[key], mine[key])) {
    const lists = [now, old, mine].map((one) => one[key] ?? []);
    if (same(now[key], old[key])) { if (mine[key] === undefined) delete data[key]; else data[key] = mine[key]; }
    else if (key !== "log" && lists.every(Array.isArray)) data[key] = list(...lists);
  }
  return data;
}
const nameOf = (one) => one?.id ?? JSON.stringify(one);
function list(now, old, mine) {
  const [before, after] = [old, mine].map((all) => new Map(all.map((one) => [nameOf(one), one]))), has = new Set(now.map(nameOf));
  const kept = now.filter((one) => after.has(nameOf(one)) || !same(one, before.get(nameOf(one)))).map((one) => (after.has(nameOf(one)) && same(one, before.get(nameOf(one))) ? after.get(nameOf(one)) : one));
  return [...kept, ...mine.filter((one) => !has.has(nameOf(one)) && !before.has(nameOf(one)))];
}
// The same for the lines of the text. A line that another device changed too stays two times: no text goes away.
function lines(text, old, mine) {
  const [now, a, b] = [text, old, mine].map((one) => one.split(/\r?\n/)), count = (all, line) => all.filter((one) => one === line).length;
  let start = 0, end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const out = a.slice(start, a.length - end), add = b.slice(start, b.length - end), missing = add.filter((line) => line.trim() && count(now, line) < count(b, line));
  if (!missing.length && out.every((line) => !line.trim() || count(now, line) <= count(b, line))) return text;
  const at = out.some((line) => line.trim()) ? now.findIndex((_, at) => out.every((line, next) => now[at + next] === line)) : -1;
  if (at >= 0) now.splice(at, out.length, ...add);
  else {
    const above = a.slice(0, start).findLastIndex((line) => line.trim() && now.includes(line));
    let place = above < 0 ? 0 : now.lastIndexOf(a[above]) + 1;
    for (let blank = start - above - 1; blank > 0 && now[place] === ""; blank--) place++;
    now.splice(place, 0, ...(missing.length === add.filter((line) => line.trim()).length ? add : missing));
  }
  return now.join("\n");
}
