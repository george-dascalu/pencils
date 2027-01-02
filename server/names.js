// A project is a folder in Projects, an organisation is a note in Organisations, and a card, a document and a board are
// files in the folder of their project. A person can give each of them any name, because the ID is in the file (F0.24-93).
// The rest of Pencils knows a file by its address, which has the ID in place of each name:
// "Projects/p-1a2b3c4d/tasks/t-5e6f7a8b.md". So history, an open page, a board and a link stay right when a name changes.
// This module has the two directions, and it is the only one that knows the names on the disk.
//
// Pencils gives each file the title as its name, and the name follows a new title (F0.24-94). A card has its key before
// the title: "GARD-12 Dig" (F0.25-23). `saved_as` in the file is the name that Pencils gave. A file with another name has
// it from a person, so it stays. An old file with its ID as the name has no `saved_as`, and stays until the person
// changes the folder (scripts/readable-names.mjs). So does an old card that has only the title as its name.
import fs from "node:fs/promises";
import path from "node:path";
import { Problem } from "./problem.js";
import { hash, idPattern, validId } from "./values.js";

const BASES = { Projects: "project", Organisations: "organisation" };
export const KINDS = { tasks: [".md", "card"], documents: [".md", "document"], boards: [".canvas", "board"] };
export const OWN = /^[tdb]-[\da-f]{8}[\da-f-]*$/; // an ID from Pencils as the name: the file is not read to find its ID. "t-shirt" has a file with an ID
const OURS = /^(?:.*\/)?(?=Projects\/p-[\w-]+\/(?:tasks|documents|boards|attachments)\/)/; // what stands before an address in a board
const missing = (error) => error.code === "ENOENT" || error.status === 404, damaged = (error) => error instanceof SyntaxError || error instanceof TypeError;
const plain = (name) => name.normalize("NFC");
// A disk can have "Café" with two forms of the accent, and these are two files. A name from another place finds its file with each form.
const known = (map, name) => map.get(name) ?? map.get(plain(name));
const claim = (map, name, id) => { map.set(name, id); if (!map.has(plain(name))) map.set(plain(name), id); };
const leave = (map, name, id) => { for (const one of [name, plain(name)]) if (map.get(one) === id) map.delete(one); };
export const keyOf = (stat) => `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}:${stat.ino}`; // another one when the file changed
const keyOfFile = (file) => fs.stat(file, { bigint: true }).then(keyOf, () => null);
export const fold = (name) => plain(name).toLowerCase(); // Windows, macOS and iOS read "Dig" and "dig" as one name
export const numbered = (name, base) => fold(name).startsWith(`${fold(base)} `) && /^\d+$/.test(fold(name).slice(fold(base).length + 1)); // "Dig 2"
const size = (text) => Buffer.byteLength(text);
const AT_ONCE = 200; // files that get a name in one save
const LONGEST = 120; // bytes: a disk permits 255, and the name of a new text during a save is longer than that of its file
// The place of a record in `coming`, and in "know": a folder, a note without its ".md", or a file with its end.
const RECORD = /^(?:(Projects\/[\w-]+)\/project\.md|(Organisations\/[\w-]+)\.md|(Projects\/[\w-]+\/(?:tasks|documents)\/[\w-]+\.md|Projects\/[\w-]+\/boards\/[\w-]+\.canvas))$/;
const recordOf = (address) => (RECORD.exec(address) || []).slice(1).find(Boolean);
const endOf = (key) => KINDS[key.split("/")[2]]?.[0] ?? "";
const idOf = (key) => path.posix.basename(key, endOf(key));
const exists = (file) => fs.lstat(file).then(() => true, (error) => { if (missing(error)) return false; throw error; });
// The parts of a Markdown text: a sign after "\\", a block of code, code in a line, "[[a link" and "[a link](with its path". Each part ends
// where the next one can start, so that a strange text does not take minutes (test/name-links.test.js).
const PARTS = new RegExp([
  String.raw`\\[\\[${"`"}]`,
  String.raw`^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?<fence>${"`"}{3,}(?=[^${"`"}\n]*$)|~{3,})[^\n]*(?:\n[\s\S]*?^[ \t>]*\k<fence>[${"`"}~]*[ \t]*$|[\s\S]*)`,
  String.raw`(?<!${"`"})(?<ticks>${"`"}+)(?!${"`"})(?:(?!\n[ \t]*\n)[\s\S])*?(?<!${"`"})\k<ticks>(?!${"`"})`,
  String.raw`\[\[(?<wiki>[^[\]\n|#\\]+)(?![^[\]\n|#\\])(?=(?:(?!\[\[)[^\]\n])*\]\])`,
  String.raw`\]\((?<path><[^<>\n]+>|[^()\s<>]+)(?=(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\))`,
].join("|"), "gm");
// Lines with four spaces after an empty line or a heading are code too, but not in a list. Here they become empty.
function withoutIndented(text) {
  let code = false, open = true, list = false;
  return text.split("\n").map((line) => {
    if (!line.trim()) { open = true; return line; }
    code = /^(?: {4}| {0,3}\t)/.test(line) && (code || (open && !list));
    if (/^ {0,3}(?:[-*+]|\d+[.)])\s/.test(line)) list = true; else if (/^\S/.test(line)) list = false;
    open = /^ {0,3}#{1,6}\s/.test(line);
    return code ? " ".repeat(line.length) : line;
  }).join("\n");
}
// `change` gets the target of each link that can be a file of Pencils, and gives another target or null. Code stays as it is.
export function relink(text, change) {
  let now = "", done = 0;
  for (const part of withoutIndented(text).matchAll(PARTS)) {
    const link = relinkOne(part[0], part.groups, change);
    if (link !== part[0]) { now += text.slice(done, part.index) + link; done = part.index + part[0].length; }
  }
  return now + text.slice(done);
}
function relinkOne(whole, { wiki, path: link }, change) {
  if (wiki) { const now = change(wiki.trim()); return now ? whole.replace(wiki.trim(), () => now) : whole; }
  const quoted = link?.startsWith("<"), [target, ...after] = (quoted ? link.slice(1, -1) : link || "").split("#");
  if (!/\.(?:md|canvas)$|^(?:.*\/)?Projects\//i.test(target) || /^[a-z][\w+.-]*:/i.test(target)) return whole; // a picture follows the folder of its project
  let now = null;
  try { now = change(quoted ? target : decodeURIComponent(target)); } catch (error) { if (!(error instanceof URIError)) throw error; }
  if (!now) return whole;
  if (!quoted) now = now.replace(/[%#\s()<>?"]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
  return `](${quoted ? "<" : ""}${[now, ...after].join("#")}${quoted ? ">" : ""}`;
}

// The title as the name of a file, with only what Obsidian, Windows, macOS and iOS permit, and what a link can hold.
export function readableName(title) {
  const trim = (text) => text.replace(/^[\s.]+|[\s.]+$/g, "");
  const clean = trim(String(title).normalize("NFC").replace(/[\s\\/:*?"<>|#^[\]]+/g, " ").replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}]/gu, ""));
  let name = clean;
  if (size(clean) > LONGEST) {
    name = "";
    for (const { segment } of new Intl.Segmenter().segment(clean)) { if (size(name + segment) > LONGEST) break; name += segment; }
    name = trim(name);
  }
  name = trim(name.replace(/(?:\.(?:md|canvas))+$/i, "")); // "README.md" is no name of "README.md.md": a link would not find it
  return name.replace(/^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?=\.|$)/i, "$1_").replace(/^([tdbpoa])-(?=[\w-]+$)/, "$1 ") || "Untitled"; // "t-shirt" looks like an ID
}
export const wantedName = ({ kind, key, title }) => readableName(kind === "task" && typeof key === "string" && key ? `${key} ${title}` : title);
export const boardID = (name) => (idPattern.test(name) ? name : `b-${hash(name).slice(0, 16)}`); // of a canvas that Pencils did not write
export const boardSays = (id, name) => (typeof id === "string" && idPattern.test(id) ? { id, written: true } : { id: boardID(name), written: false }); // `id` is what the file says
export const gone = () => new Problem(404, "This file no longer exists. Refresh the workspace.");
// The text has titles and names of files. Only an administrator gets it (server/http/application.ts).
const double = (text) => Object.assign(new Problem(409, text), { shown: "Pencils found the same record in two places, and changes neither. Ask an administrator to open the project and read the message there." });
const sameText = (names, what, title) => {
  const list = names.map((name) => `"${name}"`);
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1)} are the same ${what} (${title}). Pencils changes neither. Remove one of them, or move it out of this folder.`;
};

export function installNames(Store) {
  Object.assign(Store.prototype, {
    givesNames: true, // another device than the home device leaves the names to it (vault-store.js)
    copyRest: 300_000, // ms that two files of one board stay as they are: a program can bring a new name before it takes the old file away
    prefix: "", // what stands before "Projects/" in the boards: an app such as Obsidian can have Pencils in a folder
    async entries(...parts) {
      const dir = path.join(this.root, ...parts);
      await this.safe(dir);
      const all = await fs.readdir(dir, { withFileTypes: true }).catch((error) => { if (missing(error)) return []; throw error; });
      return all.filter((entry) => !entry.name.startsWith("."));
    },
    async listing() {
      return JSON.stringify(await Promise.all(Object.keys(BASES).map(async (base) => (await this.entries(base)).map(({ name }) => name))));
    },
    // Reads which file has which ID. A change or a new name that comes while it reads makes it look again.
    locate() {
      return (this.locating ||= this.look().finally(() => { this.locating = null; }));
    },
    async look() {
      do {
        const { turn, dirty } = this;
        let { doubt } = this;
        Object.assign(this, { stale: false, dirty: new Set(), doubt: false });
        const places = await this.folders();
        // In another folder, a name can have another file.
        doubt ||= [...places.places].some(([key, place]) => this.places.get(key) !== place && this.files.has(`${key.slice(9)}/tasks`));
        if (turn === this.turn) Object.assign(this, places); else this.stale = true;
        let other = false;
        const which = (one) => [...(one?.all || [])].map(([name, { id }]) => `${name}/${id}`).sort().join("/");
        for (const id of this.found.projects) for (const kind of Object.keys(KINDS)) {
          const key = `${id}/${kind}`, now = this.turn, old = this.files.get(key), one = await this.fileNames(id, kind, old, dirty, doubt);
          other ||= which(one) !== which(old);
          if (now === this.turn) this.files.set(key, one); else this.stale = true;
        }
        // A board that was read before has the paths and the IDs of that time.
        if (other) for (const file of this.cache.keys()) if (file.endsWith(".canvas")) this.cache.delete(file);
        if (this.stale) { this.doubt ||= doubt; for (const file of dirty) this.dirty.add(file); }
      } while (this.stale);
    },
    async folders() {
      const found = { projects: [], organisations: [], warnings: [] }, places = new Map(), owners = new Map(), twins = new Map(), doubts = new Map(), names = [];
      for (const [base, kind] of Object.entries(BASES)) {
        const entries = await this.entries(base), all = new Map(), project = kind === "project";
        names.push(entries.map(({ name }) => name));
        for (const entry of entries) {
          if (project ? !entry.isDirectory() : !(entry.isFile() && entry.name.endsWith(".md"))) continue;
          const name = project ? entry.name : entry.name.slice(0, -3), file = path.join(this.root, base, entry.name, project ? "project.md" : ""), key = await keyOfFile(file), warn = (text) => { doubts.set(file, key); found.warnings.push(`${project ? "" : `${base}/`}${entry.name}: ${text}`); };
          try {
            const { id, title, saved } = await this.identify(file);
            if (!id) { warn(project ? "This project has no ID. Put its ID into project.md, or move the folder out of Projects." : "This note has no organisation ID. Move it out of this folder."); continue; }
            claim(owners, `${base}/${name}`, `${base}/${id}`);
            all.set(id, [...(all.get(id) || []), { name, title, file, key, given: plain(String(saved ?? "")) === plain(name) }]);
          } catch (error) { warn(missing(error) ? "This folder has no project.md. Pencils does not use it." : error.message); }
        }
        for (const [id, same] of all) {
          if (same.length === 1) { places.set(`${base}/${id}`, `${base}/${same[0].name}`); found[`${kind}s`].push(id); continue; }
          same.sort((a, b) => (a.name < b.name ? -1 : 1));
          const text = sameText(same.map(({ name }) => name), kind, same[0].title || id);
          twins.set(`${base}/${id}`, text);
          for (const { file, key } of same) doubts.set(file, key);
          // The projects of an organisation need it, so Pencils still reads one of its two notes. It writes into neither.
          if (!project) { places.set(`${base}/${id}`, `${base}/${(same.find(({ name, given }) => given || name === id) ?? same[0]).name}`); found.organisations.push(id); }
          found.warnings.push(`${base}: ${text}`);
        }
      }
      return { places, owners, twins, doubts, found, names: JSON.stringify(names) };
    },
    // The files of one kind in a project. `all` has each name that is not an ID: a file that was read before is not read
    // again. In doubt, nobody said which files changed, so each file that changed is.
    async fileNames(project, kind, old, dirty, doubt, dir = this.projectDir(project)) {
      const [end, what] = KINDS[kind], folder = path.join(dir, kind), all = new Map(), groups = new Map(), one = { all, folded: new Map(), ids: new Map(), names: new Map(), twins: new Map(), own: new Set() };
      const names = (await this.entries(path.relative(this.root, folder))).filter((entry) => entry.isFile() && entry.name.endsWith(end)).map(({ name }) => name.slice(0, -end.length));
      let others = names.filter((name) => !OWN.test(name));
      for (let start = 0; start < others.length; start += 16) await Promise.all(others.slice(start, start + 16).map(async (name) => {
        const file = path.join(folder, name + end), before = !dirty.has(file) && old?.all.get(name), key = before && !doubt && before.written !== false ? before.key : await keyOfFile(file); // the first save of a canvas writes its ID
        const now = before && before.key === key ? { ...before, id: before.said ?? before.id, copy: false } : await this.identify(file).then((one) => ({ key, ...one }), (error) => (missing(error) ? null : { key }));
        if (now) all.set(name, now); // without one, another program gave the file a new name in this moment
      }));
      others = others.filter((name) => all.has(name));
      for (const name of others) one.folded.set(fold(name), name);
      for (const name of others) { const { id } = all.get(name); if (id) groups.set(id, [...(groups.get(id) || []), name]); }
      const owned = one.own = new Set(names.filter((name) => OWN.test(name)));
      for (const [id, files] of groups) {
        const same = owned.has(id) ? [id, ...files] : files.sort();
        // A canvas that Obsidian copied is a board of its own. The name that Pencils gave tells the board from its copies.
        const right = kind === "boards" && same.length > 1 ? same.filter((name) => owned.has(name) || plain(String(all.get(name).saved ?? "")) === plain(name)) : same;
        if (right.length > 1) { one.twins.set(id, sameText(same, what, files.map((name) => all.get(name).title).find(Boolean) || id)); continue; }
        // An ID that is in the file is stronger than one that comes only from the name.
        const sure = same.filter((name) => owned.has(name) || all.get(name).written), those = owned.has(id) ? [id] : sure.length ? sure : same, before = old?.names.get(id);
        const name = (those.includes(before) ? before : those.find((name) => boardID(name) === id) ?? those.find((name) => right.includes(name))) ?? await this.original(folder, those, all);
        if (name !== id) one.names.set(id, name);
        for (const copy of same) if (copy !== name) {
          let own = boardID(copy);
          for (let n = 2; groups.has(own) || owned.has(own); n++) own = boardID(`${copy}/${n}`); // another board has this ID, and no file has a name with "/"
          Object.assign(all.get(copy), { said: id, id: own, copy: true, since: all.get(copy).since ?? Date.now() });
          one.names.set(own, copy);
        }
      }
      for (const [name, file] of all) { if (file.id) claim(one.ids, name, file.id); if (!file.copy) file.since = undefined; }
      return one;
    },
    // No board has the name that Pencils gave, because a person gave another one. Pencils marks a copy that it writes into,
    // and its last save went into the board. Without a save after the copy, a program made "Plan 1" from "Plan", and the older file is the board.
    async original(folder, same, all) {
      if (same.length === 1) return same[0];
      const born = new Map(await Promise.all(same.map(async (name) => [name, (await fs.stat(path.join(folder, `${name}.canvas`)).catch(() => ({}))).birthtimeMs || 0])));
      return same.sort((a, b) => Boolean(all.get(a).marked) - Boolean(all.get(b).marked) || String(all.get(b).updated ?? "").localeCompare(String(all.get(a).updated ?? "")) || a.includes(b) - b.includes(a) || born.get(a) - born.get(b))[0];
    },
    // A note that a person damaged keeps its ID here, so that the error says what is wrong with it.
    async identify(file) {
      if (file.endsWith(".canvas")) {
        const name = path.basename(file, ".canvas"), { id, title = name, saved_as: saved, updated, copy: marked } = JSON.parse(await fs.readFile(file, "utf8")).pencils || {};
        return { ...boardSays(id, name), title, saved, updated, marked };
      }
      try {
        const { data: { id, title, saved_as: saved }, plain } = await this.read(file);
        return plain || typeof id !== "string" || !idPattern.test(id) ? {} : { id, title, saved };
      } catch (error) {
        if (missing(error)) throw error;
        const id = /^id: *["']?([\w-]{1,80})["']? *\r?\n/m.exec(await fs.readFile(file, "utf8"))?.[1]; // the whole line: another program can write the file now
        if (!id) throw error;
        return { id };
      }
    },
    // Another program can give a folder a new name at any time. A look at the names costs little.
    async relocate() {
      const changed = async ([file, key]) => (await keyOfFile(file)) !== key; // `doubts` has the files with a warning: a person can correct one
      if (!this.stale && ((await this.listing()) !== this.names || (await Promise.all([...this.doubts].map(changed))).includes(true))) this.stale = true;
      if (this.stale || this.locating) await this.locate();
    },
    // A file changed, and this store did not do it. It can have another name or another ID now. True: nobody knows this file yet.
    unsure(file) {
      const [base, name = "", kind, ...rest] = path.relative(this.root, file).split(path.sep);
      if (!(base in BASES)) return false;
      const owner = known(this.owners, `${base}/${base === "Projects" ? name : name.replace(/\.md$/, "")}`);
      if (base === "Organisations" || !owner || !kind || kind === "project.md") { this.stale = true; return !owner; }
      const [end] = KINDS[kind] || [], own = end && rest.length === 1 && rest[0].endsWith(end) ? rest[0].slice(0, -end.length) : null;
      if (own === null) return false;
      const one = this.files.get(`${owner.slice(9)}/${kind}`);
      if (OWN.test(own)) { this.stale ||= Boolean(one?.names.has(own) || one?.twins.has(own)); return false; } // there is, or was, a second file with this ID
      this.stale = true;
      this.dirty.add(file);
      return !one || known(one.ids, own) === undefined;
    },
    // Pencils itself made a file in this place, or gave it this name. A look that runs now is too late.
    know(address, place) {
      this.turn++;
      const [base, project, kind, name] = address.split("/");
      if (!kind) {
        const old = this.places.get(address);
        if (old) leave(this.owners, old, address);
        this.places.set(address, place);
        claim(this.owners, place, address);
        return;
      }
      const key = `${project}/${kind}`, [end] = KINDS[kind], id = name.slice(0, -end.length), now = place.split("/").pop().slice(0, -end.length);
      if (!this.files.has(key)) this.files.set(key, { all: new Map(), folded: new Map(), ids: new Map(), names: new Map(), twins: new Map(), own: new Set() });
      const one = this.files.get(key), old = one.names.get(id);
      if (old !== undefined) { one.all.delete(old); one.folded.delete(fold(old)); leave(one.ids, old, id); one.names.delete(id); }
      if (now === id) return void one.own.add(id);
      one.own.delete(id);
      one.all.set(now, { id, saved: now, written: true });
      one.folded.set(fold(now), now);
      claim(one.ids, now, id);
      one.names.set(id, now);
    },
    // The folder of a project, or the note of an organisation without its ".md".
    spot(base, id, reads = false) {
      const address = `${base}/${validId(id)}`, twins = this.twins.get(address), place = this.places.get(address);
      if (twins && !reads) throw double(twins);
      if (!place && this.owners.has(address)) throw gone(); // the name of another one
      return path.join(this.root, place ?? address);
    },
    // The name of the file of a card, a document or a board, without its end.
    nameOf(project, kind, id) {
      const one = this.files.get(`${project}/${kind}`), twins = one?.twins.get(validId(id)), name = one?.names.get(id);
      if (twins) throw double(twins);
      if (!name && (one?.ids.get(id) ?? id) !== id) throw gone(); // the name of another one
      return name ?? id;
    },
    // The address of a file on the disk. An address, and a file with no record of Pencils, stay as they are.
    address(file) {
      const [base, name = "", ...rest] = (path.isAbsolute(file) ? path.relative(this.root, file) : file).split(path.sep), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const owner = known(this.owners, `${base}/${note ? name.slice(0, -3) : name}`);
      return owner ? [note ? `${owner}.md` : owner, ...this.turned(owner.slice(9), rest, "ids")].join("/") : [base, ...(name ? [name] : []), ...rest].join("/");
    },
    // The address of a record, and its path where that is another one: a person finds the file there.
    whereabouts(file, kind) {
      const address = this.address(file), place = this.placeOf(kind === "project" ? path.posix.dirname(address) : address, true);
      return { file: address, ...((kind === "project" || place !== address) && { on_disk: place }) };
    },
    // The path of an address on the disk, from the folder of Pencils. `soon`: the one that it has after this save.
    placeOf(address, soon = false) {
      const [base, name = "", ...rest] = address.split("/"), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const key = `${base}/${note ? name.slice(0, -3) : name}`, other = soon && this.coming.get(key), place = other ? `${base}/${other}` : this.places.get(key);
      return place ? [note ? `${place}.md` : place, ...this.turned(name, rest, "names", soon)].join("/") : address;
    },
    // "tasks/Buy seeds.md" in a project becomes "tasks/t-5e6f7a8b.md" with "ids", and the other way with "names".
    turned(project, rest, way, soon) {
      const [kind, file = ""] = rest, [end] = KINDS[kind] || [];
      if (!end || rest.length !== 2 || !file.endsWith(end)) return rest;
      const name = file.slice(0, -end.length), one = this.files.get(`${project}/${kind}`), other = (soon && this.coming.get(`Projects/${project}/${kind}/${file}`)) || (one && known(one[way], name));
      return other ? [kind, other + end] : rest;
    },
    // A board on the disk names a card, a document or a picture by its path, so that Obsidian's own Canvas finds it. In
    // Pencils these are addresses. `place` and `files` say what each path was when Pencils wrote the board: a file can get
    // another name after that, and another file can get the old one. `files` has { the ID of a node: [path, ID] }, and it is
    // right while the node has this path: Obsidian changes the nodes only. True: the board had paths with names.
    // A path to another project stays as it is, or a person without access to that project could find its titles here.
    addressed(source, project = source?.pencils?.project) {
      const { place, files, project: owner = project } = source?.pencils || {}, named = typeof place === "string", own = `Projects/${project}/`, ids = new Map();
      const nodes = (Array.isArray(source?.nodes) ? source.nodes : []).filter((node) => typeof node?.file === "string"), inside = ({ file }) => named && owner === project && file.startsWith(`${place}/`) && file.slice(place.length + 1);
      if (named) { delete source.pencils.place; delete source.pencils.files; }
      for (const node of nodes) {
        const rest = inside(node), [was, id] = rest && files && Object.hasOwn(files, node.id) && Array.isArray(files[node.id]) ? files[node.id] : [];
        if (rest && was === rest && typeof id === "string") { ids.set(node, id); ids.set(rest, id); }
      }
      for (const node of nodes) {
        // A node that a person added has the name of today. Without a file of this name, it is a copy of a node from before.
        const rest = inside(node), today = rest && this.turned(project, rest.split("/"), "ids").join("/"), id = ids.get(node) ?? (today === rest ? ids.get(rest) : null);
        const address = rest ? own + (id ? path.posix.join(path.posix.dirname(rest), id + path.posix.extname(rest)) : today) : this.addressOf(node.file);
        if (address.startsWith(own)) node.file = address;
      }
      return named;
    },
    addressOf(file) {
      const own = file.replace(OURS, "");
      return own !== file || file.startsWith("Projects/p-") ? this.address(own) : file.startsWith(`${this.prefix}Projects/`) ? this.address(file.slice(this.prefix.length)) : file;
    },
    pathOf(address) { return OURS.test(address) || this.places.has(address.split("/").slice(0, 2).join("/")) ? this.prefix + this.placeOf(address, true) : address; },
    placed({ nodes = [], pencils, ...rest }, project = pencils?.project) {
      const own = `Projects/${project}`, place = this.pathOf(own), files = {};
      const list = nodes.map((node) => {
        if (typeof node.file !== "string" || !node.file.startsWith(`${own}/`)) return node;
        const file = this.pathOf(node.file);
        if (file.startsWith(`${place}/`) && path.posix.basename(file) !== path.posix.basename(node.file)) files[node.id] = [file.slice(place.length + 1), path.posix.basename(node.file, path.posix.extname(node.file))];
        return { ...node, file };
      });
      const named = Object.keys(files).length || (place !== this.prefix + own && list.some(({ file }) => file?.startsWith(`${place}/`)));
      return { nodes: list, ...rest, ...(pencils && { pencils: { ...pencils, ...(named && { place, ...(Object.keys(files).length && { files }) }) } }) };
    },
    // The same board has the same revision with each name of its files, so a new name is no change for an open page.
    boardRevision({ pencils: { sum, copy, ...pencils } = {}, ...source }) { return hash(JSON.stringify({ ...source, pencils }, null, 2) + "\n"); },
    // The name of a record now, without its end.
    present(key) { return path.posix.basename(this.placeOf(key), endOf(key)); },
    // Another record has this name in memory, or gets it at the end of this save. A card and a document of one project
    // have two names too, because a link has only the name.
    holds(key, name) {
      const [base, project, kind] = key.split("/"), own = fold(this.present(key)), end = endOf(key), wanted = fold(name), same = (one) => fold(one) === wanted;
      for (const [other, now] of this.coming) if (same(now) && other !== key && other.split("/").length === key.split("/").length && other.startsWith(kind ? `${base}/${project}/` : `${base}/`) && endOf(other) === end) return true;
      if (own === wanted) return false;
      if (kind) return Object.keys(KINDS).some((one) => KINDS[one][0] === end && this.files.get(`${project}/${one}`)?.folded.has(wanted));
      return [...this.places].some(([other, place]) => other !== key && other.startsWith(`${base}/`) && same(path.posix.basename(place)));
    },
    async taken(key, name) {
      if (this.holds(key, name)) return true;
      const [base, , kind] = key.split("/"), own = this.present(key), end = base === "Organisations" ? ".md" : endOf(key);
      if (name === own) return false;
      const folder = path.dirname(path.join(this.root, this.placeOf(key)));
      return await exists(path.join(folder, name + end)) || (!kind && (await this.entries(base)).some((entry) => entry.name !== own + end && fold(entry.name) === fold(name + end)));
    },
    // `take` gets the first free name: "Dig", "Dig 2"… It runs at once, so that no other save gets the same one.
    async freeName(key, want, take) {
      for (let n = 1; ; n++) {
        const name = n === 1 ? want : `${want} ${n}`;
        if (!this.holds(key, name) && !(await this.taken(key, name)) && !this.holds(key, name)) { take(name); return name; }
      }
    },
    // The path of a record that comes from Trash. Another file can have its name now.
    async freePlace(key, want) {
      const place = (name) => path.posix.join(path.posix.dirname(this.placeOf(key)), name + endOf(key));
      return path.join(this.root, place(await this.freeName(key, want, (name) => this.know(key, place(name)))));
    },
    // The file is there now. A look at the names between freePlace() and this moment did not find it, and forgot the name.
    arrived(key, place) {
      this.know(key, path.relative(this.root, place).split(path.sep).join("/"));
    },
    // Another device or program changed the file while this save made its new text.
    still(file, now, was) {
      const bare = (text) => text?.replace(/^\uFEFF/, ""); // `raw` of a record has no byte order mark
      if (bare(now) === bare(was)) return;
      this.journal.missed(file);
      throw new Problem(409, "This file changed before the save was complete. Pencils keeps your change, so that you can check it.");
    },
    // Gives a file its new text in place of `was`. An app writes it in place, so a look at the names in that moment saw a part of it, with no ID.
    async replace(temporary, file, was) {
      const address = this.address(file), key = recordOf(address), place = path.relative(this.root, file).split(path.sep).join("/");
      const sure = async () => this.saving?.touch(); // after a long sleep, another program can have saved this file
      const still = (now) => this.still(file, now, was); // Sync waits for no lock, so it can write the file up to the last moment
      await sure();
      // shortcut: a server has no step that checks and writes, so Sync has less than a millisecond between the two.
      try {
        if (this.saving && !this.adapter && was !== null) still(await fs.readFile(file, "utf8"));
        await fs.rename(temporary, file, sure, still); // an app first reads the new text
      } catch (error) { if (error.code === "ENOENT") still(); throw error; } // Sync deleted the file
      if (!this.adapter || !key) return;
      this.turn++; // a look that runs now starts again
      if (this.placeOf(address) === place) return;
      this.know(key, key.startsWith("Projects/") && !endOf(key) ? path.posix.dirname(place) : key.startsWith("Organisations/") ? place.slice(0, -3) : place);
      this.stale = true;
      this.dirty.add(file);
    },
    // The file and the properties that a save writes. A new record gets its name here. Another one gets it at the end of
    // the save (settleNames), because the journal permits no write after a move.
    async named(file, data, existing) {
      const key = recordOf(this.address(file));
      if (!key || existing?.plain || typeof data.title !== "string") return { file, data };
      const id = idOf(key), present = this.present(key), want = wantedName(data), { saved_as: saved, ...old } = existing?.data || {};
      if (this.coming.get(key) === id) return { file, data: { ...data, saved_as: undefined } }; // the way back
      if (!existing) {
        if (present !== id) return { file, data };
        if (!this.givesNames) return { file, data: { ...data, saved_as: id } };
        const place = await this.freePlace(key, want);
        return { file: { Projects: path.join(place, "project.md"), Organisations: `${place}.md` }[path.posix.dirname(key)] ?? place, data: { ...data, saved_as: this.present(key) }, arrived: () => this.arrived(key, place) };
      }
      const soon = this.coming.get(key), { active } = this.journal;
      if (!(soon || this.gaveName(key, saved)) || !this.givesNames || !active || active.closing || this.journal.foreign(active) || (this.renaming && !soon)) return { file, data: { ...data, saved_as: saved } };
      const same = data.title === old.title && (data.key ?? null) === (old.key ?? null);
      let name = soon;
      if (!soon || !(await this.fits(key, soon, data, same))) {
        this.coming.delete(key);
        name = await this.fits(key, present, data, same) ? present : await this.freeName(key, want, (name) => this.coming.set(key, name));
      }
      return { file, data: { ...data, saved_as: name } };
    },
    // Pencils gave the present name, and no person changed it after that.
    gaveName(key, saved) {
      const present = this.present(key);
      return typeof saved === "string" && ((present === idOf(key) && OWN.test(present)) || fold(present) === fold(saved)) && !this.copied(key);
    },
    // A copy of a board has its name from a person, and still has the ID and `saved_as` of the first one.
    copied(key) { const [, project, kind] = key.split("/"); return Boolean(kind && this.files.get(`${project}/${kind}`)?.all.get(this.present(key))?.copy); },
    // The copies of a board that still have its ID in the file. Two folders of one project: nobody writes into them.
    copies() {
      return [...this.files].filter(([key]) => key.endsWith("/boards") && this.places.has(`Projects/${key.split("/")[0]}`)).flatMap(([key, { all }]) => [...all].filter(([, { copy, written }]) => copy && written)
        .map(([name, { id, said, since }]) => ({ file: path.join(this.projectDir(key.split("/")[0]), "boards", `${name}.canvas`), id, said, first: `Projects/${key}/${said}.canvas`, rested: Date.now() - since >= this.copyRest })));
    },
    // `gone`: the address of a board that a person deletes now. This copy or its copies do not wait, or Trash and the folder have one ID.
    async ownIDs(gone) {
      for (const { file, id, first, rested } of this.copies()) if (rested || [first, this.address(file)].includes(gone)) await this.repath(file, { id }).catch((error) => { if (!(error.status < 500 || missing(error) || damaged(error))) throw error; });
    },
    // "Dig 2" is right for the title "Dig" while it has this title, also if the other "Dig" is gone. `same`: the record has the
    // title and the key that it had. Then a card also keeps a name with only the title, and `old` changes that one.
    async fits(key, name, data, same, old = false) {
      const want = wantedName(data), first = readableName(data.title);
      return fold(name) === fold(want) || (numbered(name, want) && (same || await this.taken(key, want))) || (same && !old && (fold(name) === fold(first) || numbered(name, first)));
    },
    // The files that do not have the name of their title, of one project ("Projects/p-1a2b3c4d") or of all: a program or
    // another device changed the title. `old`: also those from before F0.24-94 and the cards from before F0.25-23. `back`: all get
    // the ID as the name again, for an older version of Pencils. `only`: says if a file can have a new name now. `most`: at most so many files.
    async misnamed({ within = "", old = false, back = false, only = () => true, most = Infinity } = {}) {
      const list = [], look = async (key, one) => {
        if (this.twins.has(key) || list.length >= most) return;
        const { title, saved_as: saved } = one, id = idOf(key), present = this.present(key), want = wantedName(one), own = back ? present !== id && boardID(present) !== id : this.gaveName(key, saved) || (old && present === id && typeof saved !== "string" && !this.copied(key));
        if (!own || (!back && await this.fits(key, present, one, true, old)) || !(await only(key))) return;
        let to = id;
        if (back) this.coming.set(key, id); else to = await this.freeName(key, want, (name) => this.coming.set(key, name));
        list.push({ key, title, from: present, to });
      };
      if (!within || within === "Organisations") for (const one of (await this.listOrganisations()).organisations) await look(`Organisations/${one.id}`, one);
      for (const project of (await this.list()).projects) if (!within || within === `Projects/${project.id}`) {
        for (const kind of Object.keys(KINDS)) for (const one of (await this.children(project.id, kind, { summaries: true, shared: true })).items) await look(`Projects/${project.id}/${kind}/${one.id}${KINDS[kind][0]}`, one);
        await look(`Projects/${project.id}`, project);
      }
      return list;
    },
    // What `giveNames` does, with no change of a file: [{ key, title, from, to }].
    namePlan(options) {
      const next = this.queue.then(async () => {
        await this.init();
        await this.relocate();
        try { return await this.misnamed(options); } finally { this.coming.clear(); }
      });
      this.queue = next.catch(() => {});
      return next;
    },
    // Gives these files their names, a project at a time: a stop leaves each project with all its old names or all its new
    // ones. A big project needs more than one save, because the journal writes its whole record at each step.
    async giveNames(options) {
      const done = [], groups = new Set((await this.namePlan(options)).map(({ key }) => (key.startsWith("Projects/") ? key.split("/").slice(0, 2).join("/") : "Organisations")));
      for (const within of groups) for (let more = true; more;) done.push(...await this.mutate(async () => {
        const list = await this.misnamed({ ...options, within, most: AT_ONCE });
        more = list.length === AT_ONCE;
        for (const { key, to } of list) {
          const file = path.join(this.root, this.placeOf(key), /^Projects\/[^/]+$/.test(key) ? "project.md" : "") + (key.startsWith("Organisations/") ? ".md" : "");
          if (file.endsWith(".canvas")) { await this.repath(file, { saved: options?.back ? undefined : to }); continue; }
          const record = await this.read(file);
          await this.write(file, record.data, record.body, record);
        }
        return list;
      }));
      return done;
    },
    // A link to a file that gets another name follows it: "[[Brief]]", "[[../tasks/Dig#Plan|the plan]]" and "[the brief](Brief.md)".
    // `from` is the address of the file with this text.
    relinked(text, from) { return this.coming.size ? relink(text, (target) => this.linked(target, from)) : text; },
    linked(target, from) {
      const end = /\.(?:md|canvas)$/i.exec(target)?.[0] ?? "", file = end ? target : `${target}.md`, parts = file.split("/"), short = (name) => (end ? name : name.slice(0, -3)), [, project] = from.split("/");
      if (parts.length > 1) {
        const here = this.placeOf(from).split("/").slice(0, -1);
        // The path starts at the vault, at the project or at the folder of this file.
        for (const start of [[], here.slice(0, 2), here]) {
          const whole = path.posix.join(...start, file).replace(/^\//, ""), old = !start.length && whole.startsWith(this.prefix) ? whole.slice(this.prefix.length) : whole, now = this.placeOf(this.address(old), true);
          if (!old.startsWith("Projects/") || now === old) continue;
          const [was, is] = [old, now].map((one) => one.split("/").reverse());
          return short(parts.reverse().map((part, i) => (is[i] !== was[i] && part === was[i] ? is[i] : part)).reverse().join("/"));
        }
        return null;
      }
      const name = fold(file.slice(0, -(end || ".md").length));
      for (const [key, now] of this.coming) if (key.startsWith(`Projects/${project}/`) && endOf(key) === (end.toLowerCase() || ".md") && fold(this.present(key)) === name) {
        // A person can give a card and a document one name. In the app the link opens the document.
        if (key.split("/")[2] !== "tasks" || !this.files.get(`${project}/documents`)?.folded.has(name)) return now + end;
      }
      return null;
    },
    // The end of a save: first the links and the boards get the new names, and then the files. A stop takes all of it back.
    async settleNames() {
      for (const key of this.coming.keys()) if (!(await exists(path.join(this.root, this.placeOf(this.baseFile(key)))))) this.coming.delete(key); // deleted in this save
      // Each copy of a board gets its own ID in the file, or a later start and another device could take it for the first one.
      if (this.givesNames && !this.adapter) await this.ownIDs(); // the plugin first looks if Sync brought an old file back (tidy)
      if (!this.coming.size) return;
      const projects = new Set([...this.coming.keys()].filter((key) => key.startsWith("Projects/")).map((key) => key.split("/")[1]));
      const old = [...this.coming.keys()].map((key) => JSON.stringify(this.placeOf(key)).slice(1, -1) + (key.split("/").length === 2 ? "/" : ""));
      this.renaming = true;
      for (const project of projects) {
        const records = (await Promise.all(["tasks", "documents"].map((kind) => this.children(project, kind, { shared: true })))).flatMap(({ items }) => items);
        for (const { body, file: address } of [...records, { file: `Projects/${project}/project.md`, body: "[[" }]) if (/\[\[|\]\(/.test(body)) {
          const file = path.join(this.root, this.placeOf(address)), record = await this.read(file), now = this.relinked(record.body, address);
          if (now !== record.body) await this.write(file, record.data, now, record);
        }
      }
      for (const project of this.adapter ? new Set([...this.found.projects, ...projects]) : projects) await this.repathAll(this.placeOf(`Projects/${project}`), old);
      // The files go before the folder that they are in, and a file whose name another one gets goes before that one.
      const taken = new Set([...this.coming].map(([key, name]) => path.posix.join(path.posix.dirname(this.placeOf(key)), name + endOf(key)))), wanted = (key) => taken.has(this.placeOf(key));
      for (const key of [...this.coming.keys()].sort((a, b) => b.split("/").length - a.split("/").length || wanted(b) - wanted(a))) await this.rename(key, this.coming.get(key));
    },
    // The file or the folder of a record in `coming`.
    baseFile(key) { return key.startsWith("Organisations/") ? `${key}.md` : key; },
    async rename(key, name) {
      const address = this.baseFile(key), end = path.posix.extname(address), from = path.join(this.root, this.placeOf(address)), to = path.join(path.dirname(from), name + end);
      this.renames++; // a read of the whole project starts again (store.js)
      try {
        await this.journal.move(from, to);
        this.coming.delete(key);
        this.know(key, path.posix.join(path.posix.dirname(this.placeOf(key)), name + endOf(key)));
        this.moved(from, to);
      } finally { this.renames++; }
      const file = key.startsWith("Projects/") && !end ? path.join(to, "project.md") : to;
      this.changed(file, this.public(await this.read(file), file));
    },
    // What this store knows of a file or a folder stays with it.
    moved(from, to) {
      const follow = (file) => (file === from || file.startsWith(from + path.sep) ? to + file.slice(from.length) : null);
      for (const kept of [this.cache, this.recentWrites]) for (const [file, value] of [...kept]) if (follow(file)) { kept.delete(file); kept.set(follow(file), value); }
      if (path.extname(from)) this.recentWrites.set(from, { gone: true }); else this.shifts = [...this.shifts.slice(-9), { from, to, at: Date.now() }];
      this.rewatch(follow);
    },
    // The name that Pencils gave, in a file that gets another one with its next move.
    async resave(file, name) {
      if (file.endsWith(".canvas")) return this.repath(file, { saved: name });
      const text = await fs.readFile(file, "utf8");
      await this.swap(file, text.replace(/^saved_as: .*$/m, () => `saved_as: ${JSON.stringify(name)}`), text);
    },
    // The boards in the folder of a project: those with one of these paths, or all.
    async repathAll(folder, old = [""], place) {
      for (const entry of await this.entries(folder, "boards")) if (entry.isFile() && entry.name.endsWith(".canvas")) {
        const file = path.join(this.root, folder, "boards", entry.name), text = await fs.readFile(file, "utf8");
        if (old.some((one) => text.includes(one))) await this.repath(file, { place }).catch((error) => { if (!damaged(error)) throw error; }); // a damaged board stays as it is
      }
    },
    // Writes the present paths into a board. Nothing else in it changes, so it makes no version and no undo step. `place` is
    // the folder that its project had, for a canvas that does not say it. `id`: the own ID of a copy.
    async repath(file, { place, id, ...saved } = {}) {
      const text = await fs.readFile(file, "utf8"), source = JSON.parse(text), [base, at] = this.address(file).split("/"), project = source.pencils?.project ?? (base === "Projects" ? at : place?.project);
      let other = !source.pencils; // a change that an open page of this board must know
      if (!source.pencils && place) source.nodes = source.nodes.map((node) => (node.file?.startsWith(`${place.old}/`) ? { ...node, file: `Projects/${project}/${this.turned(project, node.file.slice(place.old.length + 1).split("/"), "ids").join("/")}` } : node));
      this.addressed(source, project);
      // In an app there is one person, who can read each project. So there a path to another project follows too.
      if (this.adapter) for (const node of source.nodes || []) if (typeof node?.file === "string" && !node.file.startsWith(`Projects/${project}/`)) {
        const address = this.addressOf(node.file);
        if (this.places.has(address.split("/").slice(0, 2).join("/")) && node.file !== this.pathOf(address)) { node.file = this.pathOf(address); other = true; }
      }
      if ("saved" in saved && source.pencils) source.pencils.saved_as = saved.saved;
      if (source.pencils) source.pencils.copy = (!id && this.copied(this.address(file))) || undefined; // as `write` does
      if (id && source.pencils) { source.pencils.id = id; other = true; }
      const now = this.repathed(source, text, project);
      if (now === text) return;
      await this.swap(file, now, text);
      if (other && base === "Projects") this.changed(file);
    },
    // Pencils writes two spaces, and Obsidian's Canvas a tab.
    repathed(source, text, project) { return JSON.stringify(this.placed(source, project), null, source.pencils ? 2 : "\t") + (source.pencils ? "\n" : ""); },
    // Puts a new text into a file, as one step of the save. `before` is the text that it came from, or null for no file:
    // a person can write in Obsidian at the same moment.
    async swap(file, text, before) {
      const temporary = this.temporary(file);
      try {
        const handle = await fs.open(temporary, "wx");
        try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
        await this.journal.stage(file, text, temporary);
        this.still(file, await fs.readFile(file, "utf8").catch((error) => { if (missing(error)) return null; throw error; }), before);
        this.recentWrites.set(file, { hash: hash(text) });
        await this.replace(temporary, file, before);
        this.cache.delete(file);
      } finally { await this.journal.drop(temporary); }
    },
  });
}
