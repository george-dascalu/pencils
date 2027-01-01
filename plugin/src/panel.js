// The projects in Obsidian's sidebar, each with its places.
import { ItemView, Keymap, Menu, setIcon } from "obsidian";
import { TabView } from "./tab.js";
import { PANEL, iconOf, samePlace } from "./views.js";

// The button of a project's menu shows on the row under the pointer, and always on a touch screen.
export const PANEL_STYLE = `
.pencils-more { margin-inline-start: auto; padding: 0 var(--size-4-1); }
.pencils-saved-view { display: flex; align-items: center; margin-inline-start: var(--size-4-1); color: var(--text-faint); --icon-size: var(--icon-xs); }
body:not(.is-mobile) .nav-folder-title:not(:hover, :focus-within) > .pencils-more { opacity: 0; }
/* On a phone, Obsidian puts these two buttons at the bottom of a panel. There, iOS draws its own bar on top of them. */
.is-phone .workspace-leaf-content[data-type="${PANEL}"] .nav-buttons-container { position: static; }
.is-phone .workspace-leaf-content[data-type="${PANEL}"] .nav-buttons-container::after { display: none !important; }
`;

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
  draw(projects = this.projects) {
    if (!projects) return; // the start draws it
    this.projects = projects;
    const due = this.pencils.today(projects), now = JSON.stringify([projects, due]);
    if (now === this.drawn) return; // a row stays in its place while a person presses it
    this.drawn = now;
    const { scrollTop } = this.contentEl;
    this.contentEl.empty();
    this.items = [];
    const buttons = this.contentEl.createDiv("nav-header").createDiv("nav-buttons-container");
    for (const [icon, name, run] of [["folder-plus", "New project", () => this.pencils.newProject()], ["layers", "New view", () => this.pencils.newSavedView()], ["search", "Find a card", () => this.pencils.findCard()]]) {
      const button = buttons.createEl("button", { cls: "clickable-icon nav-action-button", attr: { "aria-label": name } });
      setIcon(button, icon);
      button.addEventListener("click", run);
    }
    if (!projects.length) return void this.contentEl.createDiv({ cls: "pane-empty", text: "This folder has no Pencils projects." });
    const root = this.contentEl.createDiv("nav-files-container").createDiv();
    if (due.length) {
      const list = this.folder(root, "today", "Today");
      for (const { project, id, title, late } of due) this.line(list, "square-check", title, late, (event) => this.pencils.openCard(project, id, this.app.workspace.getLeaf(Keymap.isModEvent(event)), true));
    }
    const organisations = new Map(projects.map(({ organisation }) => [organisation.id, organisation]));
    if (organisations.size < 2) for (const project of projects) this.project(root, project);
    else for (const organisation of [...organisations.values()].sort((a, b) => a.title.localeCompare(b.title))) {
      const list = this.folder(root, organisation.id, organisation.title);
      for (const project of projects) if (project.organisation.id === organisation.id) this.project(list, project);
    }
    this.contentEl.scrollTop = scrollTop;
    this.mark();
  }
  project(parent, { id, title, saved_view: savedView, folders, places }) {
    const list = this.folder(parent, id, title, false, () => this.menu(id, places, savedView), savedView), documents = { folders: new Map(), places: [] };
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
  menu(id, places, savedView) {
    const menu = new Menu(), add = (title, icon, run) => menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(run));
    if (places.some(({ view }) => view === "overview")) add("New card", "plus", () => this.pencils.newCard(id)); // a personal space has documents only
    if (!savedView) add("New document", "file-plus", () => this.pencils.newDocument(id));
    if (!savedView && places.some(({ view }) => view === "overview")) add("New board", "layout-dashboard", () => this.pencils.newBoard(id));
    menu.addSeparator();
    add(`Settings of the ${savedView ? "view" : "project"}`, "settings", () => this.pencils.openSettings(id));
    return menu;
  }
  // A folder that opens and closes. Gives the place for its content.
  folder(parent, key, title, startsClosed = false, menu = null, savedView = false) {
    const item = parent.createDiv("tree-item nav-folder"), head = item.createDiv("tree-item-self nav-folder-title is-clickable mod-collapsible");
    setIcon(head.createDiv("tree-item-icon collapse-icon"), "right-triangle");
    head.createDiv({ cls: "tree-item-inner nav-folder-title-content", text: title });
    if (savedView) setIcon(head.createDiv({ cls: "pencils-saved-view", attr: { "aria-label": "View" } }), "layers");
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
  line(list, icon, title, flair, open) {
    const row = list.createDiv("tree-item nav-file").createDiv("tree-item-self nav-file-title is-clickable");
    setIcon(row.createDiv("tree-item-icon"), icon);
    row.createDiv({ cls: "tree-item-inner nav-file-title-content", text: title });
    if (flair) row.createDiv("tree-item-flair-outer").createSpan({ cls: "tree-item-flair", text: flair });
    row.addEventListener("click", open);
    return row;
  }
  row(list, place) {
    const row = this.line(list, iconOf(place), place.title, "", (event) => this.pencils.openPlace(place, event));
    row.addEventListener("contextmenu", (event) => { // also a long press
      event.preventDefault();
      new Menu().addItem((item) => item.setTitle("Open in new tab").setIcon("file-plus").onClick(() => this.pencils.openPlace(place, null, "tab"))).showAtMouseEvent(event);
    });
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
