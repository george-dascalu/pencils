// The home device gives the files their names (server/names.js). For Obsidian Sync, a new name is a deleted file and a new
// one. A device with no connection can change the old file at that moment, and Sync then brings it back beside the new one.
// So each device writes down the names that each record had, and the home device also the earlier versions of the notes. It
// joins the two files later. The file that came back goes into .pencils/old. What nobody can join is in a second card or document.
import fs from "node:fs/promises";
import path from "node:path";
import { KINDS, fold, numbered, readableName, wantedName } from "./names.js";
import { hash, now } from "./values.js";
import { formatDateTime } from "../public/format-date.js";
import { TRACKER_KEYS } from "../public/tracker-model.js";
import { kept, later, line, replace } from "./vault-boards.js";
import { joined, mend, opened, same } from "./mend.js";

const DAYS = 90, FOLDER = /^Projects\/[^/]+$/;
const logOf = (store) => path.join(store.hidden, "renames.jsonl"), versionsOf = (store) => path.join(store.root, ".pencils", "versions");
const exists = (file) => fs.stat(file).then(() => true, () => false);
const plain = (name) => name.normalize("NFC");
const lines = (text) => (text || "").split("\n").flatMap((one) => { try { return one ? [JSON.parse(one)] : []; } catch { return []; } });

// The lines of the log: { at, names: key -> [from, to] }, or more names before `to`. `to` is null for a record that is gone.
// A line with `soon` is from before a save that gives names. After a stop, only the next look says if the save was complete.
export async function renames(store) {
  return store.renamed ||= (async () => {
    const all = lines(await kept(logOf(store))), now = all.filter(({ at }) => at > Date.now() - DAYS * 86_400_000);
    if (now.length < all.length && !store.readOnly) await replace(logOf(store), now.map(line).join(""));
    for (const { soon = {}, names = {} } of now) { for (const key of Object.keys(names)) store.soon.delete(key); for (const [key, pair] of Object.entries(soon)) store.soon.set(key, pair); }
    return now.filter(({ names }) => names);
  })();
}
async function log(store, one = {}) {
  if (Object.keys(one.names || one.soon).length) { one.at = Date.now(); const all = await renames(store); if (one.names) all.push(one); store.unlogged.push(one); }
  if (!store.writes || !store.unlogged.length) return; // a device that only reads makes no folder
  await fs.mkdir(path.dirname(logOf(store)), { recursive: true });
  await fs.appendFile(logOf(store), store.unlogged.splice(0).map(line).join(""));
}
// Each record with the names of its files: more than one while Sync brings a new name, or with a copy from a person.
function present(store) {
  const now = new Map(), add = (key, name) => { if (now.has(key)) now.get(key).push(name); else now.set(key, [name]); };
  for (const [place, key] of store.owners) add(key, path.posix.basename(place));
  for (const id of store.found.projects) for (const [kind, [end]] of Object.entries(KINDS)) {
    const { all, own } = store.files.get(`${id}/${kind}`);
    for (const name of own) add(`Projects/${id}/${kind}/${name}${end}`, name);
    for (const [name, { id: one }] of all) if (one) add(`Projects/${id}/${kind}/${one}${end}`, name);
  }
  return now;
}
// The note of this project or organisation is there, but it says no ID: Sync writes it now, or a person damaged it.
const unread = (store, base, name) => !store.owners.has(`${base}/${plain(name)}`) && Boolean(store.doubts.get(path.join(store.root, base, base === "Projects" ? `${name}/project.md` : `${name}.md`)));
// The file is there, but it says no ID: Sync writes it now, or it stays like this. Nobody knows whose it is.
const part = (store, key, name) => { const [base, id, kind] = key.split("/"), files = store.files.get(`${id}/${kind}`)?.all; return kind ? Boolean(files?.has(name) && !files.get(name).id) : unread(store, base, name); };
// A person, a deletion or another device can also take a name away from a record. `store.namesSeen` has the names that this device
// saw, and the index file keeps it, so a start finds what changed before it. Not in the middle of a save: it can still fail.
export async function notice(store) {
  if (store.home) await renames(store); // with the names from a save before a stop
  const names = {}, now = present(store), seen = new Map(now);
  for (const [key, all] of store.namesSeen) {
    const [, id, kind] = key.split("/"), has = now.get(key) || [], away = all.filter((name) => !has.includes(name)), parts = away.filter((name) => part(store, key, name)), gone = away.filter((name) => !parts.includes(name));
    if ((kind && !store.found.projects.includes(id)) || (parts.length && !has.length)) { seen.set(key, all); continue; } // nobody knows yet
    if (parts.length) seen.set(key, [...has, ...parts]);
    if (gone.length) names[key] = [...gone, has.length === 1 ? has[0] : null];
  }
  for (const [key, [from, to, undone]] of store.soon) if (now.get(key)?.length && !part(store, key, to)) { // more than one: Sync brought an earlier name back
    names[key] ??= now.get(key).includes(to) && !(undone && now.get(key).includes(from)) ? [from, to] : [from]; // or that save did not complete, and the log says so for the next start too
    store.soon.delete(key);
  }
  await log(store, { names });
  store.namesSeen = seen;
}
// Before a save gives the names: also the versions of the notes that get another path.
export async function remember(store) {
  const notes = new Map(), soon = {}, add = async (address) => {
    const text = store.earlier.get(address) ?? await fs.readFile(path.join(store.root, store.placeOf(address)), "utf8").catch(() => null);
    if (text !== null) notes.set(address, text);
  };
  for (const [key, to] of store.coming) {
    store.soon.set(key, soon[key] = [store.present(key), to]);
    if (FOLDER.test(key)) {
      await add(`${key}/project.md`);
      for (const kind of ["tasks", "documents"]) for (const { id } of (await store.children(key.split("/")[1], kind, { shared: true })).items) await add(`${key}/${kind}/${id}.md`);
    } else if (!key.endsWith(".canvas")) await add(store.baseFile(key)); // a board counts its saves itself
  }
  await keepVersions(store, [...notes].map(([address, text]) => [address, recordOfText(text)]));
  await log(store, { soon });
}
// The save did not complete. The log says so too, because Sync can have brought a file with the new name before the next start.
export async function failed(store) {
  const soon = {};
  for (const [key, [from, to]] of store.soon) store.soon.set(key, soon[key] = [from, to, true]);
  await log(store, { soon });
}
// A name that another file had, or that a deleted file has. Sync would join the text of two records if a new file got it.
export async function reserved(store, key, name) {
  const folder = path.posix.dirname(key), like = (other) => fold(other) === fold(name);
  return (await renames(store)).some(({ names }) => Object.entries(names).some(([other, all]) => other !== key && path.posix.dirname(other) === folder && all.slice(0, -1).some(like)));
}

// The versions of the notes that a save, or another device, replaced. A file that comes back was made from one of them, and
// only that one says what the other device changed. One file for each month: { at, address, text, body, data }, with the
// checksum of each long value, because a version is only compared. { gap } says that the home device did not see each change before.
// The server adds the versions that it replaces to the same files.
const short = (value) => { const text = JSON.stringify(value) ?? ""; return text.length > 80 ? `#${hash(text)}` : value; };
const version = ({ data, body, revision }) => ({ text: revision, body: hash(body.trim()), data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, short(value)])) });
export const recordOfText = (text) => { const one = opened(text); return one && { ...one, revision: hash(text) }; };
export async function keepVersions(store, records) {
  if (store.readOnly) return;
  const all = records.filter(([address, one]) => one && store.versioned.get(address) !== one.revision).map(([address, one]) => ({ at: Date.now(), address, ...version(one) })), gap = !store.complete && store.home, folder = versionsOf(store), file = path.join(folder, `${now().slice(0, 7)}.jsonl`);
  if (gap) all.unshift({ at: Date.now(), gap: true });
  if (!all.length) return;
  if (!(await exists(file))) {
    await fs.mkdir(folder, { recursive: true });
    for (const name of await fs.readdir(folder)) if (name < new Date(Date.now() - (DAYS + 31) * 86_400_000).toISOString().slice(0, 7)) await fs.rm(path.join(folder, name), { force: true });
  }
  await fs.appendFile(file, all.map(line).join(""));
  for (const { address, text } of all) if (address) store.versioned.set(address, text);
  if (gap) store.complete = true;
}
async function versions(store, addresses) {
  const folder = versionsOf(store), found = new Map(addresses.map((address) => [address, { all: [], first: 0, since: 0 }]));
  for (const name of (await fs.readdir(folder).catch(() => [])).sort()) for (const one of lines(await fs.readFile(path.join(folder, name), "utf8"))) {
    if (one.gap) for (const known of found.values()) Object.assign(known, { first: known.all.length, since: one.at }); else found.get(one.address)?.all.push(one);
  }
  return found;
}

// The files that came back under an old name: { file, address }. `wait`: another device writes one of them now.
async function strays(store) {
  const given = new Map(), found = [], folders = [];
  for (const { names } of await renames(store)) for (const [key, pair] of Object.entries(names)) given.set(key, [...(given.get(key) || []).filter((name) => name !== null), ...pair]); // null at the end: the record was gone
  if (!given.size) return { found, folders };
  await store.relocate();
  // Of the files with one ID, the newest name in the log is the right one, or else the one from a person, or else
  // an earlier one. With a copy from a person, nobody knows, and the message of the store stays.
  const split = (names, log) => {
    const all = log.filter((name) => name !== null), last = log.at(-1);
    const like = (one) => (name) => plain(name) === plain(one), given = (name) => all.some(like(name)), newest = all.findLast((one) => names.some(like(one))), right = (last !== null && names.find(like(last)) || undefined) ?? names.find((name) => !given(name)) ?? (newest && names.find(like(newest))), old = names.filter((name) => name !== right && given(name));
    return right !== undefined && old.length === names.length - 1 ? { right, old } : { old: [] };
  };
  // A file with an earlier name that says the name of today is a copy that a person made later. But Sync can take a note after
  // it got its new name and before its file did. If another device saved that one, its time is not of a version that is known here.
  const timeIn = async (file) => opened(await fs.readFile(file, "utf8").catch(() => ""))?.data.updated;
  // A copy of a board has no save that the board does not know, or the mark that it gets with its first save here.
  const pencilsIn = async (file) => { try { return JSON.parse(await fs.readFile(file, "utf8")).pencils || {}; } catch { return {}; } };
  const copied = async (file, right, own, address) => {
    if (plain(String((await store.identify(file).catch(() => ({}))).saved ?? "")) !== plain(right)) return false;
    if (file.endsWith(".canvas")) { const { saves = {}, copy } = await pencilsIn(file); return Boolean(copy) || !later(saves, (await pencilsIn(own)).saves || {}); }
    const time = await timeIn(file);
    return time === undefined || time === await timeIn(own) || (await versions(store, [address])).get(address).all.some(({ data }) => data.updated === time);
  };
  const beside = async (names, log, address, fileOf) => {
    const { right, old } = split(names, log), files = old.map(fileOf);
    if (!(await Promise.all(files.map((file) => copied(file, right, fileOf(right), address)))).includes(true)) found.push(...files.map((file) => ({ file, address, beside: true })));
  };
  const entries = new Map(await Promise.all(["Projects", "Organisations"].map(async (base) => [base, (await store.entries(base)).map(({ name }) => name)])));
  let wait = false;
  for (const [key, all] of given) if (!store.soon.has(key)) {
    const [base, id, kind] = key.split("/");
    if (kind) {
      const [end] = KINDS[kind], one = store.files.get(`${id}/${kind}`), own = key.split("/").pop().slice(0, -end.length), folder = store.places.get(`${base}/${id}`);
      if (!one || !folder) continue;
      const names = [...one.all].filter(([, { id, said }]) => (said ?? id) === own).map(([name]) => name);
      if (!names.length) continue;
      if (await exists(path.join(store.root, folder, kind, own + end))) names.push(own);
      await beside(names, all, key, (name) => path.join(store.root, folder, kind, name + end));
    } else if (base === "Organisations") {
      const names = entries.get(base).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).filter((name) => store.owners.get(`${base}/${plain(name)}`) === key);
      await beside(names, all, `${key}.md`, (name) => path.join(store.root, base, `${name}.md`));
    } else {
      if (entries.get(base).some((name) => unread(store, base, name) && all.some((one) => one !== null && plain(one) === plain(name)))) continue; // it can be the right one
      const mine = entries.get(base).filter((name) => store.owners.get(`${base}/${plain(name)}`) === key), { right } = split(mine, all);
      // With a copy from a person the project stays there twice, and no other folder of it can join.
      if (right === undefined || (await Promise.all(mine.map((name) => name !== right && copied(path.join(store.root, base, name, "project.md"), right, path.join(store.root, base, right, "project.md"), `${key}/project.md`)))).includes(true)) continue;
      for (const name of entries.get(base)) { // also a folder without its project.md, which Sync did not bring back
        const owner = store.owners.get(`${base}/${plain(name)}`);
        if (name === right || !all.some((one) => one !== null && plain(one) === plain(name)) || ![key, undefined].includes(owner)) continue;
        const folder = path.join(store.root, base, name), files = await inside(folder);
        if (!owner) { // a person can give this name to a folder of another project, and Sync brings its project.md later
          const owners = new Set(await Promise.all(files.filter((file) => /\.(md|canvas)$/.test(file)).map((file) => projectOf(path.join(folder, file)))));
          owners.delete(undefined);
          if (owners.size ? owners.size > 1 || !owners.has(id) : files.length && !(await rest(store, files.map((file) => path.join(folder, file)), 5))) { wait ||= !owners.size; continue; }
        }
        folders.push(folder);
        for (const entry of files) {
          const [kind, file = "", ...rest] = entry.split("/"), [end] = KINDS[kind] || [], record = end && !rest.length && file.endsWith(end);
          const { id: own } = record ? await store.identify(path.join(folder, entry)).catch(() => ({})) : {};
          found.push({ file: path.join(folder, entry), address: own ? `${key}/${kind}/${own}${end}` : `${key}/${entry}`, record: Boolean(own) });
        }
      }
    }
  }
  return { found, folders, wait };
}
// The project that a file says it is of.
async function projectOf(file) {
  const text = await fs.readFile(file, "utf8").catch(() => "");
  try { return file.endsWith(".canvas") ? JSON.parse(text).pencils?.project : opened(text)?.data.project; } catch { return undefined; }
}
const rest = async (store, files, times = 1) => (await Promise.all(files.map(async (file) => (await fs.stat(file)).mtimeMs <= Date.now() - store.patience * times))).every(Boolean);
async function inside(folder, at = "") {
  const all = await fs.readdir(path.join(folder, at), { withFileTypes: true }).catch(() => []);
  return (await Promise.all(all.map((entry) => (entry.isDirectory() ? inside(folder, path.posix.join(at, entry.name)) : path.posix.join(at, entry.name))))).flat();
}
async function clear(folder) {
  for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(() => [])) if (entry.isDirectory()) await clear(path.join(folder, entry.name));
  await fs.rmdir(folder).catch(() => {}); // a file is still in it
}

const LATER = new Error("Another device writes one of these files now."); // the journal takes the moves back
// `wait`: look again later, because another device writes one of the files now. `boards`: the boards that got the version
// of another device. This device puts its own changes back (boards.js) after the other notes are correct.
export async function join(store) {
  const { found, folders, wait = false } = await strays(store);
  if (!(await rest(store, found.map(({ file }) => file)))) return { wait: true, boards: [] };
  const said = [], boards = [];
  if (found.length) try {
    await store.correct(async () => {
      const old = path.join(store.hidden, "old"), moved = [];
      await fs.mkdir(old, { recursive: true });
      // With a second folder of the project, nobody read the files in the right one. So it looks there when that folder is gone.
      for (let next = found; next.length; next = (await strays(store)).found) {
        if (next !== found && !(await rest(store, next.map(({ file }) => file)))) throw LATER;
        for (const one of next) {
          const place = path.join(old, `${Date.now()}-${moved.length}-${path.basename(one.address)}`);
          await store.journal.move(one.file, place);
          moved.push({ ...one, place });
        }
        store.changed();
        await store.locate();
      }
      const known = await versions(store, moved.map(({ address }) => address));
      const note = ({ address }) => address.endsWith("/project.md"); // first the note of the project: a new card or document needs a correct one
      for (const one of moved.sort((a, b) => note(b) - note(a))) {
        const { file, address, place } = one, target = path.join(store.root, store.placeOf(address));
        if (address.startsWith("Projects/") && !store.places.has(address.split("/", 2).join("/"))) throw LATER; // Sync brought the old folder again
        try {
          const [, project, kind] = address.split("/"), twins = store.files.get(`${project}/${kind}`)?.twins.has(path.basename(address, path.extname(address)));
          if (twins && !(await strays(store)).found.some((next) => next.address === address)) said.push({ title: path.basename(file, path.extname(file)), copy: null }); // a copy from a person: nobody knows the right file
          else if (twins) throw LATER; // Sync brought another file of this record
          else if (!(await exists(target))) { // made on the other device, in the old folder
            const end = path.extname(file), name = path.basename(file, end), parts = [name, ...(store.namesSeen.get(address) || [])].filter((one) => part(store, address, one)).map((one) => path.join(path.dirname(target), one + end));
            if (one.beside || !(await rest(store, parts, 5))) throw LATER; // the record had its file a moment ago: Sync writes it now
            const own = one.record ? await store.freePlace(address, name) : target, given = path.basename(own, end);
            await fs.mkdir(path.dirname(own), { recursive: true });
            // With the name from Pencils and now a number, the file says so, or it would not follow its title. The journal permits no write after a move.
            if (one.record && given !== name && plain(String((await store.identify(place)).saved ?? "")) === plain(name)) { await store.swap(own, await fs.readFile(place, "utf8"), null); await store.resave(own, given); } else await store.journal.move(place, own);
            store.changed();
            await store.locate();
          } else if (address.endsWith(".canvas")) boards.push([target, await store.takeBoard(target, await fs.readFile(place, "utf8"), said)]);
          else if (address.endsWith(".md") && !address.endsWith("/identity.md")) await take(store, address, target, await fs.readFile(place, "utf8"), known.get(address), said);
          else if (kind === "attachments" && await store.journal.fingerprint(place) !== await store.journal.fingerprint(target)) said.push({ title: path.basename(target, path.extname(target)), copy: null }); // two files with one name: the other one stays in .pencils/old
        } catch (error) { // nobody can join this one: it stays in .pencils/old, and the others go on
          if (!(error.status < 500 || error instanceof SyntaxError)) throw error;
          if (error.status === 409 || (await exists(target) && !(await rest(store, [target], 5)))) throw LATER; // a person or Sync writes in the file now
          said.push({ title: path.basename(target, path.extname(target)), copy: null });
        }
      }
    });
    for (const one of said) store.events.emit("joined", one);
  } catch (error) { if (error === LATER) return { wait: true, boards: [] }; throw error; }
  for (const folder of folders) await clear(folder);
  return { wait, boards: boards.filter(([, saves]) => saves) };
}

const OWN = new Set(["id", "kind", "project", "saved_as", "created", "updated", "version", "number", "key", "aliases"]); // the home device knows them
const differs = (data, before) => Object.keys({ ...data, ...before }).filter((key) => !OWN.has(key) && !same(short(data[key]), before[key]));
// The versions that the other device can have had before its own change. `like`: those with the fewest differences from its
// file. With no difference, nobody knows if that device changed a value back or changed nothing. `week`: each version of the
// week before its change, for the text, which must not go away after a wrong guess. None of them: the log has a gap in that
// week, so the version can be one that this device does not know. With no correct time, this is so for all versions.
const WEEK = 7 * 86_400_000;
function bases({ all, first, since }, { data, body }) {
  const named = (one) => same(one.data.saved_as, short(data.saved_as)); // two devices can save in the same millisecond
  const exact = all.filter((one) => one.data.updated === data.updated && named(one)), known = all.slice(first), { created, updated } = known[0]?.data || {}, from = (Date.parse(data.updated) || WEEK) - WEEK;
  if (exact.length) return { like: exact, week: exact };
  if (!known.length || (since > from && updated !== created && !(Math.abs(Date.parse(updated) - Date.parse(created)) < 10) && !(Date.parse(updated) <= from))) return { like: [], week: [] };
  const past = known.filter((one) => !(Date.parse(one.data.updated) > Date.parse(data.updated))), of = past.filter(named);
  const counts = (of.length ? of : past.length ? past : known).map((one) => [differs(data, one.data).length + (one.body !== hash(body.trim())), one]), least = Math.min(...counts.map(([count]) => count));
  const near = counts.filter(([count]) => count === least).map(([, one]) => one);
  return { like: near, week: past.length ? [...near, ...past.filter(({ at }) => at > from)] : [] }; // each version is later than this file, so the one that it was made from is not here
}
// A repair gives a damaged time the value of the present file, and this file would then be its newest version.
const timeOf = (text, time) => (text.match(/^updated: *["']?(.*?)["']?\s*$/m)?.[1] === time ? time : "");
// Joins the text of a file that came back with the file of its record.
async function take(store, address, file, text, known, said) {
  const raw = await fs.readFile(file, "utf8");
  if (text === raw || known.all.some((one) => one.text === hash(text))) return; // nobody changed it
  const [, project, kind] = address.split("/"), before = store.before.get(file), id = path.posix.basename(address, ".md");
  // Sync writes the file now, or wrote it a moment ago: then its text is another one, and its time can be an old one. So the
  // time comes first. An error with no status is not from Pencils, for example a full disk.
  const still = async (error, of = file, was = raw) => (!error.status || ((await rest(store, [of], 5).catch(() => false)) && (await fs.readFile(of, "utf8").catch(() => null)) === was) ? error : LATER);
  const unreadable = (of) => Object.assign(new Error(`Pencils cannot read ${of}`), { status: 422 });
  // The rules for the card are in the note of its project, and Sync can write that one now.
  const note = kind === "tasks" && store.file(project, "project"), head = note && await fs.readFile(note, "utf8").catch(() => ""), rules = note && opened(head)?.data;
  if (note && !rules) throw await still(unreadable(note), note, head);
  const valid = await store.checks(address, rules);
  store.cache.delete(file); // the file itself, and not what this device knows of it
  const mine = await store.read(file).catch(async () => { // Sync damaged this one too
    const now = mend(raw, (before && [id, project].includes(before.data.id) ? before : opened(text))?.data ?? {}, valid);
    if (!now) throw await still(unreadable(file));
    return { ...now.record, damaged: now.record, data: now.data };
  });
  if (mine.plain || ![id, project].includes(mine.data.id)) throw await still(unreadable(file)); // an empty file is a plain one, with its name as the ID
  const correct = mend(text, mine.data, valid), theirs = correct && { data: { ...correct.data, updated: timeOf(text, correct.data.updated) }, body: correct.record.body }, { like: from, week } = theirs ? bases(known, theirs) : { like: [], week: [] };
  // A title that the file had its name from is no change, also if this device was not the home device then.
  if (theirs && !from.some((one) => one.data.saved_as === theirs.data.saved_as)) { const { title, saved_as: saved } = theirs.data; if (saved && [wantedName(theirs.data), readableName(title)].some((name) => fold(name) === fold(saved) || numbered(saved, name))) theirs.data.title = mine.data.title; }
  const unsure = from.some((one) => !differs(theirs.data, one.data).length && one.body === hash(theirs.body.trim())) && differs(theirs.data, version(mine).data).length > 0;
  const { data: wanted, both } = theirs ? fields(from.at(-1)?.data, mine.data, theirs.data) : { data: mine.data };
  let data = wanted, { body } = mine, second = null, refused = false;
  try { valid(data); } catch { // for example the start of one device and the due date of the other one: each change that fits stays
    data = mine.data;
    for (const key of Object.keys(wanted)) if (!same(wanted[key], mine.data[key])) try { const next = { ...data, [key]: wanted[key] }; valid(next); data = next; } catch { refused = true; }
  }
  const theirBody = theirs ? theirs.body : text, sum = (text) => hash(text.trim());
  if (!known.all.some((one) => one.body === sum(theirBody))) { // the other device changed it
    if ((week.length && week.every((one) => one.body === sum(body))) || has(theirBody, body)) body = theirBody; // only that device
    else if (!has(body, theirBody)) second = theirBody;
  }
  if (body !== mine.body || Object.keys(data).some((key) => !same(data[key], mine.data[key])) || mine.damaged) {
    await store.old(file, raw);
    try { await store.holding(file, mine.damaged ?? mine, () => store.write(file, { ...data, updated: now() }, body, mine.damaged ?? mine)); }
    catch (error) { throw await still(error); }
  }
  const name = ` (another device, ${formatDateTime(theirs?.data.updated || now())})`, title = `${mine.data.title.slice(0, 299 - name.length)}${name}`, { type, status, priority, folder, parent } = data;
  let copy = null;
  if (second !== null && address.startsWith("Projects/") && !project.startsWith("o-")) try {
    if (kind === "tasks") await store.createTask(project, { title, body: second, type, status, priority, ...(parent && { parent }), ...Object.fromEntries(TRACKER_KEYS.filter((key) => data[key] != null).map((key) => [key, data[key]])) });
    else await store.createDocument(project, { title, body: second, ...(kind === "documents" && { folder }) });
    copy = title;
  } catch (error) { if (!(error.status < 500)) throw error; }
  if (second !== null || both || refused || unsure) said.push({ title: mine.data.title, copy });
}
// Each line of `old` is in `text`, in the same order: nothing of it goes away with this text.
function has(text, old) {
  const lines = text.split(/\r?\n/);
  let at = 0;
  return old.split(/\r?\n/).every((line) => { if (!line.trim()) return true; at = lines.indexOf(line, at) + 1; return at > 0; });
}
// A property that one device changed has its value. Of two lists, nothing goes, but the fields of a tracker are one value: two
// forms of one field are an error. `both`: the two devices changed another
// property, and the value of the home device stays.
function fields(before = {}, mine, theirs) {
  const data = { ...mine };
  let both = false;
  for (const key of Object.keys(theirs)) if (!OWN.has(key) && !same(short(theirs[key]), before[key]) && !same(theirs[key], mine[key])) {
    const only = same(short(mine[key]), before[key]), lists = [mine[key] ?? [], theirs[key] ?? []];
    if (key !== "log" && lists.every(Array.isArray)) data[key] = joined(only ? lists.reverse() : lists);
    else if (only) data[key] = theirs[key];
    else both = true;
  }
  return { data, both };
}
