import test from "node:test";
import assert from "node:assert/strict";
import { documentHeadings, documentSection, documentReference, resolveDocument, resolveCard, obsidianDocumentURI, vaultPath } from "../public/document-model.js";

test("document references resolve stable vault paths and avoid ambiguous titles", () => {
  const a = { id: "d-a", file: "Projects/p-a/documents/d-a.md", title: "Brief" };
  const b = { id: "d-b", file: "Projects/p-a/documents/d-b.md", title: "Brief" };
  // No folder in a new link: a project folder can get another name (F0.24-93).
  assert.equal(documentReference(a), "d-a");
  assert.equal(resolveDocument("Projects/p-a/documents/d-a#Goals|Plan", [a, b]), a);
  assert.equal(resolveDocument("d-a.md", [a, b]), a);
  assert.equal(resolveDocument("Brief", [a, b]), null);
  assert.equal(resolveDocument("brief", [a]), a);
  assert.equal(resolveDocument(a.file.replace(/\.md$/, ''), [a, b]), a);
  assert.equal(resolveDocument(a.file.replace(/\.md$/, ''), [a, { ...b, aliases: [a.id] }]), a);
  assert.equal(resolveDocument('Unrelated', [a, b]), null);
  assert.equal(resolveDocument('Nickname', [{ ...a, aliases: ['Nickname'] }]).id, a.id);
});

test("a link has the name of the file, so it opens in Obsidian too", () => {
  const a = { id: "d-a", file: "Projects/p-a/documents/d-a.md", on_disk: "Projects/Garden/documents/Brief.md", title: "Brief" };
  const b = { ...a, id: "d-b", file: "Projects/p-a/documents/d-b.md", on_disk: "Projects/Garden/documents/Brief 2.md" };
  assert.deepEqual([a, b].map(documentReference), ["Brief", "Brief 2"]);
  assert.equal(documentReference({ ...a, on_disk: "Projects/Garden/documents/Plan #2.md" }), "d-a", "a link cannot hold this name");
  for (const text of ["Brief", "brief.md", "Projects/Garden/documents/Brief#Goals|the goals", "d-a"]) assert.equal(resolveDocument(text, [b, a]), a, text);
  assert.equal(resolveDocument("Brief 2", [a, b]), b);
  const other = { ...b, title: "d-a", on_disk: "Projects/Garden/documents/d a.md" };
  assert.equal(resolveDocument("d-a", [other, a]), a, "the ID comes first");
  const card = { id: "t-9", file: "Projects/p-a/tasks/t-9.md", on_disk: "Projects/Garden/tasks/Brief.md", title: "Brief" };
  assert.deepEqual([resolveDocument("Brief", [b], [card]), resolveDocument("Brief", [a], [card])?.id, resolveDocument("Brief", [b])?.id], [null, "d-a", "d-b"], "the name of a file comes before a title");
  const dig = { id: "t-1", key: "WEB-1", aliases: ["WEB-1", "Dig"], file: "Projects/p-a/tasks/t-1.md", on_disk: "Projects/Garden/tasks/Dig.md" };
  const two = { ...dig, id: "t-2", key: "WEB-2", aliases: ["WEB-2", "Dig"], on_disk: "Projects/Garden/tasks/Dig 2.md" };
  assert.deepEqual(["Dig", "dig 2", "WEB-2", "t-2"].map((text) => resolveCard(text, [two, dig])), [dig, two, two, two]);
});

test("outline and heading transclusions ignore fenced code and include nested sections", () => {
  const text = "# One\nBody\n```md\n# Not a heading\n```\n## Child\nDetails\n# Two\nEnd";
  assert.deepEqual(documentHeadings(text).map(h => h.title), ["One", "Child", "Two"]);
  assert.equal(documentSection(text, "#One"), text.slice(0, text.indexOf("# Two")));
  assert.equal(documentSection(text, "#Child"), "## Child\nDetails\n");
  assert.equal(documentSection(text, "#Unknown"), "");
  assert.deepEqual(documentHeadings('````\n```\n# Not a heading\n~~~~\n````\n# Yes').map(h => h.title), ['Yes']);
});

test("Obsidian URI opens the exact file and safely encodes device vault names and folders", () => {
  const record = { file: "Projects/p-a/documents/d-a.md" };
  const value = obsidianDocumentURI(record, { vault: "My & work #vault", folder: "Work notes/Pencils" });
  const url = new URL(value);
  assert.equal(url.protocol, "obsidian:");
  assert.equal(url.searchParams.get("vault"), "My & work #vault");
  assert.equal(url.searchParams.get("file"), "Work notes/Pencils/Projects/p-a/documents/d-a.md");
  // The folder of a project can have any name.
  assert.equal(new URL(obsidianDocumentURI(record, { vault: "Work", folder: "Pencils", place: "Projects/Garden $& shed" })).searchParams.get("file"), "Pencils/Projects/Garden $& shed/documents/d-a.md");
  // The name of the file comes from the record, and the folder from the project: the folder can have a new name that the record does not know.
  const named = { ...record, on_disk: "Projects/Old name/documents/Brief.md" };
  assert.equal(new URL(obsidianDocumentURI(named, { vault: "Work", folder: "", place: "Projects/Garden" })).searchParams.get("file"), "Projects/Garden/documents/Brief.md");
  assert.equal(vaultPath({ file: "Projects/p-a/tasks/t-1.md", on_disk: "Projects/Old name/tasks/Dig.md" }, "Projects/Garden"), "Projects/Garden/tasks/Dig.md");
  assert.equal(obsidianDocumentURI(record, {}), "");
  assert.throws(() => obsidianDocumentURI(record, { vault: "Work", folder: "../../Other" }));
  assert.throws(() => obsidianDocumentURI(record, { vault: 'Work', folder: '..' }), /Use a folder inside/);
  assert.throws(() => obsidianDocumentURI({file:''}, {vault:'Work'}), /no valid vault path/);
  assert.throws(() => obsidianDocumentURI({file:'../Outside.md'}, {vault:'Work'}), /no valid vault path/);
});
import { documentOutline } from "../public/document-model.js";
test("outline groups headings under their nearest ancestor, including skipped levels", () => {
  const tree = documentOutline("# Root\n### Child\n##### Deep\n## Sibling\n# Next\n```\n# Not a heading\n```");
  assert.deepEqual(tree.map(h => h.title), ["Root", "Next"]);
  assert.deepEqual(tree[0].children.map(h => h.title), ["Child", "Sibling"]);
  assert.equal(tree[0].children[0].children[0].title, "Deep");
});

test("card mentions resolve by key, an older key, id or alias", () => {
  const card = { id: "t-1", key: "WEB-12", aliases: ["WEB-12", "Fix login", "OLD-3"], title: "Fix login" };
  const tasks = [card, { id: "t-2", key: "WEB-13", aliases: ["WEB-13", "Other"], title: "Other" }];
  assert.equal(resolveCard("WEB-12", tasks), card);
  assert.equal(resolveCard("web-12|the login fix", tasks), card);
  assert.equal(resolveCard("OLD-3", tasks), card);
  assert.equal(resolveCard("Projects/p-a/tasks/t-1.md", tasks), card);
  assert.equal(resolveCard("fix login", tasks), card, "titles resolve through aliases, as in Obsidian");
  // The name of a file from before the card got another title, in a comment or on a board (F0.25-23).
  for (const text of ["WEB-12 An earlier title", "../tasks/WEB-12 An earlier title.md#Plan|the fix", "old-3 An earlier title"]) assert.equal(resolveCard(text, tasks), card, text);
  const spare = { id: "t-9", key: "WEB-90", title: "WEB-12 spare part", aliases: [] };
  assert.equal(resolveCard("WEB-12 spare part", [card, spare]), spare, "a title goes before the ID at its start");
  for (const text of ["WEB-123 Another card", "WEB-12x", "The WEB-12 fix"]) assert.equal(resolveCard(text, tasks), null, text);
  assert.equal(resolveCard("Missing", tasks), null);
  assert.equal(resolveCard("", tasks), null);
  assert.equal(resolveCard('t-solo', [{ id: 't-solo', key: '', aliases: [] }]).id, 't-solo');
  assert.equal(resolveCard('KEY-1', [{ id: 't-solo', key: 'KEY-1', aliases: [] }]).id, 't-solo');
});
