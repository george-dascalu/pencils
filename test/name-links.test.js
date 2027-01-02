// A link follows the file that it names when this file gets another name (F0.24-94).
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { resolveCard, resolveDocument, documentReference } from "../public/document-model.js";
import { relink } from "../server/names.js";
import { Store } from "../server/store.js";
import { read, vault } from "./vault.js";

const body = async (store, project, { id }) => (await store.read(store.file(project.id, "documents", id))).body.trim();

test("a card and a document with one title have two names, so a link has one target", async (t) => {
  const { store, make, card, document, change, names } = await vault(t), project = await make("Garden"), brief = await document(project, "Brief"), other = await card(project, "Brief"), links = await document(project, "Links", "[[Brief|Brief]] [[GARDEN-1 Brief]]");
  assert.deepEqual([await names("Projects/Garden/documents"), await names("Projects/Garden/tasks")], [["Brief.md", "Links.md"], ["GARDEN-1 Brief.md"]]);
  await change(brief, { title: "Design brief" });
  assert.equal(await body(store, project, links), "[[Design brief|Brief]] [[GARDEN-1 Brief]]");
  await change(other, { title: "Dig" });
  assert.equal(await body(store, project, links), "[[Design brief|Brief]] [[GARDEN-1 Dig]]");
  // A new title that another file had as its name for a moment.
  await card(project, "Plan");
  await change(brief, { title: "Plan" });
  await change(brief, { title: "Planning" });
  assert.equal(await body(store, project, links), "[[Planning|Brief]] [[GARDEN-1 Dig]]");
});

test("the notes that link to a card are found by the name of its file, also by one from before a new title", async (t) => {
  const { store, make, card, document, change, at } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), brief = await document(project, "Brief"), twin = await document(project, "Brief");
  await fs.mkdir(at("Projects/Garden/notes"));
  const note = `Projects/${project.id}/notes/Plan.md`, found = async (one, text) => { await fs.writeFile(at("Projects/Garden/notes/Plan.md"), text); return (await store.canvasBacklinks(project.id, one.file)).some(({ file }) => file === note); };
  for (const text of ["[[GARDEN-1 Dig]]", "[[GARDEN-1 Dig|the work]]", "[[Projects/Garden/tasks/GARDEN-1 Dig]]", "[[GARDEN-1]]", "[[Dig]]"]) assert.equal(await found(dig, text), true, text);
  assert.deepEqual([await found(twin, "[[Brief 2]]"), await found(brief, "[[Brief 2]]")], [true, false]);
  await change(dig, { title: "Plant" });
  for (const text of ["[[GARDEN-1 Dig]]", "[[GARDEN-1 Plant]]"]) assert.equal(await found(dig, text), true, text); // a note is not a card or a document, so its link stays as it is
  for (const text of ["[[GARDEN-12 Dig]]", "[[House/GARDEN-1 Dig]]", "GARDEN-1 Dig"]) assert.equal(await found(dig, text), false, text);
});

test("a document has the name that a card needs: the card gets a number, and keeps it until its title changes", async (t) => {
  const { make, card, document, change, names } = await vault(t), project = await make("Garden"), files = () => names("Projects/Garden/tasks"), first = await document(project, "GARDEN-1 Dig"), dig = await card(project, "Dig");
  assert.deepEqual(await files(), ["GARDEN-1 Dig 2.md"]);
  await change(dig, { title: "dig" });
  await change(dig, { title: "Dig?", body: "More" });
  assert.deepEqual(await files(), ["GARDEN-1 Dig 2.md"], "a change of only the case keeps the file");
  await change(first, { title: "Plan" });
  await change(dig, { body: "Much more" });
  assert.deepEqual(await files(), ["GARDEN-1 Dig 2.md"], "also when the document has another name");
  await change(dig, { title: "Plant" });
  assert.deepEqual(await files(), ["GARDEN-1 Plant.md"]);
  await change(dig, { title: "Dig" });
  assert.deepEqual(await files(), ["GARDEN-1 Dig.md"]);
});

test("a card and a document with one name from a person: the link belongs to the document, as in the app", async (t) => {
  const { store, make, card, document, change, rename } = await vault(t), project = await make("Garden"), brief = await document(project, "Brief"), dig = await card(project, "Dig"), links = await document(project, "Links", "[[Same]]");
  await rename("Projects/Garden/documents/Brief.md", "Projects/Garden/documents/Same.md");
  await change(dig, { title: "Same" });
  await rename("Projects/Garden/tasks/GARDEN-1 Same.md", "Projects/Garden/tasks/Same.md");
  await change(dig, { title: "Dig again" });
  assert.equal(await body(store, project, links), "[[Same]]");
  assert.ok(brief.id);
});

test("each form of a link follows a new title, and the rest of the text stays", async (t) => {
  const { store, make, card, document, change, before } = await vault(t), project = await make("Garden"), dig = await before(await card(project, "Dig")), brief = await document(project, "The brief");
  const text = (card, document, folder, encoded = document.replaceAll(" ", "%20")) => [
    `[[${card}]] [[ ${card} ]] ![[${card}#Plan]] [[${card}|Dig]] [[${card}.md]]`,
    `[[../tasks/${card}]] [[tasks/${card}|x]] [[./${document}]] [[Projects/${folder}/tasks/${card}]]`,
    `[a](${encoded}.md) [b](<${document}.md>) [c](../tasks/${card}.md#Plan) [d](../documents/${encoded}.md "Title") [e](/Projects/${folder.replace(" ", "%20")}/tasks/${card}.md)`,
    `| a | b |\n|---|---|\n| [[${card}\\|Dig]] | [[${document}\\|The brief]] |`,
    "`[[Dig]]` ``a ` [[Dig]]`` [[Digging]] [f](https://example.com/Dig.md) [g](Dig.txt) [[Dig",
    "```sh\nif [[ Dig ]]; then echo '[[Dig]]'; fi\n```",
    "> ~~~\n> [[Dig]] [x](../tasks/Dig.md)\n> ~~~",
    `1. \`\`\`\n   [[Dig]]\n   \`\`\`\n2. [[${card}]]`,
    "````\n```\n[[Dig]]\n````",
    `\\\`[[${card}]] not code \\[[Dig]] \\\\[[${card}]]`,
    "Use \\` here: `[[Dig]]`",
    "A command:\n\n    if [[ Dig ]]; then\n\n\t[[Dig]]\n    fi",
    `- item\n\n    [[${card}]] in the item\n\n  more\n\n    [[${card}]]`,
    `![a](Projects/${folder.replace(" ", "%20")}/attachments/a-1.png) ![[Projects/${folder}/attachments/a-1.png]] [b](../attachments/Dig.png)`,
    "A command:\n\n    ```\n    [[Dig]]\n\nAfter it.",
    `[[${card}]] after the command`,
    "# A command\n    [[Dig]]\n",
    `![a](Projects/${folder.replace(" ", "%20")}/attachments/a%23b.png)`,
    `[[${card}]] the end`,
    "```\n[[Dig]] not closed",
  ].join("\n\n");
  const links = await document(project, "Links", text("Dig", "The brief", "Garden"));
  await change(dig, { title: "Plant (50% off)" });
  await change(brief, { title: "Design" });
  await change(project, { title: "Big garden" });
  const check = async (name, encoded) => assert.deepEqual((await body(store, project, links)).split("\n"), text(name, "Design", "Big garden").replaceAll(/(?<=\]\([^)]*)GARDEN-1 [^.]*(?=\.md)/g, encoded).split("\n"));
  await check("GARDEN-1 Plant (50% off)", "GARDEN-1%20Plant%20%2850%25%20off%29");
  // Now each link has the new form, with the ID, and it follows once more.
  await change(dig, { title: "Mow it" });
  await check("GARDEN-1 Mow it", "GARDEN-1%20Mow%20it");
  await change(dig, { title: "Plant (50% off)" });
  const { tasks, documents } = await store.snapshot(project.id);
  assert.equal(resolveCard("../tasks/GARDEN-1 Plant (50% off)", tasks).id, dig.id);
  assert.equal(resolveDocument("./Design", documents).id, brief.id);
});

test("a strange text does not stop the app: the search for links takes no more than a moment", () => {
  const long = 200_000, slow = [];
  for (const part of ["[[", "[[a ", "[[a|", "](", "](a", "](<a", "](a.md \"", "`", "` ``", "> ", "- ", "1. ", "```\n", "````\n```\n", "~~~~a\n~~~\n", "\n", " \n", " ", "a"]) for (const first of ["", "[[", "](", "](<", "`", "```\n"]) {
    const text = first + part.repeat(long / part.length), from = performance.now();
    relink(text, () => null);
    if (performance.now() - from > 1000) slow.push(`${first}${part}`);
  }
  assert.deepEqual(slow, []);
});

test("a title that ends like the name of a file gives a name that a link finds", async (t) => {
  const { store, make, document, names } = await vault(t), project = await make("Garden"), one = await document(project, "README.md");
  await document(project, "plan.canvas.md");
  assert.deepEqual(await names("Projects/Garden/documents"), ["README.md", "plan.md"]);
  const { documents } = await store.snapshot(project.id), record = documents.find(({ id }) => id === one.id);
  assert.equal(resolveDocument(documentReference(record), documents).id, one.id);
});

test("the script keeps the target of each link, also of a card and a document with one title", async (t) => {
  const { root, store, make, card, document } = await vault(t);
  store.givesNames = false;
  const project = await make("Garden"), dig = await card(project, "Brief"), brief = await document(project, "Brief"), links = await document(project, "Links", `[[${brief.id}]] and [[${dig.id}|the card]] and [x](../tasks/${dig.id}.md)\n\n\`[[${brief.id}]]\``);
  for (const [folder, { id }] of [["tasks", dig], ["documents", brief], ["documents", links]]) { const file = path.join(root, "Projects", project.id, folder, `${id}.md`); await fs.writeFile(file, (await read(file)).replace(/^saved_as: .*\n/m, "")); }
  store.close();
  const copy = `${root}-copy`, script = new URL("../scripts/readable-names.mjs", import.meta.url).pathname, run = (...more) => new Promise((done) => execFile(process.execPath, [script, root, ...more], (error, out, problem) => done({ code: error?.code ?? 0, out, problem })));
  t.after(() => fs.rm(copy, { recursive: true, force: true }));
  // The vault itself, through a link, is no copy.
  await fs.symlink(root, copy);
  assert.match((await run("--apply", "--copy", copy)).problem, /outside/);
  await fs.rm(copy);
  const done = await run("--apply", "--copy", copy);
  assert.deepEqual([done.code, done.problem], [0, ""]);
  const now = new Store(root), { tasks, documents } = await now.snapshot(project.id), [, one, two, three, code] = /^\[\[(.+?)\]\] and \[\[(.+?)\|the card\]\] and \[x\]\((.+?)\)\n\n`\[\[(.+?)\]\]`/.exec(await body(now, project, links));
  assert.deepEqual([resolveDocument(one, documents, tasks)?.id, resolveDocument(two, documents, tasks), resolveCard(two, tasks)?.id, resolveCard(decodeURIComponent(three), tasks)?.id, code], [brief.id, null, dig.id, dig.id, brief.id]);
  assert.notEqual(one, brief.id);
  now.close();
});

test("a document that links to itself follows its new title in the same save, also with a new text", async (t) => {
  const { store, make, document, change } = await vault(t), project = await make("Garden"), brief = await document(project, "Brief", "See [[Brief#Top]].");
  const { revision } = await change(brief, { title: "Plan", body: "See [[Brief#Top]] again." });
  assert.equal(await body(store, project, brief), "See [[Plan#Top]] again.");
  assert.equal(revision, (await store.read(store.file(project.id, "documents", brief.id))).revision, "the page can save again");
});

test("a canvas from Obsidian that a person imports shows the cards of its project, and no card of another one", async (t) => {
  const { store, make, card, rename } = await vault(t), project = await make("Garden"), other = await make("House"), dig = await card(project, "Dig");
  await card(other, "Paint");
  const node = (id, file) => ({ id, type: "file", file, x: 0, y: 0, width: 200, height: 90 });
  const made = await store.mutate(() => store.createBoard(project.id, { title: "From Obsidian", canvas: { nodes: [node("n1", "Projects/Garden/tasks/GARDEN-1 Dig.md"), node("n2", "Projects/House/tasks/HOUSE-1 Paint.md")], edges: [] } }));
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/My digging.md");
  const { nodes } = (await store.snapshot(project.id)).boards.find(({ id }) => id === made.id);
  for (const all of [made.nodes, nodes]) assert.deepEqual(all.map(({ task }) => task), [dig.id, undefined]);
});

test("an answer about a whole project that a new name interrupts is read again", async (t) => {
  const { store, make, card } = await vault(t), project = await make("Garden"), { readProject } = store;
  await card(project, "Dig");
  let times = 0;
  store.readProject = async function (...values) {
    const value = await readProject.apply(this, values);
    if (times++) return value;
    this.renames += 2; // a file got its name while this read
    return { ...value, tasks: [] };
  };
  assert.deepEqual([(await store.snapshot(project.id)).tasks.length, times], [1, 2]);
});

test("a path that leaves the vault is no address of a file", async (t) => {
  const { store } = await vault(t);
  for (const file of ["Projects/../../outside.md", "/etc/hosts", ".history/x.md"]) assert.throws(() => store.resolveFile(file), { status: 400 }, file);
});
