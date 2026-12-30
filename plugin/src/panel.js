// The projects in Obsidian's sidebar, each with its places.
import { ItemView, setIcon } from "obsidian";
import { TabView } from "./tab.js";
import { BOARD, PANEL, VIEWS, samePlace } from "./views.js";

export class ProjectsView extends ItemView {
  closed = new Set();
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return PANEL; }
  getDisplayText() { return "Pencils projects"; }
  getIcon() { return "pencil"; }
  async onOpen() {
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.mark()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.mark()));
    if (!this.pencils.started()) return this.pencils.askStart(this.contentEl);
    this.draw(await this.pencils.projects());
  }
  draw(projects) {
    const { scrollTop } = this.contentEl;
    this.contentEl.empty();
    this.items = [];
    if (!projects.length) return void this.contentEl.createDiv({ cls: "pane-empty", text: "This folder has no Pencils projects." });
    const root = this.contentEl.createDiv("nav-files-container").createDiv();
    for (const project of projects) {
      const item = root.createDiv("tree-item nav-folder"), head = item.createDiv("tree-item-self nav-folder-title is-clickable mod-collapsible");
      setIcon(head.createDiv("tree-item-icon collapse-icon"), "right-triangle");
      head.createDiv({ cls: "tree-item-inner nav-folder-title-content", text: project.title });
      const list = item.createDiv("tree-item-children nav-folder-children");
      const show = () => {
        const closed = this.closed.has(project.id);
        item.toggleClass("is-collapsed", closed);
        head.querySelector(".collapse-icon").toggleClass("is-collapsed", closed);
        list.toggle(!closed);
      };
      head.addEventListener("click", () => { if (!this.closed.delete(project.id)) this.closed.add(project.id); show(); });
      show();
      for (const one of project.places) {
        const row = list.createDiv("tree-item nav-file").createDiv("tree-item-self nav-file-title is-clickable");
        setIcon(row.createDiv("tree-item-icon"), VIEWS[one.view] || BOARD);
        row.createDiv({ cls: "tree-item-inner nav-file-title-content", text: one.title });
        row.addEventListener("click", (event) => this.pencils.openPlace(one, event));
        this.items.push([one, row]);
      }
    }
    this.contentEl.scrollTop = scrollTop;
    this.mark();
  }
  mark() {
    const view = this.app.workspace.getMostRecentLeaf()?.view;
    for (const [place, row] of this.items || []) row.toggleClass("is-active", view instanceof TabView && samePlace(view.place, place));
  }
}
