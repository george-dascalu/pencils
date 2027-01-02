// A merge of Obsidian Sync reads a note, loads two versions from the network, and then writes the joined text with no second
// look. A save of this device in that time is not in the file after it. So each device keeps its saves of the last seconds,
// and does such a save again. A board has its own way (`returned` in vault-boards.js), because Sync does not merge it.
import fs from "node:fs/promises";
import path from "node:path";
import { opened, same } from "./mend.js";
import { hash } from "./values.js";

const KEEP = 10_000, WAIT = 60_000; // how long a save can be lost, and how long it waits for a note that is damaged or there two times
const UNDO = 600_000; // how long an undo of a person is known
const TURNS = 3; // two devices that put back their own values must come to an end
const OWN = new Set(["id", "kind", "project", "updated", "version"]), TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const timeOf = (text) => /^updated: *["']?([^"'\r\n]*)/m.exec(text)?.[1].trim();
const momentOf = (text) => (TIME.test(timeOf(text)) ? Date.parse(timeOf(text)) : null);
// The time of a correction by Pencils itself, when Sync mixed the time of the text: a time before each kept save. So it is no proof for
// the other program on this computer, which perhaps did not look for its own saves yet. A change of a person has the time of today, or
// the other device takes it back. A note that never had a time gets the time of today too.
export const safeTime = (raw, time) => {
  const times = raw.split(/\n---/, 1)[0].match(/^updated:.*/gm);
  return !times || (times.length === 1 && momentOf(raw) !== null) ? time : new Date(Date.now() - KEEP - 1000).toISOString();
};
const linesOf = (text) => text.split(/\r?\n/);
const young = (all, time) => (all || []).filter(({ at }) => at > Date.now() - time);

// The saves that this text may not have, as { all, first, turn }, or null if its time says that no save is lost. `all`: the texts in
// their order; one that is not `own` came from another program or device. `first`: the other device had this one.
function doubtful(text, saves, seen) {
  const last = saves.at(-1), moment = momentOf(text), all = [];
  if (!last || last.turn >= TURNS) return null;
  for (const { from, to, at } of saves) {
    if (from !== all.at(-1)?.text) all.push({ text: from, at: all.length ? momentOf(from) ?? at : 0 });
    if (to !== from) all.push({ text: to, at, own: true });
  }
  // A text that is later than the last save was made from it, and also a text with its time, because a person in the editor does not
  // change the time.
  if (moment > last.at || timeOf(text) === timeOf(last.to) || earlier(text, seen)) return null;
  return { at: Date.now(), all, first: moment === null ? proved(text, all) : all.findLastIndex((one) => one.at < moment || timeOf(one.text) === timeOf(text)), turn: last.turn };
}
// Without a time: the last save that the text shows. It has a new line of that save, or the ID of a new comment. A tick, a value or a
// tag is no proof, because two devices often make the same one.
// shortcut: not for a text that the other program corrected first, because a repair there can also bring a later line of this device.
function proved(text, all) {
  const marks = (text) => {
    const [top, ...body] = text.split(/\n---\r?\n/);
    return [...linesOf(body.join("\n")).map((line) => line.replace(/^(\s*[-*+] \[).\]/, "$1]").trim()).filter((line) => /\p{L}/u.test(line)), ...(top.match(/^[ -]+id: .*$/gm) || [])];
  };
  const here = new Set(marks(text)), seen = new Set();
  let first = 0;
  for (const [at, one] of all.entries()) for (const mark of marks(one.text)) if (!seen.has(mark)) {
    seen.add(mark);
    if (one.own && here.has(mark)) first = at;
  }
  return first;
}

// An undo in the editor gives a text that the note had here before.
const earlier = (text, seen) => young(seen, UNDO).some((one) => one.hash === hash(text));

// The record with the saves that it does not have, or null if it has all of them.
function restored(now, { all, first }) {
  const texts = [];
  for (const [at, one] of all.entries()) {
    const record = at < first ? null : opened(one.text);
    if (record) texts.push({ ...record, own: one.own && texts.length > 0 && all[at - 1] === texts.at(-1).one, one }); // the correction of a damaged note is no save: the home device does it again
  }
  const data = fields(now.data, texts), body = textOf(now.body, texts);
  return body === now.body && same(data, now.data) ? null : { data, body };
}
// A property: if it has a value from before the save, the save is lost. Another value is the work of another device, and stays.
function fields(now, texts) {
  const data = { ...now };
  for (const key of new Set(texts.flatMap((one) => Object.keys(one.data)))) if (!OWN.has(key)) {
    const values = texts.map((one) => one.data[key]), mine = values.findLastIndex((value, at) => texts[at].own && !same(value, values[at - 1]));
    if (mine < 0) continue;
    if (key !== "log" && [...values, now[key]].every((value) => Array.isArray(value ?? []))) {
      const list = listOf(now[key] ?? [], values.map((value) => value ?? []), texts);
      if (list) data[key] = list.length || values[mine]?.length ? list : values[mine];
    } else if (!values.slice(mine).some((value) => same(value, now[key])) && values.slice(0, mine).some((value) => same(value, now[key]))) data[key] = values[mine]; // also undefined, which takes the property away
  }
  return data;
}
// A list: each item that a save added, changed or removed, and also a new order.
const nameOf = (one) => one?.id ?? JSON.stringify(one);
function listOf(now, values, texts) {
  const changes = new Map(), maps = values.map((all) => new Map(all.map((one) => [nameOf(one), one])));
  const order = (all, names) => all.map(nameOf).filter((name) => names.has(name)).join("\n"), both = (a, b) => new Set([...a.keys()].filter((name) => b.has(name)));
  let list = [...now], sorted = null;
  for (let at = 1; at < maps.length; at++) {
    const [before, after] = [maps[at - 1], maps[at]], common = both(before, after);
    for (const name of new Set([...before.keys(), ...after.keys()])) if (!same(before.get(name), after.get(name))) {
      if (texts[at].own) changes.set(name, { to: after.get(name), was: [...(changes.get(name)?.was || []), before.get(name)] }); else changes.delete(name);
    }
    if (order(values[at - 1], common) !== order(values[at], common)) sorted = texts[at].own ? [values[at - 1], values[at]] : null;
  }
  const own = values.at(-1).map(nameOf), placed = (name) => own.slice(0, own.indexOf(name)).reverse().map((before) => list.findIndex((one) => nameOf(one) === before)).find((at) => at >= 0) ?? -1;
  let changed = false;
  for (const [name, { to, was }] of changes) {
    const at = list.findIndex((one) => nameOf(one) === name), old = was.some((one) => same(one, list[at]));
    if (at >= 0 ? same(list[at], to) || !old : to === undefined || !was.includes(undefined)) continue; // it is there, or another device changed or removed it
    if (to === undefined) list.splice(at, 1); else if (at >= 0) list[at] = to; else list.splice(placed(name) + 1, 0, to);
    changed = true;
  }
  if (sorted) {
    const here = new Map(list.map((one) => [nameOf(one), one])), common = both(here, both(new Map(sorted[0].map((one) => [nameOf(one)])), new Map(sorted[1].map((one) => [nameOf(one)]))));
    if (order(list, common) === order(sorted[0], common) && order(list, common) !== order(sorted[1], common)) {
      const places = new Map(own.map((name, at) => [name, at]));
      list = [...list].sort((a, b) => (places.get(nameOf(a)) ?? own.length) - (places.get(nameOf(b)) ?? own.length));
      changed = true;
    }
  }
  return changed ? list : null;
}
// The text: Sync does not say which one it read, so this is the nearest one. It has the fewest other lines, then the fewest letters that
// are gone, then the fewest new letters, or else it is the later one. The saves after it come back.
function textOf(now, texts) {
  const bodies = texts.map((one) => linesOf(one.body)), lines = linesOf(now), mine = bodies.at(-1), differs = (at) => bodies[at].join("\n") !== bodies[at - 1].join("\n"), steps = bodies.map((_, at) => at).filter((at) => at > 0 && differs(at));
  if (!steps.some((at) => texts[at].own) || lines.join("\n") === mine.join("\n")) return now;
  let best = null;
  const look = (one, at) => {
    const other = apart(one, lines), count = other[0].length + other[1].length;
    if (best && count > best.count) return;
    const [gone, more] = apart(...other.map((part) => [...part.join("\n")])).map((letters) => letters.length);
    if (!best || count < best.count || gone < best.gone || (gone === best.gone && more <= best.more)) best = { lines: one, at, count, gone, more };
  };
  for (let at = 0; at < bodies.length; at++) if (at === bodies.length - 1 || differs(at + 1)) {
    look(bodies[at], at);
    // The other program on this computer can be first with its own saves, so each text counts also with the later changes of others.
    const others = steps.filter((step) => step > at && !texts[step].own);
    if (others.length) look(others.reduce((all, step) => joined(bodies[step - 1], bodies[step], all), bodies[at]), at);
  }
  if (!steps.some((at) => at > best.at && texts[at].own)) return now;
  return joined(best.lines, mine, lines).join(now.includes("\r\n") ? "\r\n" : "\n");
}
// The parts of each of two lists that are not in the other one, in the same order.
function apart(a, b) {
  const places = pairs(a, b), used = new Set(places);
  return [a.filter((_, at) => places[at] < 0), b.filter((_, at) => !used.has(at))];
}
// For each part of `a`, its place in `b`, or -1, with the most equal parts in the same order (the algorithm of Myers).
// shortcut: with more than 1,000 differences it finds only the equal start and end.
function pairs(a, b) {
  const found = new Array(a.length).fill(-1);
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) found[start] = start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) { end++; found[a.length - end] = b.length - end; }
  const [rows, width] = [a.length - start - end, b.length - start - end], most = Math.min(rows + width, 1000), far = new Int32Array(2 * most + 3), trace = [];
  if (!rows || !width) return found;
  for (let d = 0; d <= most; d++) {
    trace.push(far.slice(most + 1 - d - 1, most + 1 + d + 2)); // from diagonal -d - 1
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && far[most + k] < far[most + 2 + k]) ? far[most + 2 + k] : far[most + k] + 1;
      while (x < rows && x - k < width && a[start + x] === b[start + x - k]) x++;
      far[most + 1 + k] = x;
      if (x < rows || x - k < width) continue;
      for (let [i, j, at] = [rows, width, d]; i > 0 || j > 0; at--) {
        const was = trace[at], k = i - j, down = k === -at || (k !== at && was[k - 1 + at + 1] < was[k + 1 + at + 1]), before = at ? k + (down ? 1 : -1) : 0, x = at ? was[before + at + 1] : 0, y = x - before;
        while (i > x && j > y && i > 0 && j > 0 && a[start + i - 1] === b[start + j - 1]) found[start + --i] = start + --j;
        if (!at) break;
        [i, j] = [x, y];
      }
      return found;
    }
  }
  return found;
}
// Joins two texts that were made from `old`, by their lines. Where both changed one line, the two lines stay, so no text goes away.
function joined(old, mine, now) {
  const [own, other] = [pairs(old, mine), pairs(old, now)], out = [];
  let [i, j, k] = [0, 0, 0];
  for (let at = 0; at <= old.length; at++) if (at === old.length || (own[at] >= 0 && other[at] >= 0)) {
    const end = at === old.length;
    out.push(...part(old.slice(i, at), mine.slice(j, end ? mine.length : own[at]), now.slice(k, end ? now.length : other[at])));
    if (!end) out.push(old[at]);
    [i, j, k] = [at + 1, own[at] + 1, other[at] + 1];
  }
  return out;
}
function part(was, mine, now) {
  const both = (mine, now) => [...now, ...mine.filter((line) => line.trim() && !now.includes(line))];
  const [own, other] = [pairs(was, mine), pairs(was, now)], out = [], moved = [own, other].some((places) => places.some((place, at) => place >= 0 && place !== at));
  if (!moved && was.length === mine.length && was.length === now.length) return was.flatMap((line, at) => (mine[at] === line ? [now[at]] : now[at] === line ? [mine[at]] : both([mine[at]], [now[at]])));
  // A line stays if both have it. New lines are before the next line that stays there.
  let [j, k] = [0, 0];
  for (let at = 0; at <= was.length; at++) {
    const [endOwn, endOther] = [at === was.length ? mine.length : own[at], at === was.length ? now.length : other[at]], added = [[], []];
    if (endOwn >= 0) { added[0] = mine.slice(j, endOwn); j = endOwn + 1; }
    if (endOther >= 0) { added[1] = now.slice(k, endOther); k = endOther + 1; }
    out.push(...(added[1].length ? both(...added) : added[0]));
    if (at < was.length && endOwn >= 0 && endOther >= 0) out.push(was[at]);
  }
  return out;
}

const mark = (store, address, one) => void store.undone.set(address, [...young(store.undone.get(address), WAIT), one]);
// A save is lost, or nobody can say it now, because Sync also damaged the note.
const lost = (store, address, text, saves) => { const one = doubtful(text, saves, store.seen.get(address)), now = one && opened(text); return one && (!now || restored(now, one)) ? one : null; };
// The kept saves of a note. Sync writes over a save only in the same file. With a new name from another device, the note comes as
// another file, and if the old one is still there, it has the save: join() in strays.js puts the two together.
async function here(store, address, place) {
  const all = young(store.recent.get(address), KEEP), other = new Set();
  for (const old of new Set(all.map((one) => one.place))) if (old !== place && await fs.stat(path.join(store.root, old)).catch(() => null)) other.add(old);
  return all.filter((one) => !other.has(one.place));
}

// The saves of one change, when it is complete: [address, the text before, the text after, how many times this is a repair, the place of
// the note before]. This device can save a note again before it looks at the text of Sync. True: a note must get a save again.
export async function keepSaves(store, saves) {
  let again = false;
  for (const [address, from, to, turn, before] of saves) {
    let all = young(store.recent.get(address), KEEP);
    if (all.length && from !== all.at(-1).to) {
      all = await here(store, address, before);
      const one = lost(store, address, from, all);
      if (one) { mark(store, address, one); all = []; }
    }
    again ||= !turn && store.undone.has(address); // also after the correction of a damaged note
    const place = store.placeOf(address); // this save can have given the note its name
    store.seen.set(address, [...young(store.seen.get(address), UNDO), ...[from, to].map((text) => ({ at: Date.now(), hash: hash(text) }))].slice(-400));
    store.recent.set(address, [...all.map((one) => ({ ...one, place })), { at: Date.now(), from, to, turn, place }]);
  }
  if (saves.length) {
    clearTimeout(store.forgets);
    store.forgets = setTimeout(() => { for (const [kept, time] of [[store.recent, KEEP], [store.seen, UNDO]]) for (const [address, all] of kept) if (!young(all, time).length) kept.delete(address); }, KEEP + 1000);
    store.forgets.unref?.();
  }
  return again;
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
  await again(store, address, async (now) => {
    const text = await fs.readFile(now, "utf8").catch(() => "");
    if (path.resolve(file) !== path.resolve(now) || !text.trim()) return; // without a text, Sync writes it now
    const all = await here(store, address, store.placeOf(address)), one = lost(store, address, text, all);
    if (one) mark(store, address, one);
    // After an undo, the next letters of the person are not the work of another device.
    if (one || (text !== all.at(-1)?.to && earlier(text, store.seen.get(address)))) store.recent.delete(address);
  });
}
// Also the notes that Sync damaged, after the home device corrected them.
export async function redo(store) {
  for (const [address, all] of [...store.undone]) {
    if (!young(all, WAIT).length) store.undone.delete(address);
    else await again(store, address).catch((error) => { if (!(error.status < 500)) throw error; });
  }
}
// The note must get its saves again until one change with them is complete: Sync can write it once more in that moment.
async function again(store, address, look) {
  let done = [];
  await store.correct(async () => {
    done = [];
    if (unclear(store, address)) return;
    const file = path.join(store.root, store.placeOf(address));
    await look?.(file);
    const all = young(store.undone.get(address), WAIT);
    if (!all.length) return;
    const now = await store.read(file).catch((error) => { if (error.status < 500) return null; throw error; });
    // Damaged: it waits for the home device. Or Obsidian did not see the last text of Sync yet, so the store has the text before it.
    if (!now || now.raw !== (await fs.readFile(file, "utf8")).replace(/^\uFEFF/, "")) return;
    done = all;
    let { data, body } = now;
    for (const one of all) ({ data, body } = restored({ data, body }, one) || { data, body });
    const valid = await store.checks(address), good = (data) => { try { valid(data); return true; } catch { return false; } };
    if (!good(data)) { // each property that fits stays
      const all = data;
      data = now.data;
      for (const key of Object.keys(all)) if (!same(all[key], now.data[key]) && good({ ...data, [key]: all[key] })) data = { ...data, [key]: all[key] };
    }
    if (same(data, now.data) && body === now.body) return;
    // Not the time of today: another program on this computer also looks for its own saves, and a later time says that it has them.
    // Two devices can repair the same text, so each repair gets another time.
    const time = momentOf(now.raw);
    store.repairing = Math.max(...all.map(({ turn }) => turn)) + 1;
    try { await store.write(file, { ...data, ...(time !== null && { updated: new Date(time + 1 + Math.floor(Math.random() * 20)).toISOString() }) }, body, now); } finally { store.repairing = 0; }
  });
  const left = young(store.undone.get(address), WAIT).filter((one) => !done.includes(one));
  if (left.length) store.undone.set(address, left); else if (done.length) store.undone.delete(address);
}
