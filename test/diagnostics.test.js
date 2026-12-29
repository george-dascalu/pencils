// Owner request T96, 1 November 2026: Settings → Debug shows the server's recent failed requests
// with their error messages, and its recent errors and warnings.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { createServer } from "../server/index.js";
import { requestLine } from "../server/diagnostics.js";

test("diagnostics list failed requests with their messages, and the server's errors, newest first", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-diagnostics-"));
  const store = new Store(root);
  await store.init();
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const missing = await fetch(`${base}/projects/p-missing?secret=1`);
  const message = (await missing.json()).error;
  console.warn("Disk nearly full");
  const report = await (await fetch(`${base}/diagnostics`)).json();
  const failure = report.failures.find((f) => f.path === "/api/projects/p-missing");
  assert.ok(failure, "the failed request is listed, without its query");
  assert.equal(failure.method, "GET");
  assert.equal(failure.status, missing.status);
  assert.equal(failure.message, message);
  assert.ok(report.log.some((line) => line.level === "warn" && line.message === "Disk nearly full"));
  assert.ok(report.failures.at(0).at >= report.failures.at(-1).at, "newest first");
});

// F0.23-68: the server log had 9 lines in 10 days, all from starts.
test("the server log gets one line for a slow request and one for a failed write", () => {
  assert.equal(requestLine("GET", "/api/projects/p-1", 200, 120), null);
  assert.equal(requestLine("GET", "/api/projects/p-1", 404, 3), null, "a failed read is not a write");
  assert.equal(requestLine("GET", "/api/projects/p-1", 200, 1234.5), "Slow request: GET /api/projects/p-1 200 in 1235 ms");
  assert.equal(requestLine("PATCH", "/api/projects/p-1/tasks/t-1", 409, 4, "Changed elsewhere."), "Failed write: PATCH /api/projects/p-1/tasks/t-1 409 in 4 ms: Changed elsewhere.");
  assert.equal(requestLine("POST", "/api/projects/p-1/tasks", 201, 2000), "Slow request: POST /api/projects/p-1/tasks 201 in 2000 ms");
});
