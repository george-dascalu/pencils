// The path on the disk of an address such as "Projects/p-1a2b3c4d/tasks/t-5e6f7a8b.md". A file has its title as its name,
// and its ID is in the file (server/names.js). An address that no file has stays as it is, in the folder of its project.
import fs from "node:fs";
import path from "node:path";

const idIn = (file) => {
  const text = fs.readFileSync(file, "utf8");
  try { return file.endsWith(".canvas") ? JSON.parse(text).pencils?.id : /^id: (\S+)$/m.exec(text)?.[1]; } catch { return null; }
};
const find = (folder, id, inside = (name) => name) => {
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const file = path.join(folder, inside(name));
    if (name !== id && fs.statSync(file, { throwIfNoEntry: false })?.isFile() && idIn(file) === path.parse(id).name) return name;
  }
  return id;
};
export function onDisk(root, ...address) {
  const [base, name, kind, file, ...rest] = path.join(...address).split(path.sep);
  if (!name) return path.join(root, base);
  const folder = path.join(root, base, base === "Projects" ? find(path.join(root, base), name, (one) => path.join(one, "project.md")) : find(path.join(root, base), name));
  if (!file || !["tasks", "documents", "boards"].includes(kind) || rest.length) return path.join(folder, ...[kind, file, ...rest].filter(Boolean));
  return path.join(folder, kind, find(path.join(folder, kind), file));
}
