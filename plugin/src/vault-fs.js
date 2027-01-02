// The functions of node:fs/promises that the store uses, over Obsidian's DataAdapter.
// A path is absolute, and "/" is the root of the vault. An error carries the code that Node gives.
import { dirname, basename, join, resolve } from "./shims/path.js";

export const constants = { COPYFILE_EXCL: 1, COPYFILE_FICLONE: 2 };
const fault = (code, file) => Object.assign(new Error(`${code}: ${file}`), { code });
const bytesOf = (data) => (data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));

export function vaultFs(adapter, vault = null) {
  const at = (file) => resolve(file).slice(1); // the adapter's path has no first "/"
  // Obsidian keeps the tree of its files in memory, with their times, but not the hidden ones. A look there costs no call.
  // shortcut: a change that Obsidian has not seen yet is not in the tree. Right for a reader; a save (phase 2) must ask the adapter.
  const known = (file) => (vault && !/(^|\/)\./.test(at(file)) ? (at(file) ? vault.getAbstractFileByPath(at(file)) : vault.getRoot()) : null);
  const info = async (file) => {
    const one = known(file);
    if (one) return one.children ? { type: "folder", mtime: 0, ctime: 0, size: 0 } : { type: "file", ...one.stat };
    return adapter.stat(at(file)).catch(() => null);
  };
  // An adapter gives each platform's own error. The missing file is the one case that the store asks about.
  const orMissing = (work, file) => work.catch(async (error) => { throw (await info(file)) ? error : fault("ENOENT", file); });
  const need = async (file) => (await info(file)) ?? Promise.reject(fault("ENOENT", file));
  const put = (file, data) => (typeof data === "string" ? adapter.write(at(file), data) : adapter.writeBinary(at(file), bytesOf(data)));

  const fs = {
    constants,
    async stat(file, { bigint } = {}) {
      const { type, mtime, ctime, size } = await need(file);
      const kind = { isFile: () => type === "file", isDirectory: () => type === "folder", isSymbolicLink: () => false };
      // The adapter gives milliseconds and no inode.
      return bigint
        ? { ...kind, size: BigInt(size), ino: 0n, mtimeNs: BigInt(Math.round(mtime)) * 1000000n, ctimeNs: BigInt(Math.round(ctime)) * 1000000n }
        : { ...kind, size, ino: 0, mtimeMs: mtime, ctimeMs: ctime, birthtimeMs: ctime };
    },
    lstat: (file, options) => fs.stat(file, options),
    async access(file) { await need(file); },
    realpath: async (file) => file,
    async readFile(file, options) {
      const encoding = options?.encoding ?? options;
      if (encoding) return orMissing(adapter.read(at(file)), file);
      return new Uint8Array(await orMissing(adapter.readBinary(at(file)), file));
    },
    async writeFile(file, data, { flag = "w" } = {}) {
      if (flag === "wx" && (await info(file))) throw fault("EEXIST", file);
      await orMissing(put(file, data), dirname(file));
    },
    async appendFile(file, text) {
      if (await info(file)) await adapter.append(at(file), text);
      else await fs.writeFile(file, text);
    },
    async truncate(file, length = 0) {
      await put(file, (await fs.readFile(file)).slice(0, length));
    },
    async readdir(folder, { withFileTypes } = {}) {
      if ((await need(folder)).type !== "folder") throw fault("ENOTDIR", folder);
      const inside = known(folder)?.children, pathsOf = (kind) => inside.filter((one) => Boolean(one.children) === kind).map(({ path }) => path);
      const { files, folders } = inside ? { files: pathsOf(false), folders: pathsOf(true) } : await adapter.list(at(folder));
      const entry = (type) => (file) => ({
        name: basename(file), parentPath: folder, isFile: () => type === "file", isDirectory: () => type === "folder", isSymbolicLink: () => false,
      });
      const entries = [...files.map(entry("file")), ...folders.map(entry("folder"))].sort((a, b) => (a.name < b.name ? -1 : 1));
      return withFileTypes ? entries : entries.map(({ name }) => name);
    },
    async mkdir(folder, { recursive } = {}) {
      const found = await info(folder);
      if (found && !(recursive && found.type === "folder")) throw fault("EEXIST", folder);
      if (found) return;
      const parent = dirname(resolve(folder));
      if (recursive && parent !== "/") await fs.mkdir(parent, { recursive });
      else if (parent !== "/") await need(parent);
      await adapter.mkdir(at(folder));
    },
    // `sure`: as in rename.
    async rm(file, { force, recursive } = {}, sure) {
      const found = await info(file);
      await sure?.();
      if (!found) { if (force) return; throw fault("ENOENT", file); }
      if (found.type === "file") return adapter.remove(at(file));
      if (!recursive) throw fault("ERR_FS_EISDIR", file);
      await adapter.rmdir(at(file), true);
    },
    unlink: (file) => fs.rm(file),
    async rmdir(folder) {
      await need(folder);
      const inside = await orMissing(adapter.list(at(folder)), folder); // not the tree: Sync can have brought a file a moment ago
      if (inside.files.some((file) => !file.endsWith("/.DS_Store")) || inside.folders.length) throw fault("ENOTEMPTY", folder);
      // Obsidian 1.16.2 on the desktop refuses an empty folder without "recursive" (1.12.7 did not).
      // shortcut: a file that comes between the check and this call goes with the folder.
      await adapter.rmdir(at(folder), true);
    },
    // The adapter refuses a rename onto a file that exists. The target is written whole and the source goes
    // last: without the target for a moment, Obsidian and Sync would see a delete.
    // shortcut: not atomic, a stop in the write leaves a part of the file. Phase 2 must repair it at the next start (host.test.js).
    // `sure` is a last question directly before the change, for the lock of a folder that two programs use. Node does not know it.
    // `still` gets the text that the file has now, and throws if it is not the right one. Obsidian's process() is one step
    // of its queue, so Sync writes nothing between this check and the new text.
    async rename(from, to, sure, still) {
      await need(from);
      const target = await info(to), data = target?.type === "file" && await fs.readFile(from, still && "utf8");
      await sure?.();
      if (data === false) return adapter.rename(at(from), at(to));
      if (still) await orMissing(adapter.process(at(to), (now) => { still(now); return data; }), to);
      else await put(to, data);
      await adapter.remove(at(from));
    },
    async copyFile(from, to, mode = 0) {
      await need(from);
      if (!(await info(to))) return adapter.copy(at(from), at(to));
      if (mode & constants.COPYFILE_EXCL) throw fault("EEXIST", to);
      await put(to, await fs.readFile(from));
    },
    link: (from, to) => fs.copyFile(from, to, constants.COPYFILE_EXCL), // a copy: the adapter has no links
    // shortcut: the time does not change. Only version history reads it, and the plan turns that off.
    async utimes(file) { await need(file); },
    async cp(from, to, { recursive, filter, mode = 0 } = {}) {
      if (filter && !(await filter(from, to))) return;
      if ((await need(from)).type === "file") return fs.copyFile(from, to, mode);
      if (!recursive) throw fault("ERR_FS_EISDIR", from);
      await fs.mkdir(to, { recursive });
      for (const name of await fs.readdir(from)) await fs.cp(join(from, name), join(to, name), { recursive, filter, mode });
    },
    async open(file, flag = "r") {
      if (flag === "wx") await fs.writeFile(file, "", { flag });
      else if (flag === "a+") { if (!(await info(file))) await fs.writeFile(file, ""); }
      else if (flag === "r") await need(file);
      else throw fault("EINVAL", `${file} (${flag})`);
      return {
        readFile: (options) => fs.readFile(file, options),
        writeFile: (data) => (flag === "a+" ? fs.appendFile(file, data) : fs.writeFile(file, data)),
        async sync() {}, // the adapter has no flush to the disk
        async close() {},
      };
    },
  };
  return fs;
}
