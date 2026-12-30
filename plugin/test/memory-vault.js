// A vault in memory: the adapter, and the tree that Obsidian keeps of the files that are not hidden. `calls` counts the
// calls to the adapter. `wait` is the time of one call in milliseconds, and the calls wait for each other, as on a phone.
export function memoryVault(start = {}, { wait = 0 } = {}) {
  const files = new Map(), folders = new Set([""]), calls = {};
  let clock = 1_700_000_000_000, last = Promise.resolve();
  const parent = (path) => path.split("/").slice(0, -1).join("/");
  const grow = (path) => { for (let at = path; at; at = parent(at)) folders.add(at); };
  const put = (path, text) => { grow(parent(path)); const old = files.get(path); files.set(path, { text, stat: { ctime: old?.stat.ctime ?? ++clock, mtime: ++clock, size: new TextEncoder().encode(text).length } }); };
  for (const [path, text] of Object.entries(start)) put(path, text);
  const inside = (path, all) => [...all].filter((one) => one && parent(one) === path);
  const need = (path) => files.get(path) ?? (() => { throw new Error(`File not found: ${path}`); })();
  const work = {
    stat: (path) => (files.has(path) ? { type: "file", ...files.get(path).stat } : folders.has(path) ? { type: "folder", ctime: 0, mtime: 0, size: 0 } : null),
    read: (path) => need(path).text,
    readBinary: (path) => new TextEncoder().encode(need(path).text).buffer,
    list: (path) => ({ files: inside(path, files.keys()), folders: inside(path, folders) }),
    exists: (path) => files.has(path) || folders.has(path),
    write: put,
    mkdir: grow,
  };
  const adapter = Object.fromEntries(Object.entries(work).map(([name, run]) => [name, (...values) => {
    calls[name] = (calls[name] || 0) + 1;
    return (last = last.catch(() => {}).then(() => (wait ? new Promise((done) => setTimeout(done, wait)) : null)).then(() => run(...values)));
  }]));
  const hidden = (path) => path.split("/").some((part) => part.startsWith("."));
  const node = (path) => (hidden(path) ? null : files.has(path) ? { path, stat: files.get(path).stat } : folders.has(path) ? { path, get children() { return [...inside(path, folders), ...inside(path, files.keys())].map(node).filter(Boolean); } } : null);
  const vault = { getAbstractFileByPath: node, getRoot: () => node("") };
  return { adapter, vault, calls, put, files, total: () => Object.values(calls).reduce((sum, one) => sum + one, 0) };
}
