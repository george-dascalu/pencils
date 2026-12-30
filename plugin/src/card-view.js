// A card as its note: Pencils adds its fields and its subtasks to Obsidian's own editor, and takes them away again.
// A document has the same form, with its title only.
import { MarkdownView } from "obsidian";
import { cardFoot, cardHead, titleHead } from "./card-note.js";

// The title has the place of the file name, and the fields have the place of Obsidian's list of properties.
export const CARD_STYLE = `
.pencils-card :is(.view-header-title-parent, .inline-title) { display: none; }
.pencils-card .metadata-container { display: none !important; }
.pencils-head h1 { margin: 0; font-size: var(--inline-title-size); font-weight: var(--inline-title-weight); line-height: var(--inline-title-line-height); }
.pencils-head .pencils-fields { display: flex; flex-wrap: wrap; gap: var(--size-4-1) var(--size-4-3); margin: var(--size-4-2) 0 var(--size-4-4); color: var(--text-muted); font-size: var(--font-ui-small); }
.pencils-fields [data-color]::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-inline-end: var(--size-4-1); border-radius: 50%; background: var(--pencils-color); }
.pencils-foot { margin-top: var(--size-4-6); border-top: 1px solid var(--background-modifier-border); font-size: var(--font-ui-small); }
.pencils-foot .tree-item-self { min-height: var(--input-height); }
`;

export function cardView(plugin, pencils) {
  const { workspace, metadataCache } = plugin.app;
  const record = (file, kinds = ["task", "document"]) => {
    const fields = file?.path.startsWith(`${pencils.folder}/`) && metadataCache.getFileCache(file)?.frontmatter;
    return kinds.includes(fields?.kind) && fields.id === file.basename ? fields : null; // a copy that Sync made has the ID of the first one
  };
  pencils.card = (file) => record(file, ["task"]);
  // The file has the ID as its name. Its tab shows the title.
  const own = MarkdownView.prototype.getDisplayText;
  MarkdownView.prototype.getDisplayText = function () { return record(this.file)?.title ?? own.call(this); };
  const dressed = new WeakMap(); // view -> the ID of the record that it shows
  const dress = async () => {
    for (const leaf of workspace.getLeavesOfType("markdown")) if (!off && leaf.view instanceof MarkdownView) {
      const { view } = leaf, fields = pencils.started() && record(view.file);
      leaf.updateHeader(); // not in the published API
      if (!fields || dressed.get(view) !== fields.id) undress(view);
      if (!fields) continue;
      let head = () => titleHead(fields.title), foot = () => null;
      if (fields.kind === "task") {
        const project = await (await pencils.store()).snapshot(fields.project, { summaries: true }).catch(() => null), task = project?.tasks.find(({ id }) => id === fields.id);
        if (off || record(view.file)?.id !== fields.id) continue; // the note can change while the store answers
        if (!task) { undress(view); continue; } // the store refuses this card
        const open = (id) => pencils.openCard(fields.project, id, leaf, true);
        head = () => cardHead(project, task, open);
        foot = () => cardFoot(project, task, open);
      }
      dressed.set(view, fields.id);
      view.containerEl.addClass("pencils-card");
      for (const [name, before, make] of [["head", ".metadata-container", head], ["foot", null, foot]]) for (const place of view.containerEl.querySelectorAll(name === "head" ? ".cm-sizer, .markdown-preview-sizer > .mod-header" : ".cm-sizer, .markdown-preview-sizer > .mod-footer")) {
        const old = place.querySelector(`:scope > .pencils-${name}`), now = make();
        if (old?.outerHTML === now?.outerHTML) continue;
        old?.remove();
        if (now) place.insertBefore(now, before && place.querySelector(`:scope > ${before}`));
      }
    }
  };
  let off = false;
  const undress = (view) => {
    dressed.delete(view);
    view.containerEl.removeClass("pencils-card");
    view.containerEl.querySelectorAll(".pencils-head, .pencils-foot").forEach((one) => one.remove());
  };
  plugin.register(() => {
    off = true;
    MarkdownView.prototype.getDisplayText = own;
    for (const leaf of workspace.getLeavesOfType("markdown")) if (leaf.view instanceof MarkdownView) { undress(leaf.view); leaf.updateHeader(); }
  });
  workspace.onLayoutReady(dress);
  for (const name of ["file-open", "layout-change"]) plugin.registerEvent(workspace.on(name, dress));
  for (const name of ["changed", "deleted"]) plugin.registerEvent(metadataCache.on(name, dress));
}
