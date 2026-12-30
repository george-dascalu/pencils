// The projects in Obsidian's sidebar, each with its places.
import { ItemView, setIcon } from "obsidian";
import { TabView } from "./tab.js";
import { PANEL, iconOf, samePlace } from "./views.js";

export class ProjectsView extends ItemView {
  toggled = new Set(); // the folders that the person opened or closed
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return PANEL; }
  getDisplayText() { return "Pencils projects"; }
  getIcon() { return "pencil"; }
  async onOpen() {
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.mark()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.mark()));
    if (!this.pencils.started()) return this.pencils.askStart(this.contentEl);
    await this.pencils.refresh();
  }
  draw(projects) {
    const now = JSON.stringify(projects);
    if (now === this.drawn) return; // a row stays in its place while a person presses it
    this.drawn = now;
    const { scrollTop } = this.contentEl;
    this.contentEl.empty();
    this.items = [];
    if (!projects.length) return void this.contentEl.createDiv({ cls: "pane-empty", text: "This folder has no Pencils projects." });
    const root = this.contentEl.createDiv("nav-files-container").createDiv();
    const organisations = new Map(projects.map(({ organisation }) => [organisation.id, organisation]));
    if (organisations.size < 2) for (const project of projects) this.project(root, project);
    else for (const organisation of [...organisations.values()].sort((a, b) => a.title.localeCompare(b.title))) {
      const list = this.folder(root, organisation.id, organisation.title);
      for (const project of projects) if (project.organisation.id === organisation.id) this.project(list, project);
    }
    this.contentEl.scrollTop = scrollTop;
    this.mark();
  }
  project(parent, { id, title, places }) {
    const list = this.folder(parent, id, title), documents = { folders: new Map(), places: [] };
    for (const place of places) {
      if (!place.document) { this.row(list, place); continue; }
      let at = documents;
      for (const { id, title } of place.folder) {
        if (!at.folders.has(id)) at.folders.set(id, { id, title, folders: new Map(), places: [] });
        at = at.folders.get(id);
      }
      at.places.push(place);
    }
    const fill = (into, { folders, places }) => { // folders first, as in the list of files of Obsidian
      for (const one of [...folders.values()].sort((a, b) => a.title.localeCompare(b.title))) fill(this.folder(into, `${id}/${one.id}`, one.title, true), one);
      for (const place of places) this.row(into, place);
    };
    fill(list, documents);
  }
  // A folder that opens and closes. Gives the place for its content.
  folder(parent, key, title, startsClosed = false) {
    const item = parent.createDiv("tree-item nav-folder"), head = item.createDiv("tree-item-self nav-folder-title is-clickable mod-collapsible");
    setIcon(head.createDiv("tree-item-icon collapse-icon"), "right-triangle");
    head.createDiv({ cls: "tree-item-inner nav-folder-title-content", text: title });
    const list = item.createDiv("tree-item-children nav-folder-children");
    const show = () => {
      const closed = this.toggled.has(key) !== startsClosed;
      item.toggleClass("is-collapsed", closed);
      head.querySelector(".collapse-icon").toggleClass("is-collapsed", closed);
      list.toggle(!closed);
    };
    head.addEventListener("click", () => { if (!this.toggled.delete(key)) this.toggled.add(key); show(); });
    show();
    return list;
  }
  row(list, place) {
    const row = list.createDiv("tree-item nav-file").createDiv("tree-item-self nav-file-title is-clickable");
    setIcon(row.createDiv("tree-item-icon"), iconOf(place));
    row.createDiv({ cls: "tree-item-inner nav-file-title-content", text: place.title });
    row.addEventListener("click", (event) => this.pencils.openPlace(place, event));
    this.items.push([place, row]);
  }
  mark() {
    const view = this.app.workspace.getMostRecentLeaf()?.view, path = view?.file?.path;
    const open = (place) => (place.document
      ? path === `${this.pencils.folder}/Projects/${place.project}/documents/${place.document}.md`
      : view instanceof TabView && samePlace(view.place, place));
    for (const [place, row] of this.items || []) row.toggleClass("is-active", Boolean(open(place)));
  }
}
