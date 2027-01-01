// What the Wells need from the device (server/wells.js): the request of Obsidian, its store for secrets, and a place for the
// copy of a calendar. None of it is in the vault, so Sync carries no link and no event.
import { requestUrl } from "obsidian";

const WAIT = 12_000, secret = (id) => `pencils-${id}`;
let opened;
const copies = () => opened ||= new Promise((done, fail) => {
  const ask = indexedDB.open("pencils-wells", 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore("copies");
  ask.onsuccess = () => done(ask.result);
  ask.onerror = () => fail(ask.error);
});
async function inCopies(mode, work) {
  const ask = work((await copies()).transaction("copies", mode).objectStore("copies"));
  return new Promise((done, fail) => { ask.onsuccess = () => done(ask.result); ask.onerror = () => fail(ask.error); });
}

export const wellHost = ({ secretStorage }) => ({
  async get(url, headers = { accept: "text/calendar,*/*;q=0.5" }) {
    const late = new Promise((_, fail) => setTimeout(() => fail(new Error("There was no answer.")), WAIT));
    const { status, text } = await Promise.race([requestUrl({ url, headers, throw: false }), late]);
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
