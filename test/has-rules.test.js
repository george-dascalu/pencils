// A `:has()` rule can make the browser restyle far more than it changes (F0.23-76: each keystroke in
// the card editor restyled the whole page on iPad and phone). Two shapes cause it, and no stylesheet
// may hold either:
// - a `:has()` on `:root`, `html` or `body`: every change anywhere in the page then runs the check;
// - a `:has()` before a target that is "any element" (`*`, `:not(...)`): the check restyles every
//   element under the one that holds the `:has()`. Put the state on that element as an attribute
//   or give the target a class.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The compounds of one selector, split at its top-level combinators.
function compounds(selector) {
  const parts = [""];
  let depth = 0;
  for (const char of selector.trim()) {
    if ("([".includes(char)) depth++;
    if (")]".includes(char)) depth--;
    if (!depth && /[\s>+~]/.test(char)) { if (parts.at(-1)) parts.push(""); } else parts[parts.length - 1] += char;
  }
  return parts.filter(Boolean);
}
// Without its `:not(...)` groups and bare pseudo-classes, an "any element" target has nothing left.
const unbounded = (compound) => !compound.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "").replace(/::?[\w-]+(?![\w(-])/g, "").replace(/\*/g, "");
export function slowHas(selector) {
  const parts = compounds(selector);
  if (parts.some((part) => /^(:root|html|body)(?![\w-])/.test(part) && part.includes(":has("))) return "on the root";
  if (parts.slice(0, -1).some((part) => part.includes(":has(")) && unbounded(parts.at(-1))) return "any element";
  return "";
}
function selectors(css) {
  const found = [];
  for (const [, prelude] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?<=^|[{};])\s*([^{};@\s][^{};]*)\{/g)) {
    let depth = 0, from = 0;
    [...prelude].forEach((char, i) => {
      if ("([".includes(char)) depth++;
      if (")]".includes(char)) depth--;
      if (char === "," && !depth) { found.push(prelude.slice(from, i)); from = i + 1; }
    });
    found.push(prelude.slice(from));
  }
  return found.map((selector) => selector.trim()).filter((selector) => selector.includes(":has("));
}

test("the check sees both shapes and leaves bounded rules alone", () => {
  assert.equal(slowHas(":root:has(.main.project-main) #toasts"), "on the root");
  assert.equal(slowHas("body:has(dialog[open]) .topbar"), "on the root");
  assert.equal(slowHas('#view-content section:has(> .section-title > [aria-expanded="false"]) > :not(.section-title)'), "any element");
  assert.equal(slowHas(".panel:has(.open) > *"), "any element");
  assert.equal(slowHas(".panel:has(.open) :not(.a):first-child"), "any element");
  assert.equal(slowHas("#app:has(.main.project-main) ~ #toasts"), "");
  assert.equal(slowHas(".row:has(select:disabled) select"), "");
  assert.equal(slowHas(".row:has(select:enabled):hover > :is(.field-chip, .task-assignee)"), "");
  assert.equal(slowHas('html[data-item-window] .document-tab:not(:has(> [aria-current="page"]))'), "");
  assert.equal(slowHas(":root[data-fields-off~=\"start\"] label.field:has(> input)"), "");
  assert.deepEqual(selectors("a:has(b) > c, d { x: y } @media (max-width: 1px) { e:has(f) g { x: y } } h { x: y }"), ["a:has(b) > c", "e:has(f) g"]);
});

test("no stylesheet in public/ holds a :has() rule that restyles the page", () => {
  const found = [];
  for (const file of fs.readdirSync("public").filter((name) => name.endsWith(".css")))
    for (const selector of selectors(fs.readFileSync(`public/${file}`, "utf8"))) {
      const why = slowHas(selector);
      if (why) found.push(`${file}: ${why}: ${selector}`);
    }
  assert.deepEqual(found, []);
});
