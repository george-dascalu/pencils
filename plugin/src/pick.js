// Obsidian's own fuzzy list, for the commands that ask which card, which place or which project.
import { FuzzySuggestModal, Keymap } from "obsidian";

export class Pick extends FuzzySuggestModal {
  constructor(app, hint, items, text, choose) {
    super(app);
    Object.assign(this, { items, text, choose });
    this.setPlaceholder(hint);
    this.scope.register(["Mod"], "Enter", (event) => { this.chooser.useSelectedItem(event); return false; }); // not in the published API, as in the quick switcher
  }
  getItems() { return this.items; }
  getItemText(item) { return this.text(item); }
  onChooseItem(item, event) { this.choose(item, event); }
}

// All cards are in memory before the list opens, so a key costs no file call. The last changed come first:
// the time of the file also counts an edit in Obsidian, which leaves `updated` as it is.
export async function findCard(app, pencils) {
  const store = await pencils.store(), cards = [];
  for (const { id, title: project, archived } of (await store.list()).projects) if (!archived)
    for (const card of (await store.children(id, "tasks", { shared: true })).items) if (!card.archived)
      cards.push({ project, id, card, changed: app.vault.getAbstractFileByPath(`${pencils.folder}/${card.on_disk || card.file}`)?.stat.mtime ?? 0 });
  new Pick(app, "Find a card", cards.sort((a, b) => b.changed - a.changed), ({ project, card }) => `${card.key} ${card.title} · ${project}`,
    ({ id, card }, event) => pencils.openCard(id, card.id, app.workspace.getLeaf(Keymap.isModEvent(event)), true)).open();
}
