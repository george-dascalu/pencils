import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// markdown.js imports its libraries by their served paths. The stubs keep the HTML that marked
// writes, so the test needs no DOM.
const data = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const stubs = {
  "/vendor/marked.js": import.meta.resolve("marked"),
  "/vendor/purify.js": data("export default { sanitize: (html) => ({ html, querySelectorAll: () => [] }) };"),
};
registerHooks({
  resolve: (specifier, context, next) => stubs[specifier] ? { url: stubs[specifier], shortCircuit: true } : next(specifier, context),
});
globalThis.document = { createElement: () => ({ append(fragment) { this.innerHTML = fragment.html; } }) };

const { createMarkdown } = await import("../public/markdown.js");
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const title = 'R&D <plan> "v2" (a_b) \\ done';
const state = {
  project: { id: "p-1" },
  tasks: [{ id: "t-1", title: "Shared name", project: "p-1" }],
  documents: [
    { id: "d-1", title },
    { id: "d-2", title: "Shared name" },
    { id: "d-3", title: "Programme outline" },
  ],
};
const render = createMarkdown({ state, esc });
const link = (id) => new RegExp(`<button[^>]*data-action="note-open" data-kind="document" data-id="${id}" data-project="p-1"`);

test("a [[title]] of a project document is a link to the document", () => {
  assert.match(render("[[Programme outline]]"), link("d-3"));
  const special = render(`[[${title}]]`);
  assert.match(special, link("d-1"));
  assert.ok(special.includes(`>${esc(title)}</button>`), special);
});

test("a document link works in a table cell, where marked unescapes \\|", () => {
  const table = render("| A |\n| --- |\n| [[Programme outline\\|the outline]] |");
  assert.match(table, link("d-3"));
  assert.ok(table.includes(">the outline</button>"), table);
  // \\| ends the cell for marked, so no link exists.
  assert.doesNotMatch(render("| A |\n| --- |\n| [[Programme outline\\\\|the outline]] |"), /<button/);
});

test("a card keeps its link before a document of the same name, and an unknown name stays unresolved", () => {
  assert.match(render("[[Shared name]]"), /data-action="note-open" data-id="t-1"/);
  assert.match(render("[[Nothing here]]"), /class="unresolved-link"/);
});

test("the files of a card come from the card's own project (F0.24-59)", () => {
  assert.match(render("![[attachments/a-1.png]]"), /src="\/api\/projects\/p-1\/attachments\/a-1\.png"/);
  assert.match(render("![[attachments/a-1.png]]", "p-2"), /src="\/api\/projects\/p-2\/attachments\/a-1\.png"/);
  assert.match(render("![[attachments/a-1.png]]"), /p-1/, "the next text is of the open project again");
});
