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
const TAG = /(?:^|\s)#([^\u2000-\u206F\u2E00-\u2E7F'!"#$%&()*+,.:;<=>?@^`{|}~[\]\\\s]+)/g; // the characters that Obsidian takes
const PRIORITY = { urgent: "urgent", highest: "urgent", critical: "urgent", high: "high", 1: "high", medium: "medium", normal: "medium", 2: "medium", low: "low", lowest: "low", 3: "low" };
const plain = (value) => String(value ?? "").trim().toLowerCase().replace(/[_-]+/g, " ");

export const notesFolder = (value) => String(value || "").trim().replaceAll("\\", "/").split("/").filter((part) => part && part !== ".").join("/");
export const notesTag = (value) => String(value || "").trim().replace(/^#+/, "").replace(/\/+$/, "");
export function notesPlace({ folder, tag }) {
  const place = { folder: notesFolder(folder), tag: notesTag(tag) };
  if (!place.folder && !place.tag) throw new Problem(400, "Enter a folder, a tag, or both.");
  if (/(^|\/)\./.test(place.folder) || place.folder.length > 500) throw new Problem(400, "Enter a folder of this vault, for example Reading/Books.");
  if (/[\s#,]/.test(place.tag) || place.tag.length > 200) throw new Problem(400, "Enter one tag without spaces, for example book.");
  return place;
}
// A tag holds the tags below it: #book has #book/novel.
export const inPlace = ({ folder, tag }, file, tags) => (!folder || file.startsWith(`${folder}/`)) && (!tag || tags.some((one) => `${one}/`.toLowerCase().startsWith(`${tag}/`.toLowerCase())));
const byName = (props) => new Map(Object.entries(props || {}).map(([name, value]) => [plain(name), value]));
const tagsOf = (own) => [own.get("tags"), own.get("tag")].flatMap((value) => (typeof value === "string" ? value.split(/[\s,]+/) : Array.isArray(value) ? value : [])).filter((one) => typeof one !== "object").map(notesTag).filter(Boolean);

// A card has the properties of its note and no word of the text, also not a tag.
function card({ file, props, created, updated }, vault) {
  const own = byName(props), all = (key) => NAMES[key].map((name) => own.get(name)).find((value) => value != null && value !== "");
  const first = (key) => [all(key)].flat(Infinity)[0] ?? "", text = (key) => (typeof first(key) === "object" ? "" : String(first(key))).replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, "$1").trim();
  const day = (key) => { const found = /\d{4}-\d\d-\d\d/.exec(text(key))?.[0]; return found && new Date(`${found}T00:00:00Z`).toJSON()?.startsWith(found) ? found : null; };
  const status = text("status"), word = plain(status), id = hash(file).slice(0, 12), start = day("start"), due = day("due");
  return {
    id, kind: "task", key: "", title: (text("title") || path.basename(file, ".md")).slice(0, 300), type: "task",
    status: all("done") === true || DONE.test(word) ? "done" : DOING.test(word) ? "in-progress" : "todo", priority: Object.hasOwn(PRIORITY, plain(text("priority"))) ? PRIORITY[plain(text("priority"))] : "none",
    assignee: text("person").slice(0, 300), start: start && due && start > due ? null : start, due, tags: [...new Set(tagsOf(own))], parent: null, body: "",
    created: new Date(created).toISOString(), updated: new Date(updated).toISOString(), revision: String(updated),
    source: { provider: "note", key: file, external_id: id, url: `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`, status: status.slice(0, 100), read_only: true },
  };
}
// notes: [{ file, props, created, updated }]. The answer is the text of the copy. Those with a date come first.
export function noteCards({ vault, notes }) {
  const cards = notes.map((note) => card(note, vault)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.title.localeCompare(b.title));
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
