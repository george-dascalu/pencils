#!/usr/bin/env node
// Gives the files of a vault from before F0.24-94 the names of their titles, and the cards from before F0.25-23 their ID
// before the title (server/names.js). First stop the server that uses the vault.
//   node scripts/readable-names.mjs <vault>                          shows the new names and changes nothing
//   node scripts/readable-names.mjs <vault> --apply --copy <folder>  makes a copy of the vault, checks it, and gives the names
//   node scripts/readable-names.mjs <vault> --back                   the same for the way back: each file gets its ID as the name
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { resolveCard, resolveDocument } from "../public/document-model.js";
import { relink } from "../server/names.js";
import { Store } from "../server/store.js";

const stop = (text) => { console.error(text); process.exit(1); };
const { values: { apply, back, copy }, positionals: [vault] } = parseArgs({ allowPositionals: true, options: { apply: { type: "boolean" }, back: { type: "boolean" }, copy: { type: "string" } } });
if (!vault) stop("Name the folder of the vault.");
const root = path.resolve(vault), to = copy && path.resolve(copy), options = back ? { back } : { old: true };
if (!(await fs.stat(path.join(root, "Projects")).catch(() => null))?.isDirectory()) stop(`${root} has no Projects folder, so it is no vault.`);

// Each file with its checksum. The lock of a server and its files for one moment are no part of the vault.
async function files(folder) {
  const all = new Map(), names = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => !entry.isDirectory()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)));
  for (const name of names.sort()) if (!/^\.pencils\/(?:writer\.lock|tmp)(?:\/|$)/.test(name)) all.set(name, createHash("sha256").update(await fs.readFile(path.join(folder, name))).digest("hex"));
  return all;
}
// All records without their places, and each link with the ID that it opens: the change must leave this as it is.
async function records() {
  const store = new Store(root, { readOnly: true }), { organisations } = await store.listOrganisations(), { projects, warnings } = await store.list(), all = new Map(), said = [...warnings];
  const plain = ({ revision, on_disk, saved_as, body, ...record }, { tasks = [], documents = [] } = {}) => JSON.stringify([record, body && relink(body, (target) => (resolveDocument(target, documents, tasks) || resolveCard(target, tasks))?.id)]);
  for (const one of organisations) all.set(one.id, plain(one));
  for (const { id } of projects) {
    const { project, tasks, documents, boards, warnings } = await store.snapshot(id);
    for (const one of [project, ...tasks, ...documents, ...boards]) all.set(`${id}/${one.id}`, plain(one, { tasks, documents }));
    said.push(...warnings.map((text) => `${id}: ${text}`));
  }
  return { all, said };
}

const shown = new Store(root, { readOnly: true }), plan = await shown.namePlan(options), before = await records();
for (const { key, to } of plan) console.log(`${key}  ->  ${to}`);
for (const text of before.said) console.log(`Warning: ${text}`);
if (!plan.length) { console.log("Each file has its name already."); process.exit(); }
if (!apply) { console.log(`${plan.length} files and folders get a new name. Nothing is changed.`); process.exit(); }

// The plugin writes down each new name, so that it knows an old file that Obsidian Sync brings back (server/strays.js).
if (await fs.stat(path.join(root, "Home device.md")).catch(() => null)) stop("The plugin uses this folder. Change the names in the settings of Pencils in Obsidian.");
if (!to) stop("Name a folder for the copy: --copy <folder>.");
if (!path.relative(await fs.realpath(root), await fs.realpath(to).catch(() => to)).startsWith("..")) stop("The copy must be outside the vault.");
if (!(await fs.stat(to).catch(() => null))) await fs.cp(root, to, { recursive: true, preserveTimestamps: true, filter: (from) => path.relative(root, from) !== path.join(".pencils", "writer.lock") });
const [mine, theirs] = [await files(root), await files(to)];
if (mine.size !== theirs.size || [...mine].some(([name, sum]) => theirs.get(name) !== sum)) stop(`${to} is not a copy of the vault. Nothing is changed.`);
console.log(`The copy in ${to} has the same ${mine.size} files.`);

const store = new Store(root);
await store.giveNames(options);
store.close();
const after = await records(), wrong = [...before.all].filter(([id, text]) => after.all.get(id) !== text).map(([id]) => id);
if (wrong.length || after.all.size !== before.all.size || after.said.length > before.said.length) stop(`Something is not right: ${[...wrong, ...after.said].join("\n")}\nTo go back, put the copy in the place of the vault: ${to}`);
console.log(`${plan.length} files and folders have their new name. Each card, document and board is there, with the same content.`);
