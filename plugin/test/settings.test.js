import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFolder } from "../dist/test-host.mjs";

test("the folder of the setting is a folder in the vault that is not hidden", () => {
  assert.equal(cleanFolder("Pencils"), "Pencils");
  assert.equal(cleanFolder("Work/Pencils/"), "Work/Pencils");
  assert.equal(cleanFolder(" //Work//Pencils "), "Work/Pencils");
  for (const wrong of ["", "  ", "/", ".obsidian", "a/.b", "../x", "a/../b"]) assert.equal(cleanFolder(wrong), null, JSON.stringify(wrong));
});
