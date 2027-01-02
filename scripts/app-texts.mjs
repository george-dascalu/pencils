// Every text that a person sees in the app, from the source: strings, templates, and the text and labels of their HTML.
// `node scripts/app-texts.mjs [file...]` prints them, one on each line. `test/app-texts.test.js` checks their style.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parser } from "@lezer/javascript";

const root = fileURLToPath(new URL("..", import.meta.url)), FOLDERS = ["public", "server", "plugin/src", "desktop"];
const LABEL = /\b(?:title|aria-label|aria-description|placeholder|alt|data-tip|data-placeholder|data-select-(?:empty|search|(?:search|filter|item)-label))="([^"]*)"/g;
const INLINE = "(?:b|strong|em|code|kbd|i|a|span)", ESCAPES = { n: "\n", t: "\t" };
const plain = (text) => text.replace(/\\(?:u\{?([0-9a-fA-F]+)\}?|x([0-9a-fA-F]{2})|([\s\S]))/g, (all, u, x, one) => one ? ESCAPES[one] ?? one : String.fromCodePoint(parseInt(u || x, 16)));

const clean = (text) => text.replace(/&(nbsp|amp|hellip|rsquo);/g, (all, key) => ({ nbsp: " ", amp: "&", hellip: "…", rsquo: "’" })[key]).replace(/\s+/g, " ").trim();
const inHTML = (text) => [...[...text.matchAll(LABEL)].map(([, label]) => label), ...text.replace(/<!--[\s\S]*?-->|<(script|style|svg)\b[\s\S]*?<\/\1>/g, " ").replace(new RegExp(`(</${INLINE}>)(?=<${INLINE}\\b)`, "g"), "$1<br>").replace(new RegExp(`</?${INLINE}\\b[^>]*>`, "g"), "").split(/<[^>]*>/)];

// The texts of one source as { line, text }. A value inside a template is {}.
export function textsIn(source) {
  const found = [], ts = parser.configure({ dialect: "ts" });
  ts.parse(source).iterate({
    enter({ name, from, to, node }) {
      if (name !== "String" && name !== "TemplateString") return;
      if (/^(Import|Export)Declaration$/.test(node.parent?.name)) return;
      let text = "", at = from + 1;
      for (let child = node.firstChild; child; child = child.nextSibling) if (child.name === "Interpolation") { text += `${source.slice(at, child.from)}{}`; at = child.to; }
      text = plain(text + source.slice(at, to - 1));
      const line = source.slice(0, from).split("\n").length;
      for (const one of /<\/?[a-z][\w-]*[\s>]/i.test(text) || text.search(LABEL) >= 0 ? inHTML(text) : [text]) if (isText(clean(one))) found.push({ line, text: clean(one) });
    },
  });
  return found;
}
// A label or a sentence, and not a selector, a class list, a query, CSS or code.
const isText = (text) => /[a-z]{2}/.test(text) && (/^["“(]?[A-Z{][^\s]*(\s|[a-z]*[….!?]?$)/.test(text) || /[a-z]{2,} [a-z]{2,} [a-z]+.*[.!?…]$|^\([a-z]+ [a-z]+ .*\)$/.test(text))
  && !/^[A-Z][a-z]+(?:[A-Z][a-z]+)+$|:not\(|^(SELECT|INSERT|UPDATE|DELETE|CREATE|PRAGMA|ALTER|WITH|DROP|BEGIN) |=>|\(\)|===|&&|\|\||[{;]\s*[\w-]+:\s*[^;{}]+[;}]|^\{\}\S*$/.test(text);

export function files() {
  const all = [], walk = (folder) => { for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) { const file = `${folder}/${entry.name}`; if (entry.isDirectory()) { if (!/\/(vendor|shims|node_modules|dist)$/.test(file)) walk(file); } else if (/\.(js|mjs|cjs|ts|html)$/.test(file) && !/\.(min|d)\./.test(file) && !(file.endsWith(".js") && fs.existsSync(path.join(root, file.replace(/\.js$/, ".ts"))))) all.push(file); } };
  FOLDERS.forEach(walk);
  return all.sort();
}
export function textsOf(file) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  return file.endsWith(".html") ? inHTML(source).map(clean).filter(isText).map((text) => ({ line: source.split("\n").findIndex((one) => one.includes(text)) + 1, text })) : textsIn(source);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const file of process.argv.length > 2 ? process.argv.slice(2) : files()) for (const { line, text } of textsOf(file)) console.log(`${file}:${line}\t${text}`);
