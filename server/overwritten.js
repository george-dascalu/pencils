// A merge of Obsidian Sync reads a note, loads two versions from the network, and then writes the joined text with no second
// look. A save of this device in that time is not in the file after it. So each device keeps its saves of the last seconds,
// and does such a save again. A board has its own way (`returned` in vault-boards.js), because Sync does not merge it.
import fs from "node:fs/promises";
import path from "node:path";
import { opened, same } from "./mend.js";

const KEEP = 10_000, WAIT = 60_000; // how long a save can be lost, and how long it waits for a note that is damaged or there two times
const TURNS = 3; // two devices that put back their own values must come to an end
const OWN = new Set(["id", "kind", "project", "updated", "version"]), TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const timeOf = (text) => /^updated: *["']?([^"'\r\n]*)/m.exec(text)?.[1].trim();
const momentOf = (text) => (TIME.test(timeOf(text)) ? Date.parse(timeOf(text)) : null);
const linesOf = (text) => text.split(/\r?\n/);
const young = (all, time) => (all || []).filter(({ at }) => at > Date.now() - time);

// The saves of this device that are not in this text, as one change { old, mine, time }, or null. `old` is the text that Sync read.
// Sync does not say which one that was, and in almost each merge it makes a time that is no time. So the text itself says it.
function lost(text, saves) {
  const last = saves.at(-1);
  if (!last || last.turn >= TURNS) return null;
  const time = timeOf(text), moment = momentOf(text), all = []; // the texts in their order. One that is not `own` came from another program or device
  for (const { from, to, at } of saves) {
    if (from !== all.at(-1)?.text) all.push({ text: from, at: all.length ? momentOf(from) ?? at : 0 });
    if (to !== from) all.push({ text: to, at, own: true });
  }
  // A person who works in the editor does not change the time. So a text with the time of one of these was made by a person, for
  // example with an undo. A text that is later than the last save was made from it.
  if (all.some((one) => one.text === text || timeOf(one.text) === time) || moment > last.at) return null;
  let first = moment === null ? 0 : all.findLastIndex(({ at }) => at < moment); // the other device had this one
  // A line that came with a save is the proof that Sync had that one.
  for (const one of all) one.lines = plain(one.text);
  const now = plain(text), has = new Set(now.filter((line) => line.trim())), known = new Set();
  for (const [at, one] of all.entries()) for (const line of one.lines) if (!known.has(line)) {
    known.add(line);
    if (one.own && at > first && has.has(line)) first = at;
  }
  // Else it is the nearest one: the fewest other lines, then the fewest letters that are gone, then the fewest new letters, then the later
  // one. The other program on this computer can be first with its own saves, so each text counts also with the later changes of others.
  const count = ([gone, more]) => gone.length + more.length, near = [];
  for (let at = first; at < all.length; at++) {
    let more = all[at].lines;
    for (let later = at + 1; later < all.length; later++) if (!all[later].own) more = joinLines(all[later - 1].lines, all[later].lines, more);
    for (const lines of more !== all[at].lines && opened(more.join("\n")) ? [all[at].lines, more] : [all[at].lines]) near.push({ lines, time: timeOf(all[at].text), other: apart(lines, now) });
  }
  const least = Math.min(...near.map(({ other }) => count(other)));
  let best = null;
  for (const one of near.filter(({ other }) => count(other) === least)) {
    const [gone, more] = apart(...one.other.map((lines) => [...lines.join("\n")])).map((letters) => letters.length);
    if (!best || gone < best.gone || (gone === best.gone && more <= best.more)) best = { ...one, gone, more };
  }
  const [old, mine] = [best.lines, all.at(-1).lines].map((lines) => lines.join("\n"));
  return old === mine ? null : { at: Date.now(), old, mine, time: best.time, turn: last.turn };
}
// The lines of a note without the two properties that each save changes.
function plain(text) {
  const end = text.indexOf("\n---", 3), top = end < 0 ? text : text.slice(0, end + 1);
  return linesOf(top.replace(/^(updated|version): .*\r?\n/gm, "") + text.slice(top.length));
}
// The parts of each of two lists that are not in the other one, in the same order.
function apart(a, b) {
  const places = pairs(a, b), used = new Set(places);
  return [a.filter((_, at) => places[at] < 0), b.filter((_, at) => !used.has(at))];
}
const mark = (store, address, one) => void (one && store.undone.set(address, [...young(store.undone.get(address), WAIT), one]));

// The saves of one change, when it is complete: [address, the text before, the text after, how many times this is a repair]. This device
// can save a note again before it looks at the text of Sync.
export function keepSaves(store, saves) {
  for (const [address, all] of store.recent) if (!young(all, KEEP).length) store.recent.delete(address);
  for (const [address, from, to, turn] of saves) {
    const all = young(store.recent.get(address), KEEP), one = all.length && from !== all.at(-1).to ? lost(from, all) : null;
    mark(store, address, one);
    store.recent.set(address, [...(one ? [] : all), { at: Date.now(), from, to, turn }]);
  }
}
// The note is there two times, or Sync brought its old file back: join() in strays.js says first which one is right.
function unclear(store, address) {
  const [, id, kind, name] = address.split("/");
  return store.twins.has(address.split("/", 2).join("/")) || Boolean(name && store.files.get(`${id}/${kind}`)?.twins.has(path.posix.basename(name, ".md")));
}
// For each change from outside.
export async function overwritten(store, file) {
  const address = store.address(file);
  if (store.readOnly || !(store.recent.has(address) || store.undone.has(address) || store.writing.some(([one]) => one === address))) return;
  await store.correct(async () => {
    const now = path.join(store.root, store.placeOf(address)), text = await fs.readFile(now, "utf8").catch(() => "");
    if (unclear(store, address) || path.resolve(file) !== path.resolve(now) || !text.trim()) return; // without a text, Sync writes it now
    const one = lost(text, young(store.recent.get(address), KEEP));
    mark(store, address, one);
    if (one) store.recent.delete(address);
    await again(store, address, now);
  });
}
// Also the notes that Sync damaged, after the home device corrected them.
export async function redo(store) {
  for (const address of [...store.undone.keys()]) await store.correct(async () => { if (!unclear(store, address)) await again(store, address, path.join(store.root, store.placeOf(address))); }).catch((error) => { if (!(error.status < 500)) throw error; });
}
async function again(store, address, file) {
  const saves = young(store.undone.get(address), WAIT);
  if (!saves.length) return void store.undone.delete(address);
  const now = await store.read(file).catch((error) => { if (error.status < 500) return null; throw error; });
  if (!now) return; // damaged: it waits for the home device
  let { data, body } = now;
  for (const { old, mine } of saves) {
    const [before, after] = [opened(old), opened(mine)];
    if (!before || !after) continue; // the correction of a damaged note: the home device does it again
    data = fields(data, before.data, after.data);
    body = joinText(before.body, after.body, body);
  }
  const valid = await store.checks(address), good = (data) => { try { valid(data); return true; } catch { return false; } };
  if (!good(data)) { // each property that fits stays
    const all = data;
    data = now.data;
    for (const key of Object.keys(all)) if (!same(all[key], now.data[key]) && good({ ...data, [key]: all[key] })) data = { ...data, [key]: all[key] };
  }
  if (!same(data, now.data) || body !== now.body) {
    // Not the time of today: another program on this computer also looks for its own saves, and a later time says that it has them.
    const time = [now.data.updated, saves[0].time].find((one) => TIME.test(one));
    store.repairing = saves.at(-1).turn + 1;
    try { await store.write(file, { ...data, ...(time && { updated: new Date(Date.parse(time) + 1).toISOString() }) }, body, now); } finally { store.repairing = 0; }
  }
  store.undone.delete(address);
}

// Does the change from `old` to `mine` again. A property that has another value now is the work of another device and stays.
function fields(now, old, mine) {
  const data = { ...now };
  for (const key of Object.keys({ ...old, ...mine })) if (!OWN.has(key) && !same(old[key], mine[key])) {
    const lists = [old, mine, now].map((one) => one[key] ?? []);
    if (same(now[key], old[key])) data[key] = mine[key]; // also undefined, which takes the property away
    else if (key !== "log" && lists.every(Array.isArray)) data[key] = joinList(...lists);
  }
  return data;
}
const nameOf = (one) => one?.id ?? JSON.stringify(one);
function joinList(...lists) {
  const [old, mine, now] = lists.map((all) => new Map(all.map((one) => [nameOf(one), one])));
  const own = [...mine].filter(([name, one]) => now.has(name) || !same(one, old.get(name))).map(([name, one]) => (now.has(name) && same(one, old.get(name)) ? now.get(name) : one));
  return [...own, ...[...now].filter(([name, one]) => !mine.has(name) && !same(one, old.get(name))).map(([, one]) => one)];
}
// For each part of `a`, its place in `b`, or -1, with the most equal parts in the same order.
// shortcut: for two long parts with no equal start or end (more than 4 million pairs) it finds only the start and the end.
function pairs(a, b) {
  const found = new Array(a.length).fill(-1);
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) found[start] = start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) { end++; found[a.length - end] = b.length - end; }
  const rows = a.length - start - end, width = b.length - start - end + 1;
  if (!rows || width < 2 || rows * width > 4e6) return found;
  const most = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) for (let j = width - 2; j >= 0; j--) most[i * width + j] = a[start + i] === b[start + j] ? most[(i + 1) * width + j + 1] + 1 : Math.max(most[(i + 1) * width + j], most[i * width + j + 1]);
  for (let i = 0, j = 0; i < rows && j < width - 1;) if (a[start + i] === b[start + j]) found[start + i++] = start + j++; else if (most[(i + 1) * width + j] >= most[i * width + j + 1]) i++; else j++;
  return found;
}
// Joins two texts that were made from `old`, by their lines. Lines that both changed stay two times, so no text goes away.
const joinText = (old, mine, now) => joinLines(...[old, mine, now].map(linesOf)).join(now.includes("\r\n") ? "\r\n" : "\n");
function joinLines(a, b, c) {
  const [inB, inC] = [pairs(a, b), pairs(a, c)], out = [], equal = (one, two) => one.length === two.length && one.every((line, at) => line === two[at]);
  let [i, j, k] = [0, 0, 0];
  for (let at = 0; at <= a.length; at++) if (at === a.length || (inB[at] >= 0 && inC[at] >= 0)) {
    const [was, own, other] = [a.slice(i, at), b.slice(j, at < a.length ? inB[at] : b.length), c.slice(k, at < a.length ? inC[at] : c.length)];
    out.push(...(equal(own, was) || equal(own, other) ? other : equal(other, was) ? own : [...other, ...own.filter((line) => !line.trim() || !(other.includes(line) || was.includes(line)))]));
    if (at < a.length) out.push(a[at]);
    [i, j, k] = [at + 1, inB[at] + 1, inC[at] + 1];
  }
  return out;
}
