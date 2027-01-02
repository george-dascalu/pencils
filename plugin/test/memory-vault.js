// A vault in memory: the adapter, and the tree that Obsidian keeps of the files that are not hidden. `calls` counts the
// calls to the adapter. `wait` is the time of one call in milliseconds, and the calls wait for each other, as on a phone.
// `stop` is the number of the write at which the app stops: this write does half of its work, and no later call does any.
// `fail` is the number of a write that does half of its work and fails, while the app goes on.
let clock = 1_700_000_000_000; // one for all: after a copy of a vault, no changed file gets the time of its earlier version
export function memoryVault(start = {}, { wait = 0, stop = Infinity, fail } = {}) {
  const files = new Map(), folders = new Set(["", ".obsidian", ".obsidian/plugins", ".obsidian/plugins/pencils"]), calls = {}, late = new Map(); // late: what the tree still says about a file
  let last = Promise.resolve(), writes = 0;
  const size = (data) => (typeof data === "string" ? new TextEncoder().encode(data).length : data.byteLength);
  const parent = (path) => path.split("/").slice(0, -1).join("/");
  const grow = (path) => { for (let at = path; at; at = parent(at)) folders.add(at); };
  const put = (path, text) => { grow(parent(path)); const old = files.get(path); files.set(path, { text, stat: { ctime: old?.stat.ctime ?? ++clock, mtime: ++clock, size: size(text) } }); };
  for (const [path, text] of Object.entries(start)) if (text === null) grow(path); else put(path, text);
  const inside = (path, all) => [...all].filter((one) => one && parent(one) === path);
  const need = (path) => files.get(path) ?? (() => { throw new Error(`File not found: ${path}`); })();
  const free = (path) => { if (files.has(path) || folders.has(path)) throw new Error("Destination file already exists!"); };
  const under = (path, all) => [...all].filter((one) => one === path || one.startsWith(`${path}/`));
  const text = (data) => (typeof data === "string" ? data : new TextDecoder().decode(data));
  const bytes = (data) => (typeof data === "string" ? new TextEncoder().encode(data).buffer : data.slice(0));
  const reads = {
    stat: (path) => (files.has(path) ? { type: "file", ...files.get(path).stat } : folders.has(path) ? { type: "folder", ctime: 0, mtime: 0, size: 0 } : null),
    read: (path) => text(need(path).text),
    readBinary: (path) => bytes(need(path).text),
    list: (path) => ({ files: inside(path, files.keys()), folders: inside(path, folders) }),
    exists: (path) => files.has(path) || folders.has(path),
  };
  const home = (path) => { if (!folders.has(parent(path))) throw new Error(`No folder: ${parent(path)}`); };
  const writing = {
    write: (path, data) => { home(path); if (typeof data !== "string") throw new Error("write takes a text"); put(path, data); },
    writeBinary: (path, data) => { home(path); if (!(data instanceof ArrayBuffer)) throw new Error("writeBinary takes an ArrayBuffer"); put(path, data); },
    append: (path, data) => put(path, need(path).text + data),
    process: (path, run) => put(path, run(text(need(path).text))),
    mkdir: grow,
    remove: (path) => { need(path); files.delete(path); },
    rmdir: (path, recursive) => {
      if (!recursive && (inside(path, files.keys()).length || inside(path, folders).length)) throw new Error("The folder is not empty.");
      for (const one of under(path, files.keys())) files.delete(one);
      for (const one of under(path, folders)) folders.delete(one);
    },
    rename: (from, to) => {
      free(to); home(to);
      for (const [all, move] of [[files, (one, name) => { files.set(name, files.get(one)); files.delete(one); }], [folders, (one, name) => { folders.add(name); folders.delete(one); }]])
        for (const one of under(from, all.keys())) move(one, to + one.slice(from.length));
    },
    copy: (from, to) => { free(to); home(to); put(to, need(from).text); },
  };
  // What a write leaves when the app stops in the middle of it: half of the text, or nothing.
  const half = { process: (path, run) => { const now = run(text(need(path).text)); put(path, now.slice(0, now.length >> 1)); }, append: (path, data) => writing.append(path, data.slice(0, data.length >> 1)), write: (path, data) => put(path, data.slice(0, data.length >> 1)), writeBinary: (path, data) => put(path, data.slice(0, data.byteLength >> 1)), copy: (from, to) => put(to, need(from).text.slice(0, size(need(from).text) >> 1)) };
  const adapter = Object.fromEntries(Object.entries({ ...reads, ...writing }).map(([name, run]) => [name, (...values) => {
    calls[name] = (calls[name] || 0) + 1;
    return (last = last.catch(() => {}).then(() => (wait ? new Promise((done) => setTimeout(done, wait)) : null)).then(() => {
      if (name in writing && ++writes >= stop) { if (writes === stop) half[name]?.(...values); }
      if (writes >= stop) throw new Error("The app stopped.");
      if (name in writing && writes === fail) { half[name]?.(...values); throw new Error("The disk is full."); }
      return run(...values);
    }));
  }]));
  const hidden = (path) => path.split("/").some((part) => part.startsWith("."));
  const node = (path) => (hidden(path) ? null : files.has(path) ? { path, stat: late.get(path) ?? files.get(path).stat } : folders.has(path) ? { path, get children() { return [...inside(path, folders), ...inside(path, files.keys())].map(node).filter(Boolean); } } : null);
  const vault = { getAbstractFileByPath: node, getRoot: () => node("") };
  // Another program changes a file, and Obsidian does not know it yet.
  const putLate = (path, data) => { const { stat } = files.get(path); put(path, data); late.set(path, stat); };
  const copy = (options) => { const next = memoryVault({}, options); for (const [path, { text: data }] of files) next.put(path, data); for (const one of folders) next.folders.add(one); return next; };
  return { adapter, vault, calls, put, putLate, files, folders, copy, writes: () => writes, total: () => Object.values(calls).reduce((sum, one) => sum + one, 0) };
}
