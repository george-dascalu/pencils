// A project is a folder in Projects and an organisation is a note in Organisations. A person can give each of them any
// name, because the ID is in the note (F0.24-76). The rest of Pencils knows a file by its address, which has the ID in
// place of that name: "Projects/p-1a2b3c4d/tasks/…". So history, an open page, a board and a link stay right when the
// name changes. This module has the two directions, and it is the only one that knows the names on the disk.
import fs from "node:fs/promises";
import path from "node:path";
import { Problem } from "./problem.js";
import { idPattern, validId } from "./values.js";

const BASES = { Projects: "project", Organisations: "organisation" };
const missing = (error) => error.code === "ENOENT" || error.status === 404;

export function installNames(Store) {
  Object.assign(Store.prototype, {
    prefix: "", // what stands before "Projects/" in the boards: an app such as Obsidian can have Pencils in a folder
    async entries(base) {
      const dir = path.join(this.root, base);
      await this.safe(dir);
      const all = await fs.readdir(dir, { withFileTypes: true }).catch((error) => { if (missing(error)) return []; throw error; });
      return all.filter((entry) => !entry.name.startsWith("."));
    },
    async listing() {
      return JSON.stringify(await Promise.all(Object.keys(BASES).map(async (base) => (await this.entries(base)).map(({ name }) => name))));
    },
    // Reads which folder and which note has which ID. A later call, or a new name that Pencils gives, makes an earlier answer old.
    async locate() {
      const turn = ++this.turn, found = { projects: [], organisations: [], warnings: [] }, places = new Map(), owners = new Map(), twins = new Map(), names = [];
      this.stale = false;
      for (const [base, kind] of Object.entries(BASES)) {
        const entries = await this.entries(base), all = new Map();
        names.push(entries.map(({ name }) => name));
        for (const entry of entries) {
          const project = kind === "project";
          if (project ? !entry.isDirectory() : !(entry.isFile() && entry.name.endsWith(".md"))) continue;
          const name = project ? entry.name : entry.name.slice(0, -3), file = path.join(this.root, base, entry.name, project ? "project.md" : ""), warn = (text) => found.warnings.push(`${project ? "" : `${base}/`}${entry.name}: ${text}`);
          try {
            const { id, title } = await this.identify(file);
            if (!id) { warn(project ? "This project has no ID. Put its ID into project.md, or move the folder out of Projects." : "This note has no organisation ID. Move it out of this folder."); continue; }
            owners.set(`${base}/${name.normalize("NFC")}`, `${base}/${id}`);
            all.set(id, [...(all.get(id) || []), { name, title }]);
          } catch (error) { warn(missing(error) ? "This folder has no project.md. Pencils does not use it." : error.message); }
        }
        for (const [id, same] of all) {
          if (same.length === 1) { places.set(`${base}/${id}`, `${base}/${same[0].name}`); found[`${kind}s`].push(id); continue; }
          const list = same.map(({ name }) => `"${name}"`), text = `${list.slice(0, -1).join(", ")} and ${list.at(-1)} are the same ${kind} (${same[0].title || id}). Pencils changes neither. Remove one of them, or move it out of this folder.`;
          twins.set(`${base}/${id}`, text);
          found.warnings.push(`${base}: ${text}`);
        }
      }
      if (turn === this.turn) Object.assign(this, { places, owners, twins, found, names: JSON.stringify(names) });
    },
    // A note that a person damaged keeps its ID here, so that the error says what is wrong with it.
    async identify(file) {
      try {
        const { data, plain } = await this.read(file);
        return plain || typeof data.id !== "string" || !idPattern.test(data.id) ? {} : data;
      } catch (error) {
        if (missing(error)) throw error;
        const id = /^id: *["']?([\w-]{1,80})["']? *\r?$/m.exec(await fs.readFile(file, "utf8"))?.[1];
        if (!id) throw error;
        return { id };
      }
    },
    // Another program can give a folder a new name at any time. A look at the names costs little.
    async relocate() {
      if (this.stale || this.found.warnings.length || (await this.listing()) !== this.names) await this.locate();
    },
    // Pencils itself made a project or an organisation in this place, or gave it this name. A look that runs now is too late.
    know(address, place) {
      this.turn++;
      const old = this.places.get(address);
      if (old) this.owners.delete(old.normalize("NFC"));
      this.places.set(address, place);
      this.owners.set(place.normalize("NFC"), address);
    },
    // The folder of a project, or the note of an organisation without its ".md".
    spot(base, id) {
      const address = `${base}/${validId(id)}`, twins = this.twins.get(address), place = this.places.get(address);
      if (twins) throw new Problem(409, twins);
      if (!place && this.owners.has(address)) throw new Problem(404, "This file no longer exists. Refresh the workspace."); // the name of another one
      return path.join(this.root, place ?? address);
    },
    // The address of a file on the disk. An address, and a file with no record of Pencils, stay as they are.
    address(file) {
      const [base, name = "", ...rest] = (path.isAbsolute(file) ? path.relative(this.root, file) : file).split(path.sep), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const owner = this.owners.get(`${base}/${(note ? name.slice(0, -3) : name).normalize("NFC")}`);
      return owner ? [note ? `${owner}.md` : owner, ...rest].join("/") : [base, ...(name ? [name] : []), ...rest].join("/");
    },
    // The path of an address on the disk, from the folder of Pencils.
    placeOf(address) {
      const [base, name = "", ...rest] = address.split("/"), note = base === "Organisations" && !rest.length && name.endsWith(".md");
      const place = this.places.get(`${base}/${note ? name.slice(0, -3) : name}`);
      return place ? [note ? `${place}.md` : place, ...rest].join("/") : address;
    },
    // A board on the disk names a card, a document or a picture by its path, so that Obsidian's own Canvas finds it. In
    // Pencils these are addresses. `place` is the path that the project had when Pencils wrote the board: a person can
    // give the folder another name after that, and no other program corrects the board.
    addressed(source, project) {
      const { place } = source?.pencils || {};
      if (place !== undefined) delete source.pencils.place;
      for (const node of Array.isArray(source?.nodes) ? source.nodes : []) if (typeof node?.file === "string")
        node.file = project && typeof place === "string" && node.file.startsWith(`${place}/`) ? `Projects/${project}/${node.file.slice(place.length + 1)}` : this.addressOf(node.file);
      return source;
    },
    addressOf(file) { return file.startsWith(`${this.prefix}Projects/`) ? this.address(file.slice(this.prefix.length)) : file; },
    pathOf(address) { const place = this.placeOf(address); return place === address ? address : this.prefix + place; },
    placed({ nodes, pencils, ...rest }) {
      const own = `Projects/${pencils.project}`, place = this.pathOf(own);
      return { nodes: nodes.map((node) => (typeof node.file === "string" ? { ...node, file: this.pathOf(node.file) } : node)), ...rest, pencils: { ...pencils, ...(place !== own && nodes.some(({ file }) => file?.startsWith?.(`${own}/`)) && { place }) } };
    },
  });
}
