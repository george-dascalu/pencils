// The file calls that the store and the journal make, with their real arguments. `fs` is Node's, or the
// shim on a fake adapter, or the shim inside Obsidian. A case throws on a wrong result.
const same = (value, wanted, what) => {
  if (JSON.stringify(value) !== JSON.stringify(wanted)) throw new Error(`${what}: got ${JSON.stringify(value)}, not ${JSON.stringify(wanted)}`);
};
async function refused(work, code, what) {
  const error = await work.then(() => null, (reason) => reason);
  same(error ? error.code ?? `no code (${error.message})` : "no error", code, what);
}
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const gone = (fs, file) => refused(fs.access(file), "ENOENT", `${file} is gone`);

const calls = [
  ["mkdir with recursive, two times", async (fs, dir) => {
    await fs.mkdir(`${dir}/a/b`, { recursive: true });
    await fs.mkdir(`${dir}/a/b`, { recursive: true });
    same((await fs.stat(`${dir}/a/b`)).isDirectory(), true, "a folder");
  }],
  ["mkdir of a folder that exists: EEXIST (the lock of the journal)", async (fs, dir) => {
    await fs.mkdir(`${dir}/lock`);
    await refused(fs.mkdir(`${dir}/lock`), "EEXIST", "the second mkdir");
  }],
  ["writeFile, then readFile as text and as bytes", async (fs, dir) => {
    await fs.writeFile(`${dir}/x.md`, "Größe ✓");
    same(await fs.readFile(`${dir}/x.md`, "utf8"), "Größe ✓", "text");
    const bytes = await fs.readFile(`${dir}/x.md`);
    same([bytes instanceof Uint8Array, bytes.length], [true, 11], "bytes");
    await fs.writeFile(`${dir}/x.bin`, new Uint8Array([0, 255, 128, 10]));
    same([...await fs.readFile(`${dir}/x.bin`)], [0, 255, 128, 10], "the same bytes");
  }],
  ["writeFile in a folder that is missing: ENOENT", (fs, dir) => refused(fs.writeFile(`${dir}/no/x.md`, "x"), "ENOENT", "writeFile")],
  ["readFile and readdir of a missing path: ENOENT", async (fs, dir) => {
    await refused(fs.readFile(`${dir}/no.md`, "utf8"), "ENOENT", "readFile as text");
    await refused(fs.readFile(`${dir}/no.md`), "ENOENT", "readFile as bytes");
    await refused(fs.readdir(`${dir}/no`), "ENOENT", "readdir");
  }],
  ["readdir, plain and with file types", async (fs, dir) => {
    await fs.mkdir(`${dir}/folder`);
    await fs.writeFile(`${dir}/file.md`, "x");
    same((await fs.readdir(dir)).sort(), ["file.md", "folder"], "names");
    const entries = await fs.readdir(dir, { withFileTypes: true });
    same(entries.map((entry) => [entry.name, entry.isFile(), entry.isDirectory(), entry.isSymbolicLink()]).sort(), [["file.md", true, false, false], ["folder", false, true, false]], "types");
  }],
  ["stat with bigint, and stat of a missing file", async (fs, dir) => {
    await fs.writeFile(`${dir}/x.md`, "four");
    const stat = await fs.stat(`${dir}/x.md`, { bigint: true });
    same(["mtimeNs", "ctimeNs", "size", "ino"].map((name) => typeof stat[name]), Array(4).fill("bigint"), "types");
    same(Number(stat.size), 4, "size");
    await refused(fs.stat(`${dir}/no.md`, { bigint: true }), "ENOENT", "stat");
  }],
  ["a change of the same size changes the read key", async (fs, dir) => {
    const key = async () => { const s = await fs.stat(`${dir}/x.md`, { bigint: true }); return `${s.mtimeNs}:${s.ctimeNs}:${s.size}:${s.ino}`; };
    await fs.writeFile(`${dir}/x.md`, "status: todo");
    const before = await key();
    await wait(20);
    await fs.writeFile(`${dir}/x.md`, "status: done");
    same(before === await key(), false, "the same key");
  }],
  ["rename to a new name, a file and a folder", async (fs, dir) => {
    await fs.writeFile(`${dir}/a.md`, "a");
    await fs.rename(`${dir}/a.md`, `${dir}/b.md`);
    same(await fs.readFile(`${dir}/b.md`, "utf8"), "a", "the file");
    await gone(fs, `${dir}/a.md`);
    await fs.mkdir(`${dir}/one`);
    await fs.writeFile(`${dir}/one/x.md`, "x");
    await fs.rename(`${dir}/one`, `${dir}/two`);
    same(await fs.readFile(`${dir}/two/x.md`, "utf8"), "x", "the file in the folder");
    await gone(fs, `${dir}/one`);
  }],
  ["rename onto a file that exists replaces it", async (fs, dir) => {
    await fs.writeFile(`${dir}/a.md`, "new");
    await fs.writeFile(`${dir}/b.md`, "old");
    await fs.rename(`${dir}/a.md`, `${dir}/b.md`);
    same(await fs.readFile(`${dir}/b.md`, "utf8"), "new", "the text");
    await gone(fs, `${dir}/a.md`);
  }],
  ["rm: missing with force, a file, a tree", async (fs, dir) => {
    await fs.rm(`${dir}/no.md`, { force: true });
    await fs.mkdir(`${dir}/tree/deep`, { recursive: true });
    await fs.writeFile(`${dir}/tree/deep/x.md`, "x");
    await fs.writeFile(`${dir}/tree/y.md`, "y");
    await fs.rm(`${dir}/tree/y.md`, { force: true });
    await gone(fs, `${dir}/tree/y.md`);
    await fs.rm(`${dir}/tree`, { recursive: true, force: true });
    await gone(fs, `${dir}/tree`);
  }],
  ["open wx: a new file, and EEXIST the second time", async (fs, dir) => {
    const handle = await fs.open(`${dir}/x.tmp`, "wx", 0o600);
    await handle.writeFile("text");
    await handle.sync();
    await handle.close();
    same(await fs.readFile(`${dir}/x.tmp`, "utf8"), "text", "the text");
    await refused(fs.open(`${dir}/x.tmp`, "wx"), "EEXIST", "the second open");
  }],
  ["open a+: reads, and adds at the end", async (fs, dir) => {
    for (const line of ["one\n", "two\n"]) {
      const handle = await fs.open(`${dir}/guard`, "a+", 0o600);
      await handle.writeFile(line);
      await handle.close();
    }
    const handle = await fs.open(`${dir}/guard`, "a+");
    same(await handle.readFile("utf8"), "one\ntwo\n", "both lines");
    await handle.close();
  }],
  ["open a folder with r, sync and close", async (fs, dir) => {
    const handle = await fs.open(dir, "r");
    await handle.sync();
    await handle.close();
  }],
  ["link gives the content, and EEXIST on a name that exists", async (fs, dir) => {
    await fs.writeFile(`${dir}/a.md`, "a");
    await fs.link(`${dir}/a.md`, `${dir}/b.md`);
    same(await fs.readFile(`${dir}/b.md`, "utf8"), "a", "the text");
    await refused(fs.link(`${dir}/a.md`, `${dir}/b.md`), "EEXIST", "the second link");
  }],
  ["utimes gives no error", async (fs, dir) => {
    await fs.writeFile(`${dir}/a.md`, "a");
    await fs.utimes(`${dir}/a.md`, new Date(), new Date());
  }],
  ["writeFile with the flag wx: EEXIST", async (fs, dir) => {
    await fs.writeFile(`${dir}/a.md`, "a", { flag: "wx" });
    await refused(fs.writeFile(`${dir}/a.md`, "b", { flag: "wx" }), "EEXIST", "the second write");
    same(await fs.readFile(`${dir}/a.md`, "utf8"), "a", "the first text");
  }],
  ["appendFile to a new file and to an old one, then truncate", async (fs, dir) => {
    await fs.appendFile(`${dir}/log`, "one\n");
    await fs.appendFile(`${dir}/log`, "two\n");
    await fs.truncate(`${dir}/log`, 4);
    same(await fs.readFile(`${dir}/log`, "utf8"), "one\n", "the first line");
  }],
  ["copyFile with COPYFILE_EXCL, and cp of a tree with a filter", async (fs, dir) => {
    await fs.mkdir(`${dir}/from/deep`, { recursive: true });
    await fs.writeFile(`${dir}/from/deep/x.md`, "x");
    await fs.writeFile(`${dir}/from/y.tmp`, "y");
    await fs.copyFile(`${dir}/from/deep/x.md`, `${dir}/x.md`, fs.constants.COPYFILE_EXCL);
    await refused(fs.copyFile(`${dir}/from/deep/x.md`, `${dir}/x.md`, fs.constants.COPYFILE_EXCL), "EEXIST", "the second copy");
    await fs.cp(`${dir}/from`, `${dir}/to`, { recursive: true, mode: fs.constants.COPYFILE_FICLONE, filter: async (file) => !file.endsWith(".tmp") });
    same(await fs.readFile(`${dir}/to/deep/x.md`, "utf8"), "x", "the copy");
    await gone(fs, `${dir}/to/y.tmp`);
  }],
  ["unlink, rmdir, access, lstat, realpath", async (fs, dir) => {
    await fs.mkdir(`${dir}/folder`);
    await fs.writeFile(`${dir}/folder/x.md`, "x");
    await fs.access(`${dir}/folder/x.md`);
    same((await fs.lstat(`${dir}/folder/x.md`)).isSymbolicLink(), false, "lstat");
    same(await fs.realpath(`${dir}/folder`), `${dir}/folder`, "realpath");
    await refused(fs.rmdir(`${dir}/folder`), "ENOTEMPTY", "rmdir of a full folder");
    await fs.unlink(`${dir}/folder/x.md`);
    await fs.rmdir(`${dir}/folder`);
    await gone(fs, `${dir}/folder`);
  }],
];

// Each case gets a new empty folder. Each case runs again in a folder whose name starts with a dot.
export const cases = (fs, root) => ["plain", ".hidden"].flatMap((place) => calls.map(([name, run], index) => ({
  name: place === "plain" ? name : `${name} (dot folder)`,
  async run() {
    const dir = `${root}/${place}/${index}`;
    await fs.mkdir(dir, { recursive: true });
    await run(fs, dir);
  },
})));
