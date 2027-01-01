// What the data sources need from the server (data-sources.js): a request to another computer, and a place for the secret links.
// The plugin for Obsidian gives those of the device instead.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fetchEmbed, publicAddress } from "./embed-check.js";
import { notesBelow } from "./notes-read.js";
import { Problem } from "./problem.js";

const MOST = 20_000_000, WAIT = 12_000; // the page waits 15 seconds
export function dataSourceHost(store, sources, { fetch = fetchEmbed, ...options } = {}) {
  const guard = publicAddress(options), file = path.join(store.root, ".pencils", "data-source-links.json");
  const all = async () => { await store.safe(file); return JSON.parse(await fs.readFile(file, "utf8").catch((error) => { if (error.code === "ENOENT") return "{}"; throw error; })); };
  const { OBSIDIAN_ROOT: root } = sources.env;
  return {
    notes: root && (async (place) => ({ vault: path.basename(await fs.realpath(root)), notes: await notesBelow(root, place, await fs.realpath(store.root)) })),
    // A link of a person must not reach the computers beside the server, also not after a redirect.
    // Only the request for a calendar goes on to another address: that of Jira can have a token.
    async get(link, headers, body) {
      const signal = AbortSignal.timeout(WAIT);
      let url = new URL(link);
      for (let hop = 0; hop < 5; hop++) {
        if (url.protocol !== "https:" && !options.allowPrivate) throw new Problem(400, "Use a link that starts with https://.");
        const response = await fetch(url, { addresses: await guard(url), signal, headers: headers || { accept: "text/calendar,*/*;q=0.5" }, body }), next = [301, 302, 303, 307, 308].includes(response.status) && response.headers.get("location");
        if (!next || headers) return { status: response.status, text: await whole(response.body) };
        response.body?.cancel?.().catch?.(() => {});
        url = new URL(next, url);
      }
      throw new Problem(400, "This link goes on to another address too often.");
    },
    links: {
      get: async (id) => { const link = (await all())[id]; return link ? sources.decrypt(link) : null; },
      async set(id, link) {
        const { [id]: _, ...rest } = await all(), temporary = `${file}.${randomUUID()}.tmp`;
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(temporary, JSON.stringify(link ? { ...rest, [id]: await sources.encrypt(link) } : rest), { mode: 0o600 });
        await fs.rename(temporary, file);
      },
    },
  };
}
async function whole(body) {
  const parts = [];
  let size = 0;
  for await (const part of body) {
    size += part.length;
    if (size > MOST) throw new Problem(413, "The answer is larger than 20 MB.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}
