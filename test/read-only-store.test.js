import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import { createHash } from "node:crypto";
import path from "node:path";
import { Store } from "../server/store.js";

const folder = async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-read-only-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
};
// Every file with its text and its time, the hidden folders too.
const files = async (root) => Object.fromEntries(await Promise.all((await fs.readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)).sort()
  .map(async (file) => [path.relative(root, file), `${(await fs.stat(file)).mtimeMs} ${await fs.readFile(file, "base64")}`])));

test("a read-only store opens a vault that needs repairs and changes no file", async (t) => {
  const root = await folder(t), server = new Store(root);
  const project = await server.createProject({ title: "Garden" }), card = await server.createTask(project.id, { title: "Plant the beans" });
  server.close();
  // A card without a number and a board in the old form: a server numbers the one and moves the other at its start.
  const cards = path.join(root, "Projects", project.id, "tasks"), boards = path.join(root, "Projects", project.id, "boards");
  await fs.writeFile(path.join(cards, "t-plain001.md"), `---\nid: t-plain001\nkind: task\nproject: ${project.id}\ntitle: From another app\ntype: task\nstatus: backlog\npriority: medium\n---\n`);
  await fs.writeFile(path.join(boards, "b-old00001.md"), `---\nid: b-old00001\nkind: board\nproject: ${project.id}\ntitle: Old board\nnodes: []\nedges: []\n---\n`);
  // A saved version from before the history had pages: a server adds its summary when a person opens the history.
  const relative = path.relative(root, server.file(project.id, "tasks", card.id)), history = path.join(root, ".history", createHash("sha256").update(relative).digest("hex"));
  await fs.mkdir(history, { recursive: true });
  await fs.copyFile(path.join(root, relative), path.join(history, `${"a".repeat(64)}.md`));
  const before = await files(root);

  const store = new Store(root, { readOnly: true });
  const snapshot = await store.snapshot(project.id, { summaries: true });
  assert.deepEqual(snapshot.tasks.map(({ title }) => title).sort(), ["From another app", "Plant the beans"]);
  assert.equal(snapshot.tasks.find(({ id }) => id === card.id).key, card.key);
  assert.equal((await store.list()).projects.length, 1);
  assert.equal((await store.listOrganisations()).organisations.length, 1);
  assert.equal((await store.historyPage(relative)).versions.length, 1);
  assert.deepEqual(await files(root), before);
});

test("a read-only store refuses each change and makes no folder", async (t) => {
  const root = await folder(t), store = new Store(root, { readOnly: true }), refused = { status: 403, message: /read-only/ };
  await assert.rejects(store.mutate(() => assert.fail("the work must not start")), refused);
  await assert.rejects(store.write(store.organisationFile("o-default"), { id: "o-default" }, ""), refused);
  assert.deepEqual(await fs.readdir(root), []);
});

test("a read-only store keeps its Trash, also the items that are older than 30 days", async (t) => {
  const root = await folder(t), server = new Store(root), project = await server.createProject({ title: "Garden" }), card = await server.createTask(project.id, { title: "Plant the beans" });
  await server.removeRecord(project.id, "tasks", card.id, card.revision);
  server.close();
  const before = await files(root), later = Date.now() + 40 * 86_400_000;
  assert.equal(await new Store(root, { readOnly: true }).purgeTrash(later), 0);
  assert.deepEqual(await files(root), before);
  const writer = new Store(root);
  assert.equal(await writer.purgeTrash(later), 1, "the item was old enough");
  writer.close();
});

test("a store on an adapter still refuses a path outside its folder, and looks for no link", async (t) => {
  const root = await folder(t), store = new Store(root, { adapter: true }), looked = t.mock.method(fs, "lstat");
  await assert.rejects(store.safe(path.join(root, "..", "elsewhere.md")), { status: 400, message: /outside the vault/ });
  await store.safe(path.join(root, "Projects", "p-1", "project.md"));
  assert.equal(looked.mock.callCount(), 0);
});

test("a read-only store finds a board that another app made under its own name", async (t) => {
  const root = await folder(t), server = new Store(root), project = await server.createProject({ title: "Garden" });
  server.close();
  const boards = path.join(root, "Projects", project.id, "boards");
  await fs.mkdir(boards, { recursive: true });
  await fs.writeFile(path.join(boards, "Site plan.canvas"), '{"nodes":[],"edges":[]}');
  const store = new Store(root, { readOnly: true }), board = (await store.snapshot(project.id)).boards.find(({ title }) => title === "Site plan");
  assert.equal((await store.read(store.file(project.id, "boards", board.id))).data.title, "Site plan");
});
