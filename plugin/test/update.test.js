import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryVault, newVersion } from "../dist/test-host.mjs";

const DIR = ".obsidian/plugins/pencils";
const manifest = (version) => JSON.stringify({ id: "pencils", version }), code = (version) => `var a="${version}";`;
const found = (files) => newVersion(memoryVault(Object.fromEntries(Object.entries(files).map(([name, text]) => [`${DIR}/${name}`, text]))).adapter, DIR, "0.25.12");

test("a newer version of the plugin is here only when Sync brought both files", async () => {
  assert.equal(await found({ "manifest.json": manifest("0.25.13"), "main.js": code("0.25.12") }), "", "only the manifest");
  assert.equal(await found({ "manifest.json": manifest("0.25.12"), "main.js": code("0.25.13") }), "", "only the code");
  assert.equal(await found({ "manifest.json": manifest("0.25.13") }), "", "the code is away for a moment");
  assert.equal(await found({ "manifest.json": manifest("0.25.13"), "main.js": code("0.25.13") }), "0.25.13");
});

test("the numbers of a version are numbers", async () => {
  for (const next of ["0.25.100", "0.26.0", "1.0.0"]) assert.equal(await found({ "manifest.json": manifest(next), "main.js": code(next) }), next);
  for (const old of ["0.25.12", "0.25.2", "0.24.99"]) assert.equal(await found({ "manifest.json": manifest(old), "main.js": code(old) }), "", old);
});

test("half a manifest, or none, is no new version", async () => {
  for (const text of [manifest("0.25.13").slice(0, 12), "", "{}", "null", '{"version":9}']) assert.equal(await found({ "manifest.json": text, "main.js": code("0.25.13") }), "", text);
  assert.equal(await found({}), "");
});
