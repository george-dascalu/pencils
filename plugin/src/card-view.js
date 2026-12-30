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
  const record = (file) => {
    const fields = file?.path.startsWith(`${pencils.folder}/`) && metadataCache.getFileCache(file)?.frontmatter;
    return ["task", "document"].includes(fields?.kind) ? fields : null;
  };
  pencils.card = (file) => record(file)?.kind === "task";
  // The file has the ID as its name. Its tab shows the title.
  const dressed = new WeakMap(); // view -> the path and the title of the record that it shows
  const own = MarkdownView.prototype.getDisplayText, title = function () {
    const one = dressed.get(this);
    return one && one.path === this.file?.path ? one.title : own.call(this);
  };
  MarkdownView.prototype.getDisplayText = title;
  const dress = async () => {
    for (const leaf of workspace.getLeavesOfType("markdown")) if (!off && leaf.view instanceof MarkdownView) {
      const { view } = leaf, { file } = view, fields = pencils.started() && record(file);
      if (!fields || dressed.get(view)?.path !== file.path) undress(leaf);
      if (!fields) continue;
      const project = await (await pencils.store()).snapshot(fields.project, { summaries: true }).catch(() => null);
      if (off || view.file !== file) continue; // the note can change while the store answers
      const item = project?.[`${fields.kind}s`].find((one) => `${pencils.folder}/${one.file}` === file.path); // a copy of the file has the same ID
      if (!item) { undress(leaf); continue; } // the store refuses this note
      let head = () => titleHead(item.title), foot = () => null;
      if (fields.kind === "task") {
        const open = (id) => pencils.openCard(fields.project, id, leaf, true);
        head = () => cardHead(project, item, open);
        foot = () => cardFoot(project, item, open);
      }
      dressed.set(view, { path: file.path, title: item.title });
      leaf.updateHeader(); // not in the published API
      view.containerEl.addClass("pencils-card");
      for (const [name, before, make] of [["head", ".metadata-container", head], ["foot", null, foot]]) for (const place of view.containerEl.querySelectorAll(name === "head" ? ".cm-sizer, .markdown-preview-sizer > .mod-header" : ".cm-sizer, .markdown-preview-sizer > .mod-footer")) {
        const old = place.querySelector(`:scope > .pencils-${name}`), now = make();
        if (old?.outerHTML === now?.outerHTML) continue;
        old?.remove();
        if (now) place.insertBefore(now, before && place.querySelector(`:scope > ${before}`));
      }
    }
  };
  pencils.dress = dress;
  let off = false;
  const undress = (leaf) => {
    const { view } = leaf;
    dressed.delete(view);
    leaf.updateHeader();
    view.containerEl.removeClass("pencils-card");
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
