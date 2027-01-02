// A vault with invented data for the tests of the names (server/names.js).
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";

export const read = (file) => fs.readFile(file, "utf8");
export async function vault(t, { watch = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-readable-")), store = new Store(root);
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const make = (title, organisation) => store.mutate(() => store.createProject({ title, ...(organisation && { organisation }) }));
  const card = (project, title, more) => store.mutate(() => store.createTask(project.id, { title, ...more }));
  const change = (one, input) => store.mutate(async () => {
    const { kind, id, project } = one, read = async (file) => (await store.read(file)).revision;
    if (kind === "project") return store.updateProject(id, { ...input, revision: await read(store.file(id, "project")) });
    if (kind === "organisation") return store.updateOrganisation(id, { ...input, revision: await read(store.organisationFile(id)) });
    const [folder, work] = { task: ["tasks", "updateTask"], document: ["documents", "updateDocument"], board: ["boards", "updateBoard"] }[kind];
    return store[work](project, id, { ...input, revision: await read(store.file(project, folder, id)) });
  });
  const document = (project, title, body = "") => store.mutate(() => store.createDocument(project.id, { title, body }));
  const board = (project, title) => store.mutate(() => store.createBoard(project.id, { title }));
  // Another program, such as Obsidian, gives a file or a folder another name.
  const rename = async (from, to) => { await fs.rename(at(from), at(to)); store.changed(at(from)); store.changed(at(to)); };
  const at = (...parts) => path.join(root, ...parts), names = async (...parts) => (await fs.readdir(at(...parts))).sort();
  // Gives the file of a card the name that it had before F0.25-23: only the title.
  const before = async (one, name = one.title) => {
    await rename(one.on_disk, `${path.posix.dirname(one.on_disk)}/${name}.md`);
    const file = at(path.posix.dirname(one.on_disk), `${name}.md`);
    await fs.writeFile(file, (await read(file)).replace(/^saved_as: .*$/m, `saved_as: ${name}`));
    return one;
  };
  await store.init();
  if (watch) store.watch();
  return { root, store, make, card, document, board, change, rename, before, at, names };
}
