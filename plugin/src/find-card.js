// "Find a card": Obsidian's own fuzzy list, with the cards of all projects.
import { FuzzySuggestModal, Keymap } from "obsidian";

// All cards are in memory before the list opens, so a key costs no file call. The last changed come first:
// the time of the file also counts an edit in Obsidian, which leaves `updated` as it is.
export async function findCard(app, pencils) {
  const store = await pencils.store(), cards = [];
  for (const { id, title: project, archived } of (await store.list()).projects) if (!archived)
    for (const card of (await store.children(id, "tasks", { shared: true })).items) if (!card.archived)
      cards.push({ project, id, card, changed: app.vault.getAbstractFileByPath(`${pencils.folder}/${card.file}`)?.stat.mtime ?? 0 });
  new FindCard(app, cards.sort((a, b) => b.changed - a.changed), pencils).open();
}

class FindCard extends FuzzySuggestModal {
  constructor(app, cards, pencils) {
    super(app);
    this.cards = cards;
    this.pencils = pencils;
    this.setPlaceholder("Find a card");
    this.scope.register(["Mod"], "Enter", (event) => { this.chooser.useSelectedItem(event); return false; }); // not in the published API, as in the quick switcher
  }
  getItems() { return this.cards; }
  getItemText({ project, card }) { return `${card.key} ${card.title} · ${project}`; }
  onChooseItem({ id, card }, event) { this.pencils.openCard(id, card.id, this.app.workspace.getLeaf(Keymap.isModEvent(event)), true); }
}
