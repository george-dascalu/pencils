// Owner request, 30 December 2026: each part of the app wears the chosen theme. A stylesheet paints
// with the shared colour tokens (--ink, --muted, --line, --surface and the others that themes.css
// sets), never with a colour of the Pencils theme: a fixed one stays the same in every other theme.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Colours that are content or a meaning of their own, the same in every theme.
const FIXED = [
  /^\.color-(picker|plane|custom|swatch)/, // the colours a person picks from
  /^\.(board-node\.sticky|sticky-drop-preview)$/, // a sticky note is yellow paper with dark ink
  /^\[data-theme="dark"\] \.board-node:is\(\.sticky, \.shape\)$/,
  /^\.board-node\.shape$/, // a drawn shape, whose own colours come with the board
  /^\.task-type\./, // a card type's own colour, a project setting
  /^\.tag-chip\[style\]$/, // dark ink on the tag's own pale colour
  /^\.home-web$|iframe$|^#offline-canvas$|^\.sketch-canvas$|^img\[data-document-sketch\]$|^\.document-prose \[data-document-diagram\]$/, // a web page, a file, a sketch or a diagram is on white paper
  /alignment-guides|connector-selection/, // guide lines that must differ from every theme colour
  /(^|\s)mark$|\.document-highlight-text$|\.document-find-match$|\.document-comment-(mark|quote)$/, // a highlighter is yellow
  /warning|connection-banner|draft-notice|danger|overdue|error/, // warnings and errors
];
const PAINT = /(?:^|[;\s])((?:background|border|outline|text-decoration|box-shadow)[\w-]*|color|fill|stroke|accent-color|caret-color|--[\w-]+)\s*:\s*([^;]+)/g;

/* The fixed colours in a value: white or black alone, or almost solid, each hex with a tint, each solid
   grey, and each rgb() or hsl(). A white or black inside color-mix(), or a see-through one (a shade, a
   divider on a dark bar), has none. */
function fixedColours(value) {
  const plain = value.replace(/var\((?:[^()]|\([^()]*\))*\)/g, "");
  const found = /^(white|black|#fff[4-9a-f]?|#ffffff(?:[4-9a-f].)?|#000(?:000)?)\b/i.test(plain.trim()) ? [plain.trim().split(/\s/)[0]] : [];
  if (/\b(solid|dashed|dotted|double)\s+(white|black|#fff(?:fff)?|#000(?:000)?)\b/i.test(plain)) found.push("white or black line");
  for (const [, name] of plain.matchAll(/\b((?:rgb|hsl)a?)\((?![^)]*\/)/gi)) found.push(`${name}()`);
  for (const [hex] of plain.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
    const full = hex.length < 6 ? [...hex.slice(1, 4)].map((c) => c + c).join("") : hex.slice(1, 7);
    const parts = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    const solid = hex.length === 4 || hex.length === 7;
    if (Math.max(...parts) !== Math.min(...parts) || (solid && parts[0] > 0 && parts[0] < 255)) found.push(hex);
  }
  return found;
}

test("the check sees a fixed colour, and lets a token and a shade pass", () => {
  assert.deepEqual(fixedColours("#fdfdf9"), ["#fdfdf9"]);
  assert.deepEqual(fixedColours("white"), ["white"]);
  assert.deepEqual(fixedColours("#fffffff5"), ["#fffffff5"]);
  assert.deepEqual(fixedColours("1px solid #e2e6da"), ["#e2e6da"]);
  assert.deepEqual(fixedColours("2px solid white"), ["white or black line"]);
  assert.deepEqual(fixedColours("#777"), ["#777"]);
  assert.deepEqual(fixedColours("rgb(200, 210, 190)"), ["rgb()"]);
  assert.deepEqual(fixedColours("0 6px 20px rgb(0 0 0 / 0.12)"), []);
  assert.deepEqual(fixedColours("var(--surface, #edf1e7)"), []);
  assert.deepEqual(fixedColours("color-mix(in srgb, #fff 88%, var(--side))"), []);
  assert.deepEqual(fixedColours("1px solid #ffffff13"), []);
});

test("every stylesheet paints with the theme's colours", () => {
  const found = [];
  for (const file of fs.readdirSync("public").filter((f) => f.endsWith(".css") && f !== "themes.css")) {
    const css = fs.readFileSync(`public/${file}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim().replace(/\s+/g, " ");
      const parts = selector.split(/,(?![^(]*\))/).map((part) => part.trim());
      if (parts.every((part) => FIXED.some((allowed) => allowed.test(part)))) continue;
      for (const [, property, value] of m[2].matchAll(PAINT)) {
        if (property.startsWith("--") && selector.includes(":root")) continue; // where the tokens get their colours
        if (property === "box-shadow" && /#[0-9a-f]{6}[0-3][0-9a-f]\b/i.test(value)) continue; // a soft shadow
        for (const colour of fixedColours(value)) found.push(`${file}:${css.slice(0, m.index + m[1].length).split("\n").length} ${selector} { ${property}: ${colour} }`);
      }
    }
  }
  assert.deepEqual(found, []);
});
