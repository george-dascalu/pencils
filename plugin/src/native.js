// "Obsidian navigates": the projects are a panel in Obsidian's sidebar, each view and board is its own tab, and a
// card opens as its note. Pencils draws only what is in a tab, with the colours and the font of Obsidian.
import { ItemView, Keymap, MarkdownView, Notice, Platform, debounce, setIcon } from "obsidian";
import { makeStore } from "./host.js";
import { dispatch } from "./dispatch.js";
import { indexFile } from "./index-file.js";
import { cardHead, cardFoot } from "./card-note.js";
import { pageDocument, SANDBOX } from "./page.js";
import { viewOn } from "../../public/card-fields.js";

const TAB = "pencils-tab", PANEL = "pencils-projects", FOLDER = "Pencils";
const WATCHED = new RegExp(`^${FOLDER}/(Projects|Organisations)/`); // as the watcher of the server
const VIEWS = { list: "list", tree: "list-tree", table: "table", kanban: "square-kanban", calendar: "calendar-days", timeline: "gantt-chart", capacity: "users" };
const FILTERED = ["list", "tree", "table", "kanban"]; // page.js hides their search and filters until the button shows them
const BOARD = "layout-dashboard", nameOf = (view) => view[0].toUpperCase() + view.slice(1);

// The tokens of Pencils, and the variables of Obsidian that give their values.
const LOOK = {
  "--ink": "--text-normal", "--ink-soft": "--text-muted", "--muted": "--text-muted", "--placeholder": "--text-faint",
  "--paper": "--background-primary", "--surface": "--background-primary", "--surface-soft": "--background-secondary",
  "--line": "--background-modifier-border", "--rule": "--background-modifier-border", "--control-border": "--background-modifier-border",
  "--green": "--text-accent", "--selected": "--background-modifier-hover", "--danger": "--text-error",
  "--button-primary": "--interactive-accent", "--button-primary-border": "--interactive-accent", "--button-primary-text": "--text-on-accent",
  "--radius-sm": "--radius-s", "--radius-md": "--radius-m", "--radius-lg": "--radius-m", "--radius-popover": "--radius-m", "--control-radius": "--radius-s",
  "--scrollbar": "--scrollbar-thumb-bg", "--app-font": "--font-interface", "--font-mono": "--font-monospace",
};
function look() {
  const style = getComputedStyle(document.body);
  return { theme: document.body.hasClass("theme-dark") ? "dark" : "light", vars: Object.fromEntries(Object.entries(LOOK).map(([ours, theirs]) => [ours, style.getPropertyValue(theirs).trim()])) };
}

// The properties that only Pencils uses are not shown on a card, and the title has the place of the file name.
const TECHNICAL = ["id", "kind", "project", "parent", "created", "updated", "aliases", "assignee_id", "number", "key"];
const STYLE = `
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { margin-top: 0 !important; }
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { -webkit-mask-image: var(--view-top-fade-mask); mask-image: var(--view-top-fade-mask); }
.workspace-leaf-content[data-type="${TAB}"] .view-content { padding: 0; overflow: hidden; }
.workspace-leaf-content[data-type="${TAB}"] iframe { border: 0; width: 100%; height: 100%; display: block; }
.pencils-card :is(.view-header-title-parent, .inline-title, .metadata-properties-heading, .metadata-add-button) { display: none; }
.pencils-card .metadata-container { display: none !important; }
.pencils-head h1 { margin: 0; font-size: var(--inline-title-size); font-weight: var(--inline-title-weight); line-height: var(--inline-title-line-height); }
.pencils-head .pencils-fields { display: flex; flex-wrap: wrap; gap: var(--size-4-1) var(--size-4-3); margin: var(--size-4-2) 0 var(--size-4-4); color: var(--text-muted); font-size: var(--font-ui-small); }
.pencils-fields [data-color]::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-inline-end: var(--size-4-1); border-radius: 50%; background: var(--pencils-color); }
.pencils-foot { margin-top: var(--size-4-6); border-top: 1px solid var(--background-modifier-border); font-size: var(--font-ui-small); }
.pencils-foot .tree-item-self { min-height: var(--input-height); }
.pencils-card :is(${TECHNICAL.map((key) => `[data-property-key="${key}"]`).join()}) { display: none; }
.pencils-card [data-property-key="title"] .metadata-property-key { display: none; }
.pencils-card [data-property-key="title"] .metadata-property-value { font-size: var(--inline-title-size); }
.pencils-card [data-property-key="title"] .metadata-input-longtext { font-size: inherit; font-weight: var(--inline-title-weight); line-height: var(--inline-title-line-height); }
`;

class TabView extends ItemView {
  navigation = true;
  place = {}; // project, projectTitle, view, board, title
  scroller = { scrollTop: 0 }; // stands for the scroller in the frame, for Obsidian's full screen
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return TAB; }
  getDisplayText() { return this.place.title || "Pencils"; }
  getIcon() { return VIEWS[this.place.view] || BOARD; }
  getState() { return { ...super.getState(), ...this.place }; }
  async setState({ project, projectTitle, view, board, title }, result) {
    if (project && JSON.stringify([project, view, board]) !== JSON.stringify([this.place.project, this.place.view, this.place.board])) {
      this.place = { project, projectTitle, view, board, title };
      this.draw();
      result.history = true;
    }
    await super.setState({}, result);
  }
  getEphemeralState() { return { ...super.getEphemeralState(), scroll: this.scroller.scrollTop }; }
  setEphemeralState(state) {
    super.setEphemeralState(state);
    if (state?.scroll) this.send({ scroll: state.scroll });
  }
  async onOpen() {
    this.addAction("plus", "New card", () => this.send({ press: '[data-action="task-new"]' }));
    this.tools = this.addAction("list-filter", "Search and filter", () => this.send({ tools: true }));
    this.registerEvent(this.app.workspace.on("css-change", () => this.send({ look: look() })));
  }
  name() {
    if (!Platform.isPhone) this.titleParentEl?.setText(`${this.place.projectTitle} /`); // these three are not in the published API
    this.titleEl?.setText(this.getDisplayText());
    this.leaf.updateHeader();
  }
  clear() {
    this.watch?.disconnect();
    this.frame = this.port = null;
    this.contentEl.empty();
  }
  // After a change of the files: a new name shows, and the page does not put another board in the place of one that is gone.
  follow(projects, version) {
    const now = projects.flatMap(({ places }) => places).find((one) => samePlace(one, this.place));
    if (!now) {
      this.clear();
      return void this.contentEl.createDiv({ cls: "pane-empty", text: `"${this.getDisplayText()}" is not here.` });
    }
    this.place = now;
    if (!this.frame) return this.draw();
    this.name();
    this.send({ changed: version });
  }
  draw() {
    this.early = [];
    this.clear();
    this.name();
    this.tools.toggle(FILTERED.includes(this.place.view));
    const frame = this.frame = this.contentEl.createEl("iframe", { attr: { sandbox: SANDBOX, "data-page": "pencils" } });
    frame.addEventListener("load", () => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => this.receive(data);
      frame.contentWindow.postMessage({ pencilsPort: true }, "*", [port2]);
      this.port = port1;
      this.send({ look: look() }); // a frame loads again when Obsidian moves its tab, and the text of the frame is old then
      this.sendInsets();
      for (const message of this.early.splice(0)) port1.postMessage(message);
    });
    const { project, view, board } = this.place;
    frame.srcdoc = pageDocument({ hash: `#project/${project}/${view}${board ? `/${board}` : ""}`, tab: { look: look() } });
    this.watch = new ResizeObserver(() => this.sendInsets());
    this.watch.observe(frame);
  }
  async onClose() { this.clear(); }
  send(message) { if (this.port) this.port.postMessage(message); else this.early?.push(message); }
  async receive({ id, card, scroll, key, focus, ...request }) {
    const { workspace, keymap, mobileNavbar } = this.app; // the last two are not in the published API
    if (card) return this.pencils.openCard(this.place.project, card, this.leaf);
    if (focus) return workspace.setActiveLeaf(this.leaf);
    if (key) { // as Obsidian's own web viewer does, but only while a person types in this frame
      if ((key.ctrlKey || key.metaKey) && this.frame?.ownerDocument.activeElement === this.frame) keymap.onKeyEvent(new KeyboardEvent("keydown", key));
      return;
    }
    if (scroll !== undefined) {
      this.scroller.scrollTop = scroll;
      return mobileNavbar?.onScroll(this.scroller); // follows the setting "auto full screen"
    }
    this.send({ id, ...(await this.pencils.store().then((store) => dispatch(store, request), ({ message }) => ({ status: 503, type: "application/json", body: JSON.stringify({ error: message }) }))) });
  }
  // On a phone the tab has the full screen, and Obsidian's bars are above it. They do not change the insets when they go,
  // so that nothing moves during a scroll.
  sendInsets() {
    if (document.body.hasClass("is-hidden-nav")) return;
    const style = getComputedStyle(this.contentEl), size = (name) => style.getPropertyValue(name).trim() || "0px";
    if (Platform.isPhone) return this.send({ insets: { top: size("--view-top-spacing"), bottom: size("--view-bottom-spacing") } });
    const under = window.innerHeight - this.frame.getBoundingClientRect().bottom;
    this.send({ insets: { top: "0px", bottom: `max(0px, ${size("--safe-area-inset-bottom")} - ${under}px)` } });
  }
}

class ProjectsView extends ItemView {
  closed = new Set();
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return PANEL; }
  getDisplayText() { return "Pencils projects"; }
  getIcon() { return "pencil"; }
  async onOpen() {
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.mark()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.mark()));
    this.draw(await this.pencils.projects());
  }
  draw(projects) {
    const { scrollTop } = this.contentEl;
    this.contentEl.empty();
    this.items = [];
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
const samePlace = (a, b) => a.project === b.project && a.view === b.view && a.board === b.board;

export function native(plugin) {
  const { app } = plugin, { workspace, vault, metadataCache } = app;
  let ready;
  const each = (type, work) => { for (const { view } of workspace.getLeavesOfType(type)) if (view instanceof (type === TAB ? TabView : ProjectsView)) work(view); };
  const pencils = {
    store: () => (ready ||= (async () => {
      const store = makeStore({ adapter: vault.adapter, vault }, FOLDER), index = indexFile(store, vault.adapter, `${plugin.manifest.dir}/index.json`);
      plugin.kept = await index.load();
      plugin.store = store;
      const save = debounce(() => index.save(), 5000, true);
      plugin.saveIndex = () => index.save();
      plugin.register(() => { index.save(); });
      for (const name of ["create", "modify", "delete", "rename"]) plugin.registerEvent(vault.on(name, save));
      save();
      return store;
    })().catch((error) => { ready = null; throw error; })),
    // The projects, each with the places that a tab can show.
    async projects() {
      const store = await this.store(), projects = (await store.list()).projects.filter(({ archived }) => !archived);
      return Promise.all(projects.map(async ({ id, title, schema }) => {
        const place = { project: id, projectTitle: title }, boards = viewOn(schema, "board") ? (await store.children(id, "boards", { summaries: true })).items : [];
        return { id, title, places: [
          ...Object.keys(VIEWS).filter((view) => viewOn(schema, view)).map((view) => ({ ...place, view, title: nameOf(view) })),
          ...boards.map((board) => ({ ...place, view: "board", board: board.id, title: board.title })),
        ] };
      }));
    },
    async openPlace(place, event) {
      const mod = Keymap.isModEvent(event), open = !mod && workspace.getLeavesOfType(TAB).find((leaf) => samePlace(leaf.getViewState().state, place));
      if (Platform.isPhone) workspace.leftSplit.collapse();
      if (open) return workspace.setActiveLeaf(open, { focus: true });
      const recent = workspace.getMostRecentLeaf(), leaf = !mod && recent?.view.getViewType() === "empty" ? recent : workspace.getLeaf(mod || "tab");
      await leaf.setViewState({ type: TAB, state: place, active: true });
    },
    // A phone has one place, so the card takes the tab and Back returns. Elsewhere the cards share one tab beside the list.
    async openCard(project, id, from, here = false) {
      const file = vault.getAbstractFileByPath((await this.store()).file(project, "tasks", id).slice(1));
      if (!file) return void new Notice("The note of this card is not here.");
      const beside = () => workspace.getLeavesOfType("markdown").find((leaf) => card(leaf.view.file) && !leaf.getViewState().pinned) || workspace.createLeafBySplit(from, "vertical");
      const leaf = Platform.isPhone || here ? from : beside();
      await leaf.openFile(file, { active: true });
    },
  };
  const card = (file) => {
    const fields = file?.path.startsWith(`${FOLDER}/`) && metadataCache.getFileCache(file)?.frontmatter;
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

  // A change from Obsidian's editor, from Sync or from a tab: the store reads the files again, and each tab asks for them.
  const files = new Set();
  let last = 0;
  const tell = debounce(async () => {
    const store = await pencils.store(), turn = ++last;
    for (const file of files) store.changed(`/${file}`);
    files.clear();
    const projects = await pencils.projects();
    if (turn !== last) return; // a later change has its own turn
    each(TAB, (view) => view.follow(projects, store.version));
    each(PANEL, (view) => view.draw(projects));
  }, 100);
  plugin.app.workspace.onLayoutReady(() => {
    for (const name of ["create", "modify", "delete", "rename"]) plugin.registerEvent(vault.on(name, (file, old) => {
      for (const path of [file.path, old]) if (WATCHED.test(path) && !path.endsWith(".tmp")) { files.add(path); tell(); }
    }));
    if (!workspace.getLeavesOfType(PANEL).length) workspace.getLeftLeaf(false)?.setViewState({ type: PANEL });
    dress();
  });
  for (const name of ["file-open", "layout-change"]) plugin.registerEvent(workspace.on(name, dress));
  plugin.registerEvent(metadataCache.on("changed", dress));

  const style = document.head.createEl("style", { text: STYLE });
  plugin.register(() => style.remove());
  plugin.registerView(TAB, (leaf) => new TabView(leaf, pencils));
  plugin.registerView(PANEL, (leaf) => new ProjectsView(leaf, pencils));
  const reveal = async () => {
    const leaf = workspace.getLeavesOfType(PANEL)[0] || workspace.getLeftLeaf(false);
    await leaf.setViewState({ type: PANEL, active: true });
    await workspace.revealLeaf(leaf);
  };
  plugin.addCommand({ id: "projects", name: "Show the projects", callback: reveal });
  plugin.addRibbonIcon("pencil", "Pencils projects", reveal);
}
