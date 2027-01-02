import { test, after } from "node:test";
import assert from "node:assert/strict";
import nodeFs from "node:fs/promises";
import { statSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cases } from "./fs-cases.js";
import { vaultFs } from "../src/vault-fs.js";
import * as shimPath from "../src/shims/path.js";

const root = await nodeFs.realpath(await nodeFs.mkdtemp(path.join(os.tmpdir(), "pencils-cases-")));
after(() => nodeFs.rm(root, { recursive: true, force: true }));
for (const name of ["node", "shim", "tree"]) await nodeFs.mkdir(path.join(root, name));

// Two programs can use one folder. The check of the lock comes directly before the change, and not before the reads of a big text.
test("a rename and a remove ask their question directly before they change a file", async () => {
  const steps = [], folder = path.join(root, "question"), real = fakeAdapter(folder);
  await nodeFs.mkdir(folder);
  const fs = vaultFs(new Proxy(real, { get: (one, name) => (...all) => { steps.push(name); return one[name](...all); } }));
  for (const [name, text] of [["new.md", "new"], ["old.md", "old"]]) await nodeFs.writeFile(path.join(folder, name), text);
  const ask = (...change) => async () => { assert.deepEqual(change.filter((one) => steps.includes(one)), []); steps.push("ask"); };
  await fs.rename("/new.md", "/old.md", ask("write", "writeBinary", "remove"));
  assert.match(steps.join(), /ask,write(Binary)?,/);
  steps.length = 0;
  await fs.rename("/old.md", "/moved.md", ask("rename"));
  assert.match(steps.join(), /ask,rename$/);
  for (const one of ["new.md", "old.md"]) await nodeFs.writeFile(path.join(folder, one), one);
  steps.length = 0;
  await fs.rename("/new.md", "/old.md", ask("process"), (now) => assert.equal(now, "old.md"));
  assert.match(steps.join(), /ask,process,remove$/);
  await nodeFs.writeFile(path.join(folder, "new.md"), "newer");
  await assert.rejects(fs.rename("/new.md", "/old.md", undefined, (now) => { throw new Error(`no: ${now}`); }), /no: new.md/);
  assert.equal(await nodeFs.readFile(path.join(folder, "old.md"), "utf8"), "new.md");
  await nodeFs.rm(path.join(folder, "old.md"));
  const no = async () => { throw new Error("no"); };
  await nodeFs.writeFile(path.join(folder, "new.md"), "newer");
  for (const to of ["/moved.md", "/other.md"]) await assert.rejects(fs.rename("/new.md", to, no), /no/);
  assert.equal(await nodeFs.readFile(path.join(folder, "moved.md"), "utf8"), "new");
  await assert.rejects(fs.rm("/moved.md", { force: true }, no), /no/);
  assert.deepEqual((await nodeFs.readdir(folder)).sort(), ["moved.md", "new.md"]);
  steps.length = 0;
  await fs.rm("/moved.md", { force: true }, ask("remove"));
  assert.match(steps.join(), /ask,remove$/);
});

// Obsidian's DataAdapter in the strict reading of its documentation: rename and copy refuse a target
// that exists, mkdir makes one level, append needs a file, and an error has no code.
function fakeAdapter(base) {
  const at = (file) => path.join(base, file);
  const plain = (work) => work.catch((error) => { throw new Error(`adapter: ${error.message}`); });
  const exists = (file) => nodeFs.access(at(file)).then(() => true, () => false);
  const free = async (file) => { if (await exists(file)) throw new Error("Destination file already exists!"); };
  return {
    exists,
    stat: (file) => nodeFs.stat(at(file)).then((s) => ({ type: s.isDirectory() ? "folder" : "file", ctime: Math.round(s.birthtimeMs), mtime: Math.round(s.mtimeMs), size: s.size }), () => null),
    list: (file) => plain(nodeFs.readdir(at(file), { withFileTypes: true }).then((entries) => ({
      files: entries.filter((e) => e.isFile()).map((e) => path.join(file, e.name)), folders: entries.filter((e) => e.isDirectory()).map((e) => path.join(file, e.name)),
    }))),
    read: (file) => plain(nodeFs.readFile(at(file), "utf8")),
    readBinary: (file) => plain(nodeFs.readFile(at(file)).then((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length))),
    write: (file, text) => { assert.equal(typeof text, "string"); return plain(nodeFs.writeFile(at(file), text)); },
    writeBinary: (file, data) => { assert.ok(data instanceof ArrayBuffer); return plain(nodeFs.writeFile(at(file), new Uint8Array(data))); },
    process: async (file, run) => { const text = run(await nodeFs.readFile(at(file), "utf8")); return plain(nodeFs.writeFile(at(file), text)); },
    append: async (file, text) => { if (!await exists(file)) throw new Error("no file"); return plain(nodeFs.appendFile(at(file), text)); },
    mkdir: (file) => plain(nodeFs.mkdir(at(file))),
    rmdir: (file, recursive) => plain(recursive ? nodeFs.rm(at(file), { recursive: true }) : nodeFs.rmdir(at(file))),
    remove: (file) => plain(nodeFs.unlink(at(file))),
    rename: async (from, to) => { await free(to); return plain(nodeFs.rename(at(from), at(to))); },
    copy: async (from, to) => { await free(to); return plain(nodeFs.copyFile(at(from), at(to))); },
  };
}

// Obsidian's list of the files that are not hidden. This one is never late.
function fakeTree(base) {
  const node = (file) => {
    const s = statSync(path.join(base, file), { throwIfNoEntry: false });
    if (!s) return null;
    return s.isDirectory()
      ? { path: file, get children() { return readdirSync(path.join(base, file)).filter((name) => !name.startsWith(".")).map((name) => node(path.join(file, name))); } }
      : { path: file, stat: { ctime: Math.round(s.birthtimeMs), mtime: Math.round(s.mtimeMs), size: s.size } };
  };
  return { getAbstractFileByPath: node, getRoot: () => node("") };
}

for (const { name, run } of cases(nodeFs, path.join(root, "node"))) test(`node: ${name}`, run);
for (const { name, run } of cases(vaultFs(fakeAdapter(path.join(root, "shim"))), "/cases")) test(`shim: ${name}`, run);
for (const { name, run } of cases(vaultFs(fakeAdapter(path.join(root, "tree")), fakeTree(path.join(root, "tree"))), "/cases")) test(`shim with the list of Obsidian: ${name}`, run);

test("rmdir keeps a folder with a file that Obsidian does not know yet", async () => {
  const folder = path.join(root, "late/Garden");
  await nodeFs.mkdir(folder, { recursive: true });
  await nodeFs.writeFile(path.join(folder, "Dig.md"), "x");
  const late = vaultFs(fakeAdapter(path.join(root, "late")), { getAbstractFileByPath: (file) => ({ path: file, children: [] }), getRoot: () => null });
  await nodeFs.mkdir(path.join(root, "late/Yard/tasks"), { recursive: true });
  for (const one of ["/Garden", "/Yard"]) await assert.rejects(late.rmdir(one), { code: "ENOTEMPTY" });
  assert.equal(await nodeFs.readFile(path.join(folder, "Dig.md"), "utf8"), "x");
  await nodeFs.rm(path.join(folder, "Dig.md"));
  await nodeFs.writeFile(path.join(folder, ".DS_Store"), "x"); // macOS makes it in each folder that a person opens
  await late.rmdir("/Garden");
  await assert.rejects(nodeFs.stat(folder), { code: "ENOENT" });
});

test("the path shim gives what node:path gives", () => {
  process.chdir("/"); // the shim's current folder is the root of the vault
  const values = ["/", "/a/b.md", "a/b/", "../x", "/a/../../b", "a//b/./c", ".hidden", "x.tar.gz", "", "/a/b/", "Pencils"];
  for (const a of values) {
    for (const name of ["normalize", "resolve", "dirname", "basename", "extname", "isAbsolute"]) assert.equal(shimPath[name](a), path.posix[name](a), `${name}(${JSON.stringify(a)})`);
    for (const b of values) for (const name of ["join", "resolve", "relative"]) assert.equal(shimPath[name](a, b), path.posix[name](a, b), `${name}(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
  }
  assert.equal(shimPath.basename("/a/b.canvas", ".canvas"), "b");
});
