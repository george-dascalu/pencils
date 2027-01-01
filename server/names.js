// A project is a folder in Projects, an organisation is a note in Organisations, and a card, a document and a board are
// files in the folder of their project. A person can give each of them any name, because the ID is in the file (F0.24-76).
// The rest of Pencils knows a file by its address, which has the ID in place of each name:
// "Projects/p-1a2b3c4d/tasks/t-5e6f7a8b.md". So history, an open page, a board and a link stay right when a name changes.
// This module has the two directions, and it is the only one that knows the names on the disk.
import fs from "node:fs/promises";
import path from "node:path";
import { Problem } from "./problem.js";
import { hash, idPattern, validId } from "./values.js";

const BASES = { Projects: "project", Organisations: "organisation" };
export const KINDS = { tasks: [".md", "card"], documents: [".md", "document"], boards: [".canvas", "board"] };
const OWN = /^[tdb]-[\w-]+$/; // an ID as the name: the file is not read to find its ID
const OURS = /^(?:.*\/)?(?=Projects\/p-[\w-]+\/(?:tasks|documents|boards|attachments)\/)/; // what stands before an address in a board
const missing = (error) => error.code === "ENOENT" || error.status === 404;
const plain = (name) => name.normalize("NFC");
export const boardID = (name) => (idPattern.test(name) ? name : `b-${hash(name).slice(0, 16)}`); // of a canvas that Pencils did not write
const gone = () => new Problem(404, "This file no longer exists. Refresh the workspace.");
const sameText = (names, what, title) => {
  const list = names.map((name) => `"${name}"`);
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1)} are the same ${what} (${title}). Pencils changes neither. Remove one of them, or move it out of this folder.`;
};

export function installNames(Store) {
  Object.assign(Store.prototype, {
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
        Object.assign(this, { stale: false, dirty: new Set() });
        const places = await this.folders();
        if (turn === this.turn) Object.assign(this, places); else this.stale = true;
        let moved = false;
        for (const id of this.found.projects) for (const kind of Object.keys(KINDS)) {
          const key = `${id}/${kind}`, now = this.turn, old = this.files.get(key), one = await this.fileNames(id, kind, old, dirty);
          moved ||= [...one.all.keys()].join("/") !== [...(old?.all.keys() || [])].join("/");
          if (now === this.turn) this.files.set(key, one); else this.stale = true;
        }
        // A board that was read before has the paths of files that had no ID then.
        if (moved) for (const file of this.cache.keys()) if (file.endsWith(".canvas")) this.cache.delete(file);
        if (this.stale) for (const file of dirty) this.dirty.add(file);
      } while (this.stale);
    },
    async folders() {
      const found = { projects: [], organisations: [], warnings: [] }, places = new Map(), owners = new Map(), twins = new Map(), names = [];
      for (const [base, kind] of Object.entries(BASES)) {
        const entries = await this.entries(base), all = new Map(), project = kind === "project";
        names.push(entries.map(({ name }) => name));
        for (const entry of entries) {
          if (project ? !entry.isDirectory() : !(entry.isFile() && entry.name.endsWith(".md"))) continue;
          const name = project ? entry.name : entry.name.slice(0, -3), file = path.join(this.root, base, entry.name, project ? "project.md" : ""), warn = (text) => found.warnings.push(`${project ? "" : `${base}/`}${entry.name}: ${text}`);
          try {
            const { id, title } = await this.identify(file);
            if (!id) { warn(project ? "This project has no ID. Put its ID into project.md, or move the folder out of Projects." : "This note has no organisation ID. Move it out of this folder."); continue; }
            owners.set(`${base}/${plain(name)}`, `${base}/${id}`);
            all.set(id, [...(all.get(id) || []), { name, title }]);
          } catch (error) { warn(missing(error) ? "This folder has no project.md. Pencils does not use it." : error.message); }
        }
        for (const [id, same] of all) {
          if (same.length === 1) { places.set(`${base}/${id}`, `${base}/${same[0].name}`); found[`${kind}s`].push(id); continue; }
          const text = sameText(same.map(({ name }) => name), kind, same[0].title || id);
          twins.set(`${base}/${id}`, text);
          found.warnings.push(`${base}: ${text}`);
        }
      }
      return { places, owners, twins, found, names: JSON.stringify(names) };
    },
    // The files of one kind in a project. `all` has each name that is not an ID: a file that was read before is not read again.
    async fileNames(project, kind, old, dirty) {
      const [end, what] = KINDS[kind], folder = path.join(this.projectDir(project), kind), all = new Map(), groups = new Map(), one = { all, ids: new Map(), names: new Map(), copies: new Map(), twins: new Map() };
      const names = (await this.entries(path.relative(this.root, folder))).filter((entry) => entry.isFile() && entry.name.endsWith(end)).map(({ name }) => name.slice(0, -end.length));
      const others = names.filter((name) => !OWN.test(name));
      for (let start = 0; start < others.length; start += 16) await Promise.all(others.slice(start, start + 16).map(async (name) => {
        const file = path.join(folder, name + end), before = !dirty.has(file) && old?.all.get(name);
        all.set(name, before || await this.identify(file).catch(() => ({})));
      }));
      for (const name of others) { const { id } = all.get(name); if (id) groups.set(id, [...(groups.get(id) || []), name]); }
      const owned = new Set(names.filter((name) => OWN.test(name)));
      for (const [id, files] of groups) {
        for (const name of files) one.ids.set(plain(name), id);
        const same = owned.has(id) ? [id, ...files] : files;
        // The name that Pencils gave tells the file from a copy of it.
        const given = same.filter((name) => name === id || plain(String(all.get(name).saved ?? "")) === plain(name));
        const name = given.length === 1 ? given[0] : same.find((name) => kind === "boards" && boardID(name) === id) ?? same[0];
        if (name !== id) one.names.set(id, name);
        if (same.length === 1) continue;
        if (given.length > 1 || (given.length < 1 && kind !== "boards")) { one.twins.set(id, sameText(same, what, files.map((name) => all.get(name).title).find(Boolean) || id)); continue; }
        for (const copy of same) if (copy !== name) {
          one.ids.delete(plain(copy));
          if (kind === "boards") { one.ids.set(plain(copy), boardID(copy)); one.names.set(boardID(copy), copy); all.get(copy).id = boardID(copy); } // a board of its own
          else one.copies.set(copy, `This is a copy of "${name}". Pencils does not use it. Remove it, or move it out of this folder.`);
        }
      }
      return one;
    },
    // A note that a person damaged keeps its ID here, so that the error says what is wrong with it.
    async identify(file) {
      if (file.endsWith(".canvas")) {
        const name = path.basename(file, ".canvas"), { id, title = name, saved_as: saved } = JSON.parse(await fs.readFile(file, "utf8")).pencils || {};
        return { id: typeof id === "string" && idPattern.test(id) ? id : boardID(name), title, saved };
      }
      try {
        const { data: { id, title, saved_as: saved }, plain } = await this.read(file);
        return plain || typeof id !== "string" || !idPattern.test(id) ? {} : { id, title, saved };
      } catch (error) {
        if (missing(error)) throw error;
        const id = /^id: *["']?([\w-]{1,80})["']? *\r?$/m.exec(await fs.readFile(file, "utf8"))?.[1];
        if (!id) throw error;
        return { id };
      }
    },
    // Another program can give a folder a new name at any time. A look at the names costs little.
    async relocate() {
      if (!this.stale && (this.found.warnings.length || (await this.listing()) !== this.names)) this.stale = true;
      if (this.stale) await this.locate();
    },
    // A file changed, and this store did not do it. It can have another name or another ID now. True: nobody knows this file yet.
    unsure(file) {
      const [base, name = "", kind, ...rest] = path.relative(this.root, file).split(path.sep);
      if (!(base in BASES)) return false;
      const owner = this.owners.get(`${base}/${plain(base === "Projects" ? name : name.replace(/\.md$/, ""))}`);
      if (base === "Organisations" || !owner || !kind || kind === "project.md") { this.stale = true; return !owner; }
      const [end] = KINDS[kind] || [], own = end && rest.length === 1 && rest[0].endsWith(end) ? rest[0].slice(0, -end.length) : null;
      if (own === null || OWN.test(own)) return false;
      this.stale = true;
      this.dirty.add(file);
      return !this.files.get(`${owner.slice(9)}/${kind}`)?.ids.has(plain(own));
    },
    // Pencils itself made a file in this place, or gave it this name. A look that runs now is too late.
    know(address, place) {
      this.turn++;
      const [base, project, kind, name] = address.split("/");
      if (!kind) {
        const old = this.places.get(address);
        if (old) this.owners.delete(plain(old));
        this.places.set(address, place);
        this.owners.set(plain(place), address);
        return;
      }
      const key = `${project}/${kind}`, [end] = KINDS[kind], id = name.slice(0, -end.length), now = place.split("/").pop().slice(0, -end.length);
      if (!this.files.has(key)) this.files.set(key, { all: new Map(), ids: new Map(), names: new Map(), copies: new Map(), twins: new Map() });
      const one = this.files.get(key), old = one.names.get(id);
      if (old !== undefined) { one.all.delete(old); one.ids.delete(plain(old)); one.names.delete(id); }
      if (now === id) return;
      one.all.set(now, { id, saved: now });
      one.ids.set(plain(now), id);
      one.names.set(id, now);
    },
    // The folder of a project, or the note of an organisation without its ".md".
    spot(base, id) {
      const address = `${base}/${validId(id)}`, twins = this.twins.get(address), place = this.places.get(address);
      if (twins) throw new Problem(409, twins);
      if (!place && this.owners.has(address)) throw gone(); // the name of another one
      return path.join(this.root, place ?? address);
    },
    // The name of the file of a card, a document or a board, without its end.
    nameOf(project, kind, id) {
      const one = this.files.get(`${project}/${kind}`), twins = one?.twins.get(validId(id)), name = one?.names.get(id);
      if (twins) throw new Problem(409, twins);
      if (!name && one?.ids.has(id)) throw gone();
      return name ?? id;
    },
    // The address of a file on the disk. An address, and a file with no record of Pencils, stay as they are.
    address(file) {
      const [base, name = "", ...rest] = (path.isAbsolute(file) ? path.relative(this.root, file) : file).split(path.sep), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const owner = this.owners.get(`${base}/${plain(note ? name.slice(0, -3) : name)}`);
      return owner ? [note ? `${owner}.md` : owner, ...this.turned(owner.slice(9), rest, "ids")].join("/") : [base, ...(name ? [name] : []), ...rest].join("/");
    },
    // The address of a record, and its path where that is another one: a person finds the file there.
    whereabouts(file, kind) {
      const address = this.address(file), place = path.relative(this.root, kind === "project" ? path.dirname(file) : file).split(path.sep).join("/");
      return { file: address, ...((kind === "project" || place !== address) && { place }) };
    },
    // The path of an address on the disk, from the folder of Pencils.
    placeOf(address) {
      const [base, name = "", ...rest] = address.split("/"), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const place = this.places.get(`${base}/${note ? name.slice(0, -3) : name}`);
      return place ? [note ? `${place}.md` : place, ...this.turned(name, rest, "names")].join("/") : address;
    },
    // "tasks/Buy seeds.md" in a project becomes "tasks/t-5e6f7a8b.md" with "ids", and the other way with "names".
    turned(project, rest, way) {
      const [kind, file = ""] = rest, [end] = KINDS[kind] || [];
      if (!end || rest.length !== 2 || !file.endsWith(end)) return rest;
      const name = file.slice(0, -end.length), other = this.files.get(`${project}/${kind}`)?.[way].get(way === "ids" ? plain(name) : name);
      return other ? [kind, other + end] : rest;
    },
    // A board on the disk names a card, a document or a picture by its path, so that Obsidian's own Canvas finds it. In
    // Pencils these are addresses. `place` and `files` say what each path was when Pencils wrote the board: a file can get
    // another name after that, and another file can get the old one. True: the board had paths with names.
    addressed(source, project) {
      const { place, files, project: owner = project } = source?.pencils || {}, named = typeof place === "string";
      if (named) { delete source.pencils.place; delete source.pencils.files; }
      for (const node of Array.isArray(source?.nodes) ? source.nodes : []) if (typeof node?.file === "string") {
        if (!named || !node.file.startsWith(`${place}/`)) { node.file = this.addressOf(node.file); continue; }
        const rest = node.file.slice(place.length + 1), id = files && Object.hasOwn(files, rest) && files[rest];
        node.file = `Projects/${owner}/${typeof id === "string" ? path.posix.join(path.posix.dirname(rest), id + path.posix.extname(rest)) : this.turned(owner, rest.split("/"), "ids").join("/")}`;
      }
      return named;
    },
    addressOf(file) {
      const own = file.replace(OURS, "");
      return own !== file || file.startsWith("Projects/p-") ? this.address(own) : file.startsWith(`${this.prefix}Projects/`) ? this.address(file.slice(this.prefix.length)) : file;
    },
    pathOf(address) { return OURS.test(address) || this.places.has(address.split("/").slice(0, 2).join("/")) ? this.prefix + this.placeOf(address) : address; },
    placed({ nodes = [], pencils, ...rest }) {
      const own = `Projects/${pencils?.project}`, place = this.pathOf(own), files = {};
      const list = nodes.map((node) => {
        if (typeof node.file !== "string") return node;
        const file = this.pathOf(node.file);
        if (file.startsWith(`${place}/`) && path.posix.basename(file) !== path.posix.basename(node.file)) files[file.slice(place.length + 1)] = path.posix.basename(node.file, path.posix.extname(node.file));
        return { ...node, file };
      });
      const named = Object.keys(files).length || (place !== this.prefix + own && list.some(({ file }) => file?.startsWith(`${place}/`)));
      return { nodes: list, ...rest, ...(pencils && { pencils: { ...pencils, ...(named && { place, ...(Object.keys(files).length && { files }) }) } }) };
    },
    // The same board has the same revision with each name of its files, so a new name is no change for an open page.
    boardRevision({ pencils: { sum, ...pencils } = {}, ...source }) { return hash(JSON.stringify({ ...source, pencils }, null, 2) + "\n"); },
    // Writes the present paths into a board. Nothing else in it changes, so it makes no version and no undo step.
    async repath(file) {
      const text = await fs.readFile(file, "utf8"), source = JSON.parse(text);
      this.addressed(source, this.address(file).split("/")[1]);
      const now = this.repathed(source, text);
      if (now !== text) await this.swap(file, now);
    },
    // Pencils writes two spaces, and Obsidian's Canvas a tab.
    repathed(source) { return JSON.stringify(this.placed(source), null, source.pencils ? 2 : "\t") + (source.pencils ? "\n" : ""); },
    // Puts a new text into a file that exists, as one step of the save.
    async swap(file, text) {
      const temporary = this.temporary(file);
      try {
        const handle = await fs.open(temporary, "wx");
        try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
        await this.journal.stage(file, text, temporary);
        this.recentWrites.set(file, { hash: hash(text) });
        await fs.rename(temporary, file);
        this.cache.delete(file);
      } finally { await this.journal.drop(temporary); }
    },
  });
}
