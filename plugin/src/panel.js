// The projects in Obsidian's sidebar, each with its places.
import { ItemView, Menu, Platform, requireApiVersion, setIcon } from "obsidian";
import { TabView } from "./tab.js";
import { PANEL, iconOf, samePlace } from "./views.js";

// The button of a project's menu shows on the row under the pointer, and always on a touch screen.
export const PANEL_STYLE = `
.pencils-more { margin-inline-start: auto; padding: 0 var(--size-4-1); }
body:not(.is-mobile) .nav-folder-title:not(:hover, :focus-within) > .pencils-more { opacity: 0; }
/* On a phone, Obsidian 1.12 puts these two buttons at the bottom of a panel. There, iOS draws its own bar on top of them. */
.is-phone .workspace-leaf-content[data-type="${PANEL}"] .nav-buttons-container { position: static; }
.is-phone .workspace-leaf-content[data-type="${PANEL}"] .nav-buttons-container::after { display: none !important; }
/* 44px for a finger. The margins keep the button from making its row higher. */
.is-mobile .workspace-leaf-content[data-type="${PANEL}"] .tree-item-self { min-height: 44px; align-items: center; }
.is-mobile .pencils-more { flex: none; width: 44px; height: 44px; margin-block: -12px; margin-inline-end: calc(-1 * var(--size-4-2)); }
`;
// Since 1.16, Obsidian shows no row of buttons in a side panel on a phone or a tablet: its "More options" has them.
const inMenu = () => Platform.isMobile && requireApiVersion("1.16.0");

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
  // In the order of the row. The menu has the search first, as the owner saw it.
  get actions() { return [["folder-plus", "New project", () => this.pencils.newProject()], ["search", "Find a card", () => this.pencils.findCard()]]; }
  onPaneMenu(menu, source) {
    super.onPaneMenu(menu, source);
    if (source !== "more-options" || !inMenu() || !this.pencils.started()) return;
    for (const [icon, name, run] of this.actions.reverse()) menu.addItem((item) => item.setSection("action").setTitle(name).setIcon(icon).onClick(run));
  }
  draw(projects) {
    const now = JSON.stringify(projects);
    if (now === this.drawn) return; // a row stays in its place while a person presses it
    this.drawn = now;
    const { scrollTop } = this.contentEl;
    this.contentEl.empty();
    this.items = [];
    if (!inMenu()) {
      const buttons = this.contentEl.createDiv("nav-header").createDiv("nav-buttons-container");
      for (const [icon, name, run] of this.actions) {
        const button = buttons.createEl("button", { cls: "clickable-icon nav-action-button", attr: { "aria-label": name } });
        setIcon(button, icon);
        button.addEventListener("click", run);
      }
    }
    if (!projects.length) {
      const empty = this.contentEl.createDiv({ cls: "pane-empty", text: "This folder has no Pencils projects." });
      if (inMenu()) empty.createEl("p").createEl("button", { cls: "mod-cta", text: "New project" }).addEventListener("click", () => this.pencils.newProject());
      return;
    }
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
  project(parent, { id, title, folders, places }) {
    const list = this.folder(parent, id, title, false, () => this.menu(id, places)), documents = { folders: new Map(), places: [] };
    const at = (trail) => trail.reduce((one, { id, title }) => {
      if (!one.folders.has(id)) one.folders.set(id, { id, title, folders: new Map(), places: [] });
      return one.folders.get(id);
    }, documents);
    folders.forEach(at); // an empty folder shows too
    for (const place of places) if (place.document) at(place.folder).places.push(place); else this.row(list, place);
    const fill = (into, { folders, places }) => { // folders first, as in the list of files of Obsidian
      for (const one of [...folders.values()].sort((a, b) => a.title.localeCompare(b.title))) fill(this.folder(into, `${id}/${one.id}`, one.title, true), one);
      for (const place of places) this.row(into, place);
    };
    fill(list, documents);
  }
  menu(id, places) {
    const menu = new Menu(), add = (title, icon, run) => menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(run));
    if (places.some(({ view }) => view === "overview")) add("New card", "plus", () => this.pencils.newCard(id)); // a personal space has documents only
    add("New document", "file-plus", () => this.pencils.newDocument(id));
    if (places.some(({ view }) => view === "overview")) add("New board", "layout-dashboard", () => this.pencils.newBoard(id));
    menu.addSeparator();
    add("Settings of the project", "settings", () => this.pencils.openSettings(id));
    return menu;
  }
  // A folder that opens and closes. Gives the place for its content.
  folder(parent, key, title, startsClosed = false, menu = null) {
    const item = parent.createDiv("tree-item nav-folder"), head = item.createDiv("tree-item-self nav-folder-title is-clickable mod-collapsible");
    setIcon(head.createDiv("tree-item-icon collapse-icon"), "right-triangle");
    head.createDiv({ cls: "tree-item-inner nav-folder-title-content", text: title });
    if (menu) {
      const more = head.createEl("button", { cls: "clickable-icon pencils-more", attr: { "aria-label": `Menu of ${title}` } });
      setIcon(more, "more-horizontal");
      more.addEventListener("click", (event) => { event.stopPropagation(); menu().showAtMouseEvent(event); });
      head.addEventListener("contextmenu", (event) => { event.preventDefault(); menu().showAtMouseEvent(event); });
    }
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
    row.addEventListener("contextmenu", (event) => { // also a long press
      event.preventDefault();
      new Menu().addItem((item) => item.setTitle("Open in new tab").setIcon("file-plus").onClick(() => this.pencils.openPlace(place, null, "tab"))).showAtMouseEvent(event);
    });
    this.items.push([place, row]);
  }
  mark() {
    const view = this.app.workspace.getMostRecentLeaf()?.view, path = view?.file?.path;
    const open = (place) => (place.document
      ? path === this.pencils.pathOf(place.project, "documents", place.document)
      : view instanceof TabView && samePlace(view.place, place));
    for (const [place, row] of this.items || []) row.toggleClass("is-active", Boolean(open(place)));
  }
}
