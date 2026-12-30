// A card as its note: Pencils adds its fields and its subtasks to Obsidian's own editor, and takes them away again.
import { MarkdownView } from "obsidian";
import { cardHead, cardFoot } from "./card-note.js";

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
  const card = pencils.card = (file) => {
    const fields = file?.path.startsWith(`${pencils.folder}/`) && metadataCache.getFileCache(file)?.frontmatter;
    return fields?.kind === "task" ? fields : null;
  };
  // The file of a card has its ID as its name. Its tab shows the title.
  const own = MarkdownView.prototype.getDisplayText;
  MarkdownView.prototype.getDisplayText = function () { return card(this.file)?.title ?? own.call(this); };
  const dress = async () => {
    for (const leaf of workspace.getLeavesOfType("markdown")) if (leaf.view instanceof MarkdownView) {
      const { view } = leaf, fields = card(view.file);
      view.containerEl.toggleClass("pencils-card", Boolean(fields));
      leaf.updateHeader(); // not in the published API
      if (!fields) { undress(view); continue; }
      const project = await (await pencils.store()).snapshot(fields.project, { summaries: true }).catch(() => null), task = project?.tasks.find(({ id }) => id === fields.id);
      if (off || !task || card(view.file)?.id !== task.id) continue; // the note can change while the store answers
      const open = (id) => pencils.openCard(fields.project, id, leaf, true);
      for (const [name, before, make] of [["head", ".metadata-container", cardHead], ["foot", null, cardFoot]]) for (const place of view.containerEl.querySelectorAll(name === "head" ? ".cm-sizer, .markdown-preview-sizer > .mod-header" : ".cm-sizer, .markdown-preview-sizer > .mod-footer")) {
        const old = place.querySelector(`:scope > .pencils-${name}`), now = make(project, task, open);
        if (old?.outerHTML === now.outerHTML) continue;
        old?.remove();
        place.insertBefore(now, before && place.querySelector(`:scope > ${before}`));
      }
    }
  };
  let off = false;
  const undress = (view) => {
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
