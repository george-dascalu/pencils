// What the data sources need from the device (server/data-sources.js): the request of Obsidian, its store for secrets, and a place for the
// copy of a calendar. None of it is in the vault, so Sync carries no link and no event.
import { getAllTags, requestUrl } from "obsidian";
import { inPlace, notesTag } from "../../server/notes-read.js";
import { Problem } from "../../server/problem.js";

const WAIT = 12_000, secret = (id) => `pencils-${id}`;
let opened;
const copies = () => opened ||= new Promise((done, fail) => {
  const ask = indexedDB.open("pencils-data-sources", 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore("copies");
  ask.onsuccess = () => done(ask.result);
  ask.onerror = () => fail(ask.error);
});
async function inCopies(mode, work) {
  const ask = work((await copies()).transaction("copies", mode).objectStore("copies"));
  return new Promise((done, fail) => { ask.onsuccess = () => done(ask.result); ask.onerror = () => fail(ask.error); });
}

// folder: that of Pencils. Its notes are cards of a project.
export const dataSourceHost = ({ secretStorage, vault, metadataCache, fileManager }, folder) => ({
  async changeNote(path, work) {
    const file = vault.getFileByPath(path);
    if (!file) throw new Problem(404, "This note is deleted.");
    await fileManager.processFrontMatter(file, work).catch((error) => { throw error instanceof Problem ? error : new Problem(400, `Obsidian cannot change the properties of this note: ${error.message}`); });
  },
  async notes(place) {
    if (place.folder && !vault.getFolderByPath(place.folder)) throw new Problem(400, `There is no folder "${place.folder}" in this vault.`);
    return { vault: vault.getName(), notes: vault.getMarkdownFiles().filter(({ path }) => !path.startsWith(`${folder}/`)).flatMap((file) => {
      const cache = metadataCache.getFileCache(file), tags = ((cache && getAllTags(cache)) || []).map(notesTag);
      return inPlace(place, file.path, tags) ? [{ file: file.path, props: cache?.frontmatter, created: file.stat.ctime, updated: file.stat.mtime }] : [];
    }) };
  },
  async get(url, headers = { accept: "text/calendar,*/*;q=0.5" }, body) {
    const late = new Promise((_, fail) => setTimeout(() => fail(new Error("There was no answer.")), WAIT));
    const { status, text } = await Promise.race([requestUrl({ url, headers, ...(body && { method: "POST", body }), throw: false }), late]);
    return { status, text };
  },
  // Obsidian has no call to delete a secret.
  links: { get: async (id) => secretStorage.getSecret(secret(id)) || null, set: async (id, link) => secretStorage.setSecret(secret(id), link || "") },
  // Without its copy, a calendar needs the network and nothing more.
  saved: {
    get: (id) => inCopies("readonly", (all) => all.get(id)).catch(() => null),
    set: (id, text) => inCopies("readwrite", (all) => (text ? all.put(text, id) : all.delete(id))).catch(console.error),
  },
});
