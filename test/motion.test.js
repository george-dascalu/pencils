// The motion rules (F0.24-30, docs/rules/navigation.md): three times and three curves for the whole
// app, set once in controls.css. A stylesheet names them and never writes a time of its own.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOTION } from "../public/motion.js";

const css = (file) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const TIMES = { quick: "100ms", menu: "160ms", panel: "240ms" };
const CURVES = { enter: "cubic-bezier(0, 0, 0.2, 1)", leave: "cubic-bezier(0.4, 0, 1, 1)", move: "cubic-bezier(0.4, 0, 0.2, 1)" };

// What shows that something goes on or was just done, and not a change of the page: these keep their own time.
const FEEDBACK = /boot-|^#loading-bar|task-reorder-moved|participant-cursor|stroke-dashoffset|home-ring|progress-ring|capacity-ring/;

test("the three times and three curves are the same for stylesheets and scripts", () => {
  const root = css("controls.css");
  for (const [name, value] of Object.entries(TIMES)) {
    assert.match(root, new RegExp(`--motion-${name}: ${value};`));
    assert.equal(MOTION[name], parseInt(value, 10));
  }
  for (const [name, value] of Object.entries(CURVES)) {
    assert.ok(root.includes(`--ease-${name}: ${value};`), name);
    assert.equal(MOTION[`ease${name[0].toUpperCase()}${name.slice(1)}`], value);
  }
});

test("no stylesheet has a time or a curve of its own", () => {
  const own = [];
  for (const file of fs.readdirSync(new URL("../public/", import.meta.url)).filter((f) => f.endsWith(".css")))
    for (const [, selector, body] of css(file).matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      if (FEEDBACK.test(selector.trim())) continue;
      for (const [, property, value] of body.matchAll(/(?:^|[;\s])((?:transition|animation)[\w-]*)\s*:\s*([^;]+)/g))
        if (/(?<![\w.])(?!0m?s\b)\d*\.?\d+m?s\b|cubic-bezier|\bease\b|ease-(in|out)\b/.test(value.replace(/var\([^)]*\)/g, "").replace(/\b0?\.0*1m?s\b/g, ""))) own.push(`${file}: ${selector.trim().slice(0, 80)} { ${property}: ${value.trim()} }`);
    }
  assert.deepEqual(own, []);
});

test("no script gives an animation a time of its own", () => {
  const own = [];
  for (const file of fs.readdirSync(new URL("../public/", import.meta.url)).filter((f) => f.endsWith(".js") && f !== "motion.js"))
    for (const [found] of fs.readFileSync(new URL(`../public/${file}`, import.meta.url), "utf8").matchAll(/\.animate\([^\n]*?duration: ?\d+[^\n]*/g)) own.push(`${file}: ${found.slice(0, 120)}`);
  assert.deepEqual(own, []);
});
