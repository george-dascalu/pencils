// F0.23-70: AGENTS.md had 7,483 words, read in full by every session and subagent, most of them
// about views the task did not touch. The rules of each area now live in docs/rules/, and this
// test keeps the root file short and its list of area files complete.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const root = fs.readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
const areaFiles = fs.readdirSync(new URL("../docs/rules/", import.meta.url)).filter((name) => name.endsWith(".md")).map((name) => `docs/rules/${name}`).sort();

test("AGENTS.md names every area rule file, and every file it names exists", () => {
  const named = [...new Set(root.match(/docs\/rules\/[\w-]+\.md/g))].sort();
  assert.deepEqual(named, areaFiles);
});

test("AGENTS.md stays short: a rule for one area goes in that area's file", () => {
  const words = root.split(/\s+/).filter(Boolean).length;
  assert.ok(words <= 3600, `AGENTS.md has ${words} words; move the rules of one area to its file in docs/rules/`);
});

test("an area file holds rules, and says where the rules for every area are", () => {
  for (const file of areaFiles) {
    const text = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(text, /^# .+: rules\n/, file);
    assert.ok(text.includes("`AGENTS.md`"), `${file} points back to AGENTS.md`);
    assert.ok(/^- /m.test(text), `${file} has rules`);
  }
});
