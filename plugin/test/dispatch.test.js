// The same question to the server and to the plugin gives the same answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../../server/store.js";
import { createServer } from "../../server/http/application.js";
import { dispatch } from "../dist/dispatch.mjs";

test("each GET of a tab has the answer of the server", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-"));
  const online = new Store(root), project = await online.demo({}), id = project.id ?? project.project?.id;
  const full = await online.snapshot(id), card = full.tasks[0], board = full.boards[0], document = full.documents[0];
  const picture = await online.mutate(() => online.attach(id, { name: "dot.png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }));
  const server = createServer(online), store = new Store(root, { readOnly: true, adapter: true });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => server.close(done)); await fs.rm(root, { recursive: true, force: true }); });
  const address = `http://127.0.0.1:${server.address().port}`, own = ({ version, ...rest }) => rest; // each store has its own count
  for (const url of [
    "/api/projects", "/api/organisations", "/api/organisations/o-default", "/api/overview", `/api/projects/${id}`,
    `/api/projects/${id}?boards=summary`, `/api/projects/${id}?boards=summary&board=${board.id}`,
    `/api/projects/${id}/tasks/${card.id}`, `/api/projects/${id}/boards/${board.id}`, `/api/projects/${id}/boards/${board.id}/operations`,
    ...(document ? [`/api/projects/${id}/documents/${document.id}`] : []), `/api/projects/${id}/tasks/t-none`, `/api/history?file=${encodeURIComponent(card.file)}`, "/api/nothing",
  ]) {
    const there = await fetch(address + url), here = await dispatch(store, { url });
    assert.equal(here.status, there.status, url);
    assert.deepEqual(own(JSON.parse(here.body)), own(await there.json()), url);
  }
  // The answers that the plugin gives itself have the form of the server's.
  for (const url of ["/api/session", "/api/health", "/api/bookmarks", "/api/bar", "/api/hotkeys", "/api/search-items", "/api/home", "/api/visits?days=30"]) {
    const [there, here] = [await (await fetch(address + url)).json(), JSON.parse((await dispatch(store, { url })).body)], form = (value) => Object.entries(value).map(([key, one]) => [key, Array.isArray(one) ? "list" : typeof one]).sort();
    for (const field of form(there)) assert.ok(form(here).some((one) => String(one) === String(field)), `${url}: ${field}`);
  }
  const url = `/api/projects/${id}/attachments/${(picture.file ?? picture.path ?? picture.name).split("/").at(-1)}`;
  assert.deepEqual(Buffer.from((await dispatch(store, { url })).body), Buffer.from(await (await fetch(address + url)).arrayBuffer()));
  assert.equal((await dispatch(store, { method: "PATCH", url: `/api/projects/${id}/tasks/${card.id}`, body: JSON.stringify({ title: "No", revision: card.revision }) })).status, 403);
});
