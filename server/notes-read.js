// The notes of a folder or with a tag as read-only cards (F0.24-64). The host gives the notes: the plugin those that Obsidian
// knows, and the server the files below OBSIDIAN_ROOT.
import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { Problem } from "./problem.js";
import { hash } from "./values.js";

const MOST = 1000, FILES = 10_000, LARGEST = 1_000_000;
// The names that people give to these properties. The first one that a note has counts.
const NAMES = { title: ["title"], status: ["status", "state", "stage"], due: ["due", "due date", "deadline"], start: ["start", "start date", "scheduled"], priority: ["priority"], person: ["assignee", "owner", "person"], done: ["done", "completed", "complete"] };
const DONE = /^(done|completed?|finished|closed|read|archived|cancell?ed)$/, DOING = /^(in progress|doing|active|started|ongoing|reading|in review|waiting|blocked)$/;
const TODO = /^(to ?do|todo|open|new|next|planned|backlog|not started|unread|to read|want to read)$/, DAY = /\d{4}-\d\d-\d\d/;
const TAG = /(?:^|\s)#([^\u2000-\u206F\u2E00-\u2E7F'!"#$%&()*+,.:;<=>?@^`{|}~[\]\\\s]+)/g; // the characters that Obsidian takes
const PRIORITY = { urgent: "urgent", highest: "urgent", critical: "urgent", high: "high", 1: "high", medium: "medium", normal: "medium", 2: "medium", low: "low", lowest: "low", 3: "low" };
const plain = (value) => String(value ?? "").trim().toLowerCase().replace(/[_-]+/g, " ");

export const notesFolder = (value) => String(value || "").trim().replaceAll("\\", "/").split("/").filter((part) => part && part !== ".").join("/");
export const notesTag = (value) => String(value || "").trim().replace(/^#+/, "").replace(/\/+$/, "");
export function notesPlace({ folder, tag }) {
  const place = { folder: notesFolder(folder), tag: notesTag(tag) };
  if (!place.folder && !place.tag) throw new Problem(400, "Enter a folder, a tag, or both.");
  if (/(^|\/)\./.test(place.folder) || place.folder.length > 500) throw new Problem(400, "Enter a folder of this vault, for example Library/Books.");
  if (/[\s#,]/.test(place.tag) || place.tag.length > 200) throw new Problem(400, "Enter one tag without spaces, for example book.");
  return place;
}
// A tag holds the tags below it: #book has #book/novel.
export const inPlace = ({ folder, tag }, file, tags) => (!folder || file.startsWith(`${folder}/`)) && (!tag || tags.some((one) => `${one}/`.toLowerCase().startsWith(`${tag}/`.toLowerCase())));
const byName = (props) => new Map(Object.entries(props || {}).map(([name, value]) => [plain(name), value]));
const tagsOf = (own) => [own.get("tags"), own.get("tag")].flatMap((value) => (typeof value === "string" ? value.split(/[\s,]+/) : Array.isArray(value) ? value : [])).filter((one) => typeof one !== "object").map(notesTag).filter(Boolean);

const groupOf = (status) => (DONE.test(plain(status)) ? "done" : DOING.test(plain(status)) ? "in-progress" : TODO.test(plain(status)) ? "todo" : null);
// The word that most notes of a list use for a group. A note gets it with a new status (F0.24-65). A person who chooses the
// group does not mean a word such as "cancelled" or "waiting".
const ASIDE = /^(archived|cancell?ed|waiting|blocked|in review)$/;
export function wordsOf(cards) {
  const words = { todo: "To do", "in-progress": "In progress", done: "Done" }, times = new Map();
  for (const { source: { status } } of cards) times.set(status, (times.get(status) || 0) + 1);
  for (const [status] of [...times].sort((a, b) => a[1] - b[1])) if (groupOf(status) && !ASIDE.test(plain(status))) words[groupOf(status)] = status; // the last one is the most usual
  return words;
}
// The property of a note that a card shows: the first of its names with a value, or else the first that the note has.
function nameOf(props, key) {
  const names = NAMES[key].flatMap((wanted) => Object.keys(props || {}).filter((name) => plain(name) === wanted).slice(-1));
  return names.find((name) => props[name] != null && props[name] !== "") ?? names[0];
}
// "completed" can also be a day, and then it is no mark.
const marks = (props) => Object.keys(props || {}).filter((name) => NAMES.done.includes(plain(name)) && typeof props[name] === "boolean");
// Changes the properties of a note in place. Each one keeps its name and its form: a deadline stays a deadline, a link stays
// a link, a time stays, and a list keeps its other values.
export function changeNote(props, { status, priority, ...dates }, words) {
  const first = (old, work) => (Array.isArray(old) && old.length ? [first(old[0], work), ...old.slice(1)] : work(old)), link = (old) => typeof old === "string" && /^\s*\[\[.*\]\]\s*$/.test(old);
  const set = (key, work) => { const name = nameOf(props, key); if (work) props[name || key] = first(props[name], work); else if (name) props[name] = null; };
  for (const key of ["start", "due"]) if (dates[key] !== undefined) set(key, dates[key] && ((old) => (typeof old === "string" && DAY.test(old) ? old.replace(new RegExp(DAY, link(old) ? "g" : ""), dates[key]) : dates[key])));
  if (priority !== undefined) set("priority", priority !== "none" && ((old) => {
    const number = { urgent: 1, high: 1, medium: 2, low: 3 }[priority];
    return typeof old === "number" ? number : /^\s*\d+\s*$/.test(old) ? String(number) : link(old) ? `[[${priority}]]` : priority;
  }));
  if (status === undefined) return;
  const found = marks(props);
  for (const name of found) props[name] = status === "done";
  if (nameOf(props, "status") || !found.length || status === "in-progress") set("status", (old) => (link(old) ? `[[${words[status]}]]` : words[status]));
}

// A card has the properties of its note and no word of the text, also not a tag.
export function noteCard({ file, props, created, updated }, vault) {
  const own = byName(props), all = (key) => props?.[nameOf(props, key)];
  const first = (key) => [all(key)].flat(Infinity)[0] ?? "", text = (key) => (typeof first(key) === "object" ? "" : String(first(key))).replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, "$1").trim();
  const day = (key) => { const found = DAY.exec(typeof first(key) === "object" ? "" : first(key))?.[0]; return found && new Date(`${found}T00:00:00Z`).toJSON()?.startsWith(found) ? found : null; };
  const status = text("status"), id = hash(file).slice(0, 12), start = day("start"), due = day("due");
  return {
    id, kind: "task", key: "", title: (text("title") || path.basename(file, ".md")).slice(0, 300), type: "task",
    status: marks(props).some((name) => props[name]) ? "done" : groupOf(status) || "todo", priority: Object.hasOwn(PRIORITY, plain(text("priority"))) ? PRIORITY[plain(text("priority"))] : "none",
    assignee: text("person").slice(0, 300), start: start && due && start > due ? null : start, due, tags: [...new Set(tagsOf(own))], parent: null, body: "",
    created: new Date(created).toISOString(), updated: new Date(updated).toISOString(), revision: String(updated),
    source: { provider: "note", key: file, external_id: id, url: `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`, status: status.slice(0, 100), read_only: true },
  };
}
// notes: [{ file, props, created, updated }]. The answer is the text of the copy. Those with a date come first.
export function noteCards({ vault, notes }) {
  const cards = notes.map((note) => noteCard(note, vault)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.title.localeCompare(b.title));
  return JSON.stringify({ cards: cards.slice(0, MOST), more: notes.length > MOST });
}

// Another program can lock or delete one item while Pencils reads the others.
const ifThere = (work) => work.catch((error) => { if (["ENOENT", "EACCES", "EPERM"].includes(error.code)) return null; throw error; });
// The notes below `root` that are in this place. `skip` is the folder of Pencils itself: its cards are in a project, and each
// person sees only their own. In Docker it can have a second path, so its number on the disk counts.
export async function notesBelow(root, place, skip) {
  const top = path.resolve(root, place.folder), real = await fs.realpath(top).catch(() => null), base = await fs.realpath(root), found = [];
  if (!real || (real !== base && !real.startsWith(base + path.sep))) throw new Problem(400, `There is no folder "${place.folder}" with notes.`);
  const pencils = skip && (await fs.stat(skip)), own = async (folder) => { const one = pencils && (await ifThere(fs.stat(folder))); return Boolean(one) && one.dev === pencils.dev && one.ino === pencils.ino; };
  for (let up = real; ; up = path.dirname(up)) {
    if (await own(up)) throw new Problem(400, "This folder belongs to Pencils. Its cards are in a project.");
    if (up === path.dirname(up)) break;
  }
  let files = 0;
  for (const folders = [real]; folders.length;) {
    const folder = folders.pop();
    if (await own(folder)) continue;
    for (const entry of (await (folder === real ? fs.readdir(folder, { withFileTypes: true }) : ifThere(fs.readdir(folder, { withFileTypes: true })))) || []) {
      const whole = path.join(folder, entry.name);
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) { folders.push(whole); continue; }
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      if (++files > FILES) throw new Problem(413, `This folder has more than ${FILES.toLocaleString("en")} notes. Choose a smaller one.`);
      const { size = Infinity, mtimeMs, birthtimeMs } = (await ifThere(fs.stat(whole))) || {}, raw = size <= LARGEST ? await ifThere(fs.readFile(whole, "utf8")) : null;
      if (raw === null) continue;
      const text = raw.replace(/^\uFEFF/, ""), head = /^---\r?\n(?:([\s\S]*?)\r?\n)??---(?:\r?\n|$)/.exec(text);
      let props = {};
      try { props = (head?.[1] && YAML.parse(head[1], { maxAliasCount: 20, logLevel: "error" })) || {}; } catch { /* a note with damaged properties still has a name */ }
      const inText = (place.tag ? text.slice(head?.[0].length || 0).replace(/```[\s\S]*?```|`[^`\n]*`/g, "") : "").matchAll(TAG);
      const file = path.relative(base, whole).split(path.sep).join("/"), tags = [...tagsOf(byName(props)), ...[...inText].map(([, tag]) => notesTag(tag))].filter((tag) => !/^\d+$/.test(tag));
      // The walk began in the folder, which can have another name here: a link, or other capitals.
      if (inPlace({ tag: place.tag }, file, tags)) found.push({ file, props, created: birthtimeMs || mtimeMs, updated: mtimeMs });
    }
  }
  return found;
}
