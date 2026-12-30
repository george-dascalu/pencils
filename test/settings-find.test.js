import test from "node:test";
import assert from "node:assert/strict";
import { findSettings, SECTION_WORDS } from "../public/settings-find.js";
import { settingsPages, pagesFor, sectionFor } from "../public/settings-sections.js";

const entries = [
  { section: "teams", name: "People", text: "The people who can get cards in this project." },
  { section: "general", name: "Project colour", text: "" },
  { section: "personal", name: "Colour mode", text: "Light Dark System" },
  { section: "personal", name: "Theme", text: "Pencils Monokai Pro" },
  { section: "fields", name: "Priority", text: "" },
];
const names = (query) => findSettings(entries, query).map((e) => e.name);

test("a setting is found by its name first, then by its help and its choices", () => {
  assert.deepEqual(names("colour"), ["Colour mode", "Project colour"], "a name that starts with the word is first");
  assert.deepEqual(names("monokai"), ["Theme"], "a choice of the setting");
  assert.deepEqual(names("PRO"), ["Project colour", "People", "Theme"], "any case, the names before the help");
  assert.deepEqual(names("colour project"), ["Project colour"], "all the words, in any order");
  assert.deepEqual(names("  "), []);
  assert.deepEqual(names("zebra"), []);
});

test("each word list belongs to a section, and an old section has a new home", () => {
  const ids = settingsPages.map(([id]) => id);
  for (const id of Object.keys(SECTION_WORDS)) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(sectionFor("import", {})[0], "sources");
  assert.equal(sectionFor("no-such-section", {})[0], "personal");
  assert.equal(sectionFor("general", null)[0], "personal", "no project is open");
  assert.deepEqual(pagesFor({ personal: "ada" }).map(([id]) => id), ["personal", "boards", "bars", "hotkeys", "account", "trash", "backups", "diagnostics"]);
});
