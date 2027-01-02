// A card as its note: Pencils adds its fields and its subtasks to Obsidian's own editor, and takes them away again.
// A document has the same form, with its title only.
import { MarkdownView, getFrontMatterInfo } from "obsidian";
import { cardFoot, cardHead, titleHead, warningHead } from "./card-note.js";

// The title has the place of the file name, and the fields have the place of Obsidian's list of properties.
export const CARD_STYLE = `
.pencils-card :is(.view-header-title-parent, .inline-title) { display: none; }
/* The header has the project and the card, not the name of the file. A press there cannot give the file another name. */
body:not(.is-phone) .pencils-card .view-header-title { display: none; }
body:not(.is-phone) .pencils-card .view-header-title-container::before { content: attr(data-place); color: var(--text-muted); white-space: nowrap; }
body:not(.is-phone) .pencils-card .view-header-title-container::after { display: block; content: attr(data-name); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pencils-card .metadata-container { display: none !important; }
.pencils-head h1 { margin: 0; font-size: var(--inline-title-size); font-weight: var(--inline-title-weight); line-height: var(--inline-title-line-height); }
.pencils-head .pencils-fields { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-2-1) var(--size-4-1); margin: var(--size-4-2) calc(-1 * var(--size-4-1)) var(--size-4-4); color: var(--text-muted); font-size: var(--font-ui-small); } /* the text of a field starts at the edge of the title */
.pencils-fields button { position: relative; height: auto; padding: var(--size-2-1) var(--size-4-1); color: var(--text-muted); font: inherit; }
.pencils-fields button.is-empty { color: var(--text-faint); }
.pencils-fields > :is([data-field="key"], [data-field="parent"]) { padding: var(--size-2-1) var(--size-4-1); }
.pencils-fields input[type="date"] { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: var(--cursor); }
body.is-mobile .pencils-fields button { min-height: var(--input-height); }
.pencils-warning { margin: var(--size-4-2) 0 var(--size-4-4); padding: var(--size-4-2) var(--size-4-3); border-radius: var(--radius-s); background: rgba(var(--color-orange-rgb), 0.15); font-size: var(--font-ui-small); }
.pencils-ask { display: flex; gap: var(--size-4-2); }
.pencils-ask input { flex: 1; }
.pencils-names { max-height: 45vh; overflow-y: auto; overscroll-behavior: none; }
.pencils-mark { display: inline-block; margin-inline-end: var(--size-4-1); color: var(--pencils-color); }
.pencils-mark:empty { width: 8px; height: 8px; border-radius: 50%; background: var(--pencils-color); }
.menu .pencils-mark { width: 14px; margin-inline-end: var(--size-4-2); text-align: center; }
.menu .pencils-mark:empty { width: 8px; margin-inline: 3px calc(var(--size-4-2) + 3px); }
.pencils-mark svg { width: 14px; height: 14px; vertical-align: -2px; }
.pencils-blank .is-live-preview .cm-content > .cm-line:not(.cm-line ~ .cm-line)::before { content: "Write a description"; float: left; height: 0; color: var(--text-faint); pointer-events: none; }
.pencils-foot { margin: var(--size-4-6) 0 var(--view-bottom-spacing, 0px); border-top: 1px solid var(--background-modifier-border); font-size: var(--font-ui-small); }
/* Obsidian keeps half a screen free below the text, for the scroll. Here that space comes after the subtasks. */
.cm-sizer:has(> .pencils-foot) > .cm-contentContainer { flex-grow: 0; }
.pencils-card .cm-sizer:has(> .pencils-foot) > .cm-contentContainer > .cm-content { min-height: calc(4em * var(--line-height-normal)); padding-bottom: 0 !important; }
.cm-sizer:not(.has-backlinks) > .pencils-foot { margin-bottom: max(var(--view-bottom-spacing, 0px), var(--editor-bottom-space, 50vh)); }
/* The heading, the circles and the plus start at the edge of the text. The colour under the pointer goes past it. */
.pencils-foot .tree-item-self { align-items: center; min-height: var(--input-height); margin-inline: calc(-1 * var(--size-4-2)); padding-inline: var(--size-4-2); }
.pencils-foot :is([role="checkbox"], .pencils-plus) { display: flex; flex: none; height: auto; padding: var(--size-2-1); margin-inline: calc(-1 * var(--size-2-1)) var(--size-4-1); --icon-size: var(--icon-s); color: var(--icon-color); }
.pencils-foot .pencils-plus { color: var(--text-faint); }
.pencils-foot [aria-checked="true"] + .tree-item-inner { color: var(--text-muted); text-decoration: line-through; }
.pencils-foot .pencils-add { width: 100%; padding: 0; border: none; background: none; box-shadow: none; font-size: inherit; }
`;

export function cardView(plugin, pencils) {
  const { app } = plugin, { workspace, metadataCache } = app;
  // The store knows which file is which card. Obsidian does not, because a note with a wrong property has no properties there.
  const record = (file) => {
    const [, project, kind, id] = /^Projects\/([^/]+)\/(tasks|documents)\/([^/]+)\.md$/.exec(pencils.addressOf(file)) || [];
    return id ? { project, kind, id } : null;
  };
  pencils.card = (file) => { const one = record(file); return one?.kind === "tasks" ? one : null; };
  // The name of a file can be an ID, or an earlier title, and a card has its key before the title. Its tab shows the title.
  const dressed = new WeakMap(); // view -> the path and the title of the record that it shows
  const own = MarkdownView.prototype.getDisplayText, title = function () {
    const one = dressed.get(this);
    return one && one.path === this.file?.path ? one.title : own.call(this);
  };
  MarkdownView.prototype.getDisplayText = title;
  const dress = async () => {
    for (const leaf of workspace.getLeavesOfType("markdown")) if (!off && leaf.view instanceof MarkdownView) {
      const { view } = leaf, { file } = view, fields = pencils.started() && record(file);
      if (pencils.started() && file?.path.startsWith(`${pencils.folder}/Projects/`)) pencils.store().catch(() => {}); // it can be the only tab of this start
      if (!fields || dressed.get(view)?.path !== file.path) undress(leaf);
      if (!fields) continue;
      const { project: id, kind } = fields, store = await pencils.store(), load = () => store.snapshot(id, { summaries: true }).catch(() => null), project = await load();
      if (off || view.file !== file) continue; // the note can change while the store answers
      const mine = (one) => `${pencils.folder}/${one.on_disk || one.file}` === file.path, item = project?.[kind].find(mine); // a copy of the file has the same ID
      const wrong = !item && project?.warnings.find((text) => text.startsWith(`${kind}/${file.name}: `) || (text.startsWith(`${kind}: `) && text.includes(`"${file.basename}"`))); // or two files with one ID
      if (!item && !wrong) { undress(leaf); continue; }
      const edit = (change) => pencils.edit(id, kind, item.id, change), after = () => dress();
      let head = () => titleHead(item.title, { edit, after }), foot = () => null;
      if (wrong) head = () => warningHead(`Pencils does not show this ${kind === "tasks" ? "card" : "document"} and does not change it. ${wrong.slice(wrong.indexOf(": ") + 2)}`);
      else if (kind === "tasks") {
        const open = (card) => pencils.openCard(id, card, leaf, true), fresh = async () => {
          const now = await load(), task = now?.tasks.find(mine);
          return task && { project: now, task, organisation: await store.getOrganisation(now.project.organisation) };
        };
        head = () => cardHead(project, item, { app, open, edit, after, fresh, details: pencils.inDrawer() ? null : () => pencils.openDetails() });
        foot = () => cardFoot(project, item, { open, make: (card) => pencils.ask("POST", `/${id}/tasks`, card), change: (card, change) => pencils.edit(id, "tasks", card, change) });
      }
      if (wrong) undress(leaf, true); // Obsidian shows its name and its properties, which are the way to correct it
      else {
        dressed.set(view, { path: file.path, title: item.title });
        leaf.updateHeader(); // not in the published API
        view.containerEl.addClass("pencils-card");
        Object.assign(view.containerEl.querySelector(".view-header-title-container")?.dataset || {}, { place: `${project.project.title} /`, name: item.key || item.title });
      }
      for (const [name, before, make] of [["head", ".metadata-container", head], ["foot", null, foot]]) for (const place of view.containerEl.querySelectorAll(name === "head" ? ".cm-sizer, .markdown-preview-sizer > .mod-header" : ".cm-sizer, .markdown-preview-sizer > .mod-footer")) {
        const old = place.querySelector(`:scope > .pencils-${name}`), now = make();
        if (old?.outerHTML === now?.outerHTML) continue;
        const used = old?.contains(old.ownerDocument.activeElement) ? old.ownerDocument.activeElement : null;
        if (used?.matches("h1, [type=date]") || old?.querySelector("input[type=text]")?.value) continue; // a person types there, and the fields come after it
        old?.remove();
        if (now) place.insertBefore(now, before && place.querySelector(`:scope > ${before}`));
        if (used) now?.querySelector(`[data-field="${used.dataset.field}"]`)?.focus();
      }
      for (const sizer of view.containerEl.querySelectorAll(".markdown-preview-sizer")) footLater(sizer, view);
      writeBelow(view.containerEl.querySelector(".cm-sizer"), view);
      blank(view);
    }
  };
  pencils.dress = dress;
  let off = false;
  // The reading view makes the place below the text after the one above it, and tells nobody.
  const waits = new WeakSet();
  const footLater = (sizer, view) => {
    if (waits.has(sizer) || sizer.querySelector(":scope > .mod-footer")) return;
    const wait = new MutationObserver(() => {
      if (off) wait.disconnect();
      else if (sizer.querySelector(":scope > .mod-footer")) { wait.disconnect(); waits.delete(sizer); dress(); }
    });
    waits.add(sizer); wait.observe(sizer, { childList: true });
    view.register(() => wait.disconnect());
  };
  // A card with no text says that a person can write there.
  const blank = (view) => {
    const text = view.editor.getValue();
    view.containerEl.toggleClass("pencils-blank", view.containerEl.hasClass("pencils-card") && Boolean(pencils.card(view.file)) && !text.slice(getFrontMatterInfo(text).contentStart).trim());
  };
  plugin.registerEvent(workspace.on("editor-change", (_, view) => { if (dressed.has(view)) blank(view); }));
  // The free space is below the subtasks, so it is not a part of the text. A press there writes at the end, as in each note.
  const below = new WeakSet();
  const writeBelow = (sizer, view) => {
    if (!sizer || below.has(sizer)) return;
    below.add(sizer);
    view.registerDomEvent(sizer, "click", ({ target }) => {
      if (target !== sizer || !sizer.querySelector(":scope > .pencils-foot")) return;
      const { editor } = view, line = editor.lastLine();
      editor.focus();
      editor.setCursor({ line, ch: editor.getLine(line).length });
    });
  };
  const undress = (leaf, keep = false) => {
    const { view } = leaf;
    dressed.delete(view);
    leaf.updateHeader();
    view.containerEl.removeClasses(["pencils-card", "pencils-blank"]);
    if (keep) return;
    view.containerEl.querySelectorAll(".pencils-head, .pencils-foot").forEach((one) => one.remove());
  };
  plugin.register(() => {
    off = true;
    if (MarkdownView.prototype.getDisplayText === title) MarkdownView.prototype.getDisplayText = own; // else another plugin put its own around it
    for (const leaf of workspace.getLeavesOfType("markdown")) if (leaf.view instanceof MarkdownView) undress(leaf);
  });
  workspace.onLayoutReady(dress);
  for (const name of ["file-open", "layout-change"]) plugin.registerEvent(workspace.on(name, dress));
  for (const name of ["changed", "deleted"]) plugin.registerEvent(metadataCache.on(name, dress));
}
