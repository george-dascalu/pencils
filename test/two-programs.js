// One project in two programs, for the tests: the plugin in Obsidian (`desk`) and the app (`store`) use one folder.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { VaultStore } from "../server/vault-store.js";
import { SavingLock } from "../server/saving-lock.js";
import { HOME, homeNote } from "../server/home-note.js";
import { withFolder } from "../server/vault-folder.js";
import { onDisk } from "./on-disk.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// The plugin on a desktop: the home device. On the disk here, because the plugin itself has its own tests.
export async function plugin(folder, adapter = false) {
  const store = Object.assign(new VaultStore(folder, { adapter }), { place: path.basename(folder), home: true, device: "desk0001", person: "Desk", saving: new SavingLock(fs, folder, "plugin"), recordHistory: async () => {}, autoBackup: async () => {} });
  await store.mutate(() => {});
  return store;
}
export async function setUp(t, { lock = true, format, open = true, adapter } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-folder-")), vault = path.join(root, "server"), folder = path.join(root, "obsidian", "Pencils"), stores = [];
  await fs.mkdir(path.join(folder, "Projects"), { recursive: true });
  const note = homeNote("0f0f0f0f-0000-4000-8000-000000000001", "Desk");
  await fs.writeFile(path.join(folder, HOME), format ? note.replace(/format: \d+/, `format: ${format}`) : note);
  const desk = await plugin(folder, adapter), server = new Store(vault);
  const garden = await desk.mutate(() => desk.createProject({ title: "Garden" })), dig = await desk.mutate(() => desk.createTask(garden.id, { title: "Dig the beds" }));
  const own = await server.mutate(() => server.createProject({ title: "House" })), paint = await server.mutate(() => server.createTask(own.id, { title: "Paint the door" }));
  if (!lock) await fs.rm(path.join(folder, ".pencils", "saving.last"));
  const app = () => { const one = withFolder(new Store(vault), folder, "Pencils"); stores.push(one); return one; };
  t.after(async () => { for (const one of [desk, ...stores]) one.close(); await wait(20); await Promise.race([Promise.all([desk, ...stores].map((one) => one.queue)), wait(300)]); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const store = app();
  if (open) await store.init();
  return { root, vault, folder, desk, server, store, app, garden, dig, own, paint, disk: (...address) => onDisk(folder, ...address) };
}
