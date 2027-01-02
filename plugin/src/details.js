// The panel "Card details", at the side of the note of a card: what the note does not show, as the comments, the
// relationships and the own fields. It is the card editor of Pencils, so it has all its rules.
import { Menu, Platform } from "obsidian";
import { TabView, look } from "./tab.js";
import { DETAILS } from "./views.js";

const ICONS = { "task-duplicate": "copy", "task-archive": "archive", "task-delete": "trash-2" };

export class DetailsView extends TabView {
  place = {};
  getViewType() { return DETAILS; }
  getDisplayText() { return "Card details"; }
  getIcon() { return "panel-right"; }
  getState() { return {}; }
  async setState() {}
  get kind() { return "card"; }
  get panel() { return false; }
  get bar() { return super.bar && !Platform.isPhone; } // on a phone this panel lies over the toolbar
  address() { return `#project/${this.place.project}/overview`; }
  dress() {}
  measure() { return { top: "0px", bottom: "0px" }; }
  async went() {} // the panel stays with its card
  async onOpen() {
    for (const name of ["file-open", "layout-change"]) this.registerEvent(this.app.workspace.on(name, () => this.show()));
    this.registerEvent(this.app.workspace.on("css-change", () => this.send({ look: look() })));
    this.show();
  }
  onResize() { this.show(); } // a panel that opens
  // The card of the note that a person uses, or used before a List or this panel. A panel that nobody sees costs nothing.
  show() {
    if (!this.containerEl.isShown()) return;
    const { workspace } = this.app, of = (leaf) => this.pencils.card(leaf?.view.file), notes = workspace.getLeavesOfType("markdown");
    const card = of(workspace.getMostRecentLeaf()) || of(notes.find((leaf) => of(leaf)?.id === this.shown) || notes.find(of));
    if (this.shown === (card?.id ?? "") && (this.frame || !card)) return;
    this.shown = card?.id ?? "";
    this.place = card ? { project: card.project, card: card.id } : {};
    if (card) this.draw(); else this.empty();
  }
  empty() {
    this.clear();
    this.contentEl.createDiv({ cls: "pane-empty", text: "Open a card to see its details." });
  }
  follow(projects, version) {
    if (this.place.card && !this.app.vault.getAbstractFileByPath(this.pencils.pathOf(this.place.project, "tasks", this.place.card))) { this.shown = ""; this.place = {}; return this.empty(); }
    if (this.frame) this.send({ changed: version }); else this.show();
  }
  more({ x, y, actions }) { // the buttons of the page that manage the card, with their names
    const { left, top } = this.frame.getBoundingClientRect(), menu = new Menu();
    for (const { name, press } of actions) menu.addItem((item) => item.setTitle(name).setIcon(ICONS[press]).setWarning(press === "task-delete").onClick(() => this.send({ press: `:is([data-feature="${press}"], [data-action="${press}"])` })));
    menu.showAtPosition({ x: left + x, y: top + y, left: true }, this.frame.ownerDocument);
  }
  openCard(project, card) { // in the place of the note, not of this panel
    if (Platform.isPhone) this.app.workspace.rightSplit.collapse();
    return this.pencils.openCard(project, card, this.app.workspace.getMostRecentLeaf(), true);
  }
}
