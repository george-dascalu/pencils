// The home device gives the files their names (server/names.js). For Obsidian Sync, a new name is a deleted file and a new
// one. A device with no connection can change the old file at that moment, and Sync then brings it back beside the new one.
// So the home device writes down each name that it changes, with the text from before, and joins the two files later. The
// file that came back goes into .pencils/old. What nobody can join is in a second card or document.
import fs from "node:fs/promises";
import path from "node:path";
import { KINDS } from "../../server/names.js";
import { now } from "../../server/values.js";
import { formatDateTime } from "../../public/format-date.js";
import { joined, mend, opened, same } from "./mend.js";

const DAYS = 90, FOLDER = /^Projects\/[^/]+$/;
const logOf = (store) => path.join(store.root, ".pencils", "renames.jsonl");
const exists = (file) => fs.stat(file).then(() => true, () => false);
const plain = (name) => name.normalize("NFC");

// The lines of the log: { at, names: key -> [from, to], texts: address -> the text before the change }.
export async function renames(store) {
  if (!store.renamed) {
    const all = (await fs.readFile(logOf(store), "utf8").catch(() => "")).split("\n").flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } });
    store.renamed = all.filter(({ at }) => at > Date.now() - DAYS * 86_400_000);
    if (store.renamed.length < all.length) await fs.writeFile(logOf(store), store.renamed.map((line) => `\n${JSON.stringify(line)}`).join(""));
  }
  return store.renamed;
}
// Before a save gives the names. A save that fails leaves a line that says nothing wrong: the old file is the only one.
export async function remember(store) {
  const names = {}, texts = {}, add = async (address) => {
    const text = store.earlier.get(address) ?? await fs.readFile(path.join(store.root, store.placeOf(address)), "utf8").catch(() => null);
    if (text !== null) texts[address] = text;
  };
  for (const [key, to] of store.coming) {
    names[key] = [store.present(key), to];
    if (FOLDER.test(key)) {
      await add(`${key}/project.md`);
      for (const kind of ["tasks", "documents"]) for (const { id } of (await store.children(key.split("/")[1], kind, { shared: true })).items) await add(`${key}/${kind}/${id}.md`);
    } else if (!key.endsWith(".canvas")) await add(store.baseFile(key)); // a board counts its saves itself
  }
  const line = { at: Date.now(), names, texts }, all = await renames(store);
  await fs.mkdir(path.dirname(logOf(store)), { recursive: true });
  await fs.appendFile(logOf(store), `\n${JSON.stringify(line)}`); // the line end comes first, so half a line from a stop spoils no other line
  all.push(line);
}
// A name that another file had, or that a deleted file has. Sync would join the text of two records if a new file got it.
export async function reserved(store, key, name) {
  const folder = path.posix.dirname(key), like = (other) => plain(other).toLowerCase() === plain(name).toLowerCase();
  return (await renames(store)).some(({ names }) => Object.entries(names).some(([other, [from]]) => other !== key && path.posix.dirname(other) === folder && like(from)));
}

// The files that came back under an old name: { file, address }. `wait`: another device writes one of them now.
async function strays(store) {
  const given = new Map(), found = [], folders = [];
  for (const { names } of await renames(store)) for (const [key, pair] of Object.entries(names)) given.set(key, [...(given.get(key) || []), ...pair]);
  if (!given.size) return { found, folders };
  await store.relocate();
  // Of the files with one ID, the newest name that Pencils gave is the right one, or else the one from a person, or else
  // an earlier one: a save that failed leaves its name in the log. With a copy from a person, nobody knows, and the
  // message of the store stays.
  const split = (names, all) => {
    const like = (one) => (name) => plain(name) === plain(one), given = (name) => all.some(like(name)), newest = all.findLast((one) => names.some(like(one))), right = names.find(like(all.at(-1))) ?? names.find((name) => !given(name)) ?? (newest && names.find(like(newest))), old = names.filter((name) => name !== right && given(name));
    return right !== undefined && old.length === names.length - 1 ? { right, old } : { old: [] };
  };
  const entries = new Map(await Promise.all(["Projects", "Organisations"].map(async (base) => [base, (await store.entries(base)).map(({ name }) => name)])));
  for (const [key, all] of given) {
    const [base, id, kind] = key.split("/");
    if (kind) {
      const [end] = KINDS[kind], one = store.files.get(`${id}/${kind}`), own = key.split("/").pop().slice(0, -end.length), folder = store.places.get(`${base}/${id}`);
      if (!one || !folder) continue;
      const names = [...one.all].filter(([, { id }]) => id === own).map(([name]) => name);
      if (!names.length) continue;
      if (await exists(path.join(store.root, folder, kind, own + end))) names.push(own);
      for (const name of split(names, all).old) found.push({ file: path.join(store.root, folder, kind, name + end), address: key });
    } else if (base === "Organisations") {
      const names = entries.get(base).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).filter((name) => store.owners.get(`${base}/${plain(name)}`) === key);
      for (const name of split(names, all).old) found.push({ file: path.join(store.root, base, `${name}.md`), address: `${key}.md` });
    } else {
      const { right } = split(entries.get(base).filter((name) => store.owners.get(`${base}/${plain(name)}`) === key), all);
      if (right === undefined) continue;
      for (const name of entries.get(base)) { // also a folder without its project.md, which Sync did not bring back
        if (name === right || !all.some((one) => plain(one) === plain(name)) || ![key, undefined].includes(store.owners.get(`${base}/${plain(name)}`))) continue;
        const folder = path.join(store.root, base, name);
        folders.push(folder);
        for (const entry of await inside(folder)) {
          const [kind, file = "", ...rest] = entry.split("/"), [end] = KINDS[kind] || [], record = end && !rest.length && file.endsWith(end);
          const { id: own } = record ? await store.identify(path.join(folder, entry)).catch(() => ({})) : {};
          found.push({ file: path.join(folder, entry), address: own ? `${key}/${kind}/${own}${end}` : `${key}/${entry}`, record: Boolean(own) });
        }
      }
    }
  }
  return { found, folders };
}
async function inside(folder, at = "") {
  const all = await fs.readdir(path.join(folder, at), { withFileTypes: true }).catch(() => []);
  return (await Promise.all(all.map((entry) => (entry.isDirectory() ? inside(folder, path.posix.join(at, entry.name)) : path.posix.join(at, entry.name))))).flat();
}
async function clear(folder) {
  for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(() => [])) if (entry.isDirectory()) await clear(path.join(folder, entry.name));
  await fs.rmdir(folder).catch(() => {}); // a file is still in it
}

// `wait`: look again later, because another device writes one of the files now. `boards`: the boards that got the version
// of another device. This device puts its own changes back (boards.js) after the other notes are correct.
export async function join(store) {
  const { found, folders } = await strays(store);
  for (const { file } of found) if ((await fs.stat(file)).mtimeMs > Date.now() - store.patience) return { wait: true, boards: [] };
  const said = [], boards = [];
  if (found.length) {
    await store.correct(async () => {
      const old = path.join(store.root, ".pencils", "old"), moved = [];
      await fs.mkdir(old, { recursive: true });
      for (const [at, one] of found.entries()) {
        const place = path.join(old, `${Date.now()}-${at}-${path.basename(one.address)}`);
        await store.journal.move(one.file, place);
        moved.push({ ...one, place });
      }
      store.changed();
      await store.locate();
      for (const one of moved) {
        const { file, address, place } = one, target = path.join(store.root, store.placeOf(address)), texts = (await renames(store)).flatMap(({ texts }) => texts[address] ?? []);
        if (!(await exists(target))) { // made on the other device, in the old folder
          const own = one.record ? await store.freePlace(address, path.basename(file, path.extname(file))) : target;
          await fs.mkdir(path.dirname(own), { recursive: true });
          await store.journal.move(place, own);
          store.changed();
          await store.locate();
        } else if (address.endsWith(".canvas")) boards.push([target, await store.takeBoard(target, await fs.readFile(place, "utf8"))]);
        else if (address.endsWith(".md") && !address.endsWith("/identity.md")) await take(store, address, target, await fs.readFile(place, "utf8"), texts, said);
      }
    });
    for (const one of said) store.events.emit("joined", one);
  }
  for (const folder of folders) await clear(folder);
  return { wait: false, boards: boards.filter(([, saves]) => saves) };
}

// Joins the text of a file that came back with the file of its record.
async function take(store, address, file, text, texts, said) {
  const raw = await fs.readFile(file, "utf8");
  if (text === raw || texts.includes(text)) return; // nobody changed it
  const [, project, kind] = address.split("/"), valid = await store.checks(address);
  const mine = await store.read(file).catch(() => { // Sync damaged this one too
    const now = mend(raw, (store.before.get(file) ?? opened(texts.at(-1) ?? text))?.data ?? {}, valid);
    if (!now) throw new Error(`Pencils cannot read ${file}`);
    return { ...now.record, damaged: now.record, data: now.data };
  });
  const correct = mend(text, mine.data, valid), theirs = correct && { data: correct.data, body: correct.record.body }, known = texts.map(opened).filter(Boolean);
  const before = known.findLast(({ data }) => data.saved_as === theirs?.data.saved_as) ?? known.at(-1);
  let data = theirs ? fields(before?.data, mine.data, theirs.data) : mine.data, { body } = mine, second = null;
  try { valid(data); } catch { data = mine.data; }
  const theirBody = theirs ? theirs.body : text;
  if (has(theirBody, body)) body = theirBody;
  else if (!has(body, theirBody) && theirBody !== before?.body) second = theirBody;
  if (body !== mine.body || Object.keys(data).some((key) => !same(data[key], mine.data[key])) || mine.damaged) await store.holding(file, mine.damaged ?? mine, () => store.write(file, { ...data, updated: now() }, body, mine.damaged ?? mine));
  if (second === null) return;
  const name = ` (another device, ${formatDateTime(theirs?.data.updated ?? now())})`, title = `${mine.data.title.slice(0, 299 - name.length)}${name}`, { type, status, priority, folder } = data;
  if (!project.startsWith("o-") && address.startsWith("Projects/")) {
    if (kind === "tasks") await store.createTask(project, { title, body: second, type, status, priority });
    else await store.createDocument(project, { title, body: second, ...(kind === "documents" && { folder }) });
  }
  said.push({ title: mine.data.title, copy: address.startsWith("Projects/") ? title : null });
}
// Each line of `old` is in `text`, in the same order: nothing of it goes away with this text.
function has(text, old) {
  const lines = text.split(/\r?\n/);
  let at = 0;
  return old.split(/\r?\n/).every((line) => { if (!line.trim()) return true; at = lines.indexOf(line, at) + 1; return at > 0; });
}
const OWN = new Set(["id", "kind", "project", "saved_as", "created", "updated", "number", "key", "aliases"]); // the home device knows them
// A property that one device changed has its value. Of two lists, nothing goes. If both changed another property, that of the home device stays.
function fields(before = {}, mine, theirs) {
  const data = { ...mine };
  for (const key of Object.keys(theirs)) if (!OWN.has(key) && !same(theirs[key], before[key])) {
    if (Array.isArray(mine[key]) && Array.isArray(theirs[key])) data[key] = joined(same(mine[key], before[key]) ? [theirs[key], mine[key]] : [mine[key], theirs[key]]);
    else if (same(mine[key], before[key])) data[key] = theirs[key];
  }
  return data;
}
