// One view or board in a tab: Obsidian's header, and the page of Pencils in a closed frame with Obsidian's look.
import { ItemView, Notice, Platform } from "obsidian";
import { dispatch } from "./dispatch.js";
import { shared } from "./links.js";
import { pageDocument, SANDBOX } from "./page.js";
import { placeAt } from "./places.js";
import { DETAILS, TAB, iconOf, samePlace } from "./views.js";

const FILTERED = ["list", "tree", "table", "kanban"]; // page.js hides their search, filters and sort until the button shows them
const PLANS = ["calendar", "timeline", "capacity"]; // on a phone, these views too
const NO_MENU = ["settings", "new"]; // Obsidian opens no menu that has no lines
// The actions of a board, in place of the menu in its page. Obsidian has its own windows and stars, one person needs no
// session, and the board is a file of this vault already, so there are no copies for it.
const BOARD = [
  ["session", "Present", "maximize", '[data-pro="present"]'],
  ["history", "Activity", "activity", '[data-pro="activity"]'], ["history", "History", "history", '[data-feature="canvas-history"]'],
  ["board", "Rename", "pencil", '[data-action="board-rename"]'], ["board", "Move to folder", "folder", '[data-board-action="move"]'],
  ["cards", "Copy board link", "link", '[data-drawing-action="link"]'], ["cards", "Link cards", "square-check", '[data-drawing-action="link-task"]'], ["cards", "Connections", "spline", '[data-pro="connections"]'],
  ["export", "Export SVG", "download", '[data-feature="canvas-svg"]'], ["export", "Export PNG", "download", '[data-feature="canvas-png"]'],
];
const NO_CARD = ["board", "settings", "new"]; // a board has its own tools for a card

// The settings of the page stay on this device, and so does work that has no save yet: the next tab saves it, or shows it
// in its form. Obsidian decides the appearance.
// shortcut: two open tabs do not see each other's change until one opens again, use a broadcast if that disturbs people
const STORED = "pencils-page", UNSAVED = "pencils-unsaved", KEPT = /^pencils:(?!appearance|signed-out)/, WORK = /^pencils:(pending|draft|inline):/, SIZE = /-(box|size|width|height)$/, LIMIT = 1_000_000;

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
export function look() {
  const style = getComputedStyle(document.body);
  return { theme: document.body.hasClass("theme-dark") ? "dark" : "light", vars: Object.fromEntries(Object.entries({ ...LOOK, "--side": Platform.isPhone ? "--background-primary" : "--background-secondary" }).map(([ours, theirs]) => [ours, style.getPropertyValue(theirs).trim()])) };
}

export const TAB_STYLE = `
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { margin-top: 0 !important; }
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { -webkit-mask-image: var(--view-top-fade-mask); mask-image: var(--view-top-fade-mask); }
.workspace-leaf-content:is([data-type="${TAB}"], [data-type="${DETAILS}"]) .view-content { padding: 0; overflow: hidden; }
.workspace-leaf-content:is([data-type="${TAB}"], [data-type="${DETAILS}"]) iframe { border: 0; width: 100%; height: 100%; display: block; }
`;

// "This page holds the work" from the last start of Obsidian. A page would wait 12 seconds before it takes that work.
export function dropLeases(app) {
  const saved = app.loadLocalStorage(UNSAVED) || {};
  app.saveLocalStorage(UNSAVED, Object.fromEntries(Object.entries(saved).filter(([key]) => !key.endsWith(":lease"))));
}

export class TabView extends ItemView {
  navigation = true;
  place = {}; // project, projectTitle, view, board, title
  leases = new Set(); // the unsaved work that this page holds
  scroller = { scrollTop: 0 }; // stands for the scroller in the frame, for Obsidian's full screen
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return TAB; }
  getDisplayText() { return (this.form && this.over) || this.place.title || "Pencils"; }
  getIcon() { return iconOf(this.place); }
  getState() { return { ...super.getState(), ...this.place, ...(this.over && { over: this.over }) }; }
  // over: the name of the card or the form that has the full page of a phone. It is a step of its own, so Back closes it.
  async setState({ project, projectTitle, view, board, title, over = null }, result) {
    if (project && JSON.stringify([project, view, board]) !== JSON.stringify([this.place.project, this.place.view, this.place.board])) {
      const { kind } = this;
      this.place = { project, projectTitle, view, board, title };
      if (this.arrived && kind === this.kind) this.dress(); // the page is there already. The page of a form shows nothing else
      else { this.draw(); this.pencils.check(); }
      this.over = null;
      result.history = true;
    } else if (!over && this.over) {
      this.over = null;
      if (this.form) this.send({ press: 'dialog [data-action="dialog-close"]' });
      setTimeout(() => this.step(), 500); // a card with a wrong field stays open, and is a step again
    }
    if (over && !this.over) {
      this.over = over;
      if (this.stepping) { this.dress(); result.history = true; }
      else this.step(); // its card is closed: a link went on from it, Forward, or a new start. So this step goes
    }
    await super.setState({}, result);
    if (this.app.workspace.layoutReady) this.app.workspace.trigger("layout-change"); // the panel marks the new place
  }
  getEphemeralState() { return { ...super.getEphemeralState(), scroll: this.scroller.scrollTop }; }
  setEphemeralState(state) {
    super.setEphemeralState(state);
    if (state?.scroll) this.send({ scroll: state.scroll });
  }
  async onOpen() {
    this.tools = this.addAction("list-filter", "Search and filter", () => this.send({ tools: true }));
    this.add = this.addAction("plus", "New card", () => this.newCard());
    this.all = this.addAction("list", "All settings", () => this.send({ press: '[data-action="settings"]' }));
    this.registerEvent(this.app.workspace.on("css-change", () => this.send({ look: look() })));
  }
  name() {
    if (!Platform.isPhone) this.titleParentEl?.setText(`${this.place.projectTitle} /`); // these three are not in the published API
    this.titleEl?.setText(this.getDisplayText());
    this.leaf.updateHeader();
  }
  // What the header has for this place.
  dress() {
    const page = !(this.form && Platform.isPhone);
    this.tools.toggle(page && this.hidesTools);
    this.add.toggle(page && !NO_CARD.includes(this.place.view));
    this.all.toggle(this.place.view === "settings" && this.frame?.clientWidth <= 780); // a narrow page shows one section, without the list
    this.moreOptionsButtonEl?.toggle(!NO_MENU.includes(this.place.view)); // not in the published API
    this.name();
  }
  onPaneMenu(menu, source) {
    super.onPaneMenu(menu, source);
    if (source !== "more-options" || (this.form && Platform.isPhone)) return; // the view is behind the card
    const add = (section, title, icon, run) => menu.addItem((item) => item.setSection(section).setTitle(title).setIcon(icon).onClick(run));
    if (this.hidesTools) add("view", "Search and filter", "list-filter", () => this.send({ tools: true }));
    if (FILTERED.includes(this.place.view)) add("view", "Sort", "arrow-up-down", () => this.send({ sort: true }));
    if (this.place.view === "tree") add("view", "Open or close all subtasks", "list-tree", () => this.send({ press: '[data-action="tree-cycle"]' }));
    if (this.place.view === "board") {
      for (const [section, title, icon, press] of BOARD) add(section, title, icon, () => this.send({ press: `[data-board-menu="tools"] ${press}` }));
    }
    if (!NO_MENU.includes(this.place.view)) add("project", "Settings of the project", "settings", () => this.pencils.openSettings(this.place.project));
    if (this.place.view === "board") menu.addItem((item) => item.setSection("delete").setTitle("Delete board").setIcon("trash-2").setWarning(true).onClick(() => this.send({ press: '[data-board-menu="tools"] [data-feature="canvas-delete"]' }))); // the last line
  }
  get hidesTools() { return FILTERED.includes(this.place.view) || (Platform.isPhone && PLANS.includes(this.place.view)); }
  get takesCards() { return !["overview", ...NO_CARD].includes(this.place.view); }
  newCard() { this.send({ press: '[data-action="task-new"]' }); }
  clear() {
    this.pencils.textBar?.close(this);
    for (const lease of this.leases) this.keep([lease, null]); // this page is gone, so the next one can save its work
    this.watch?.disconnect();
    this.frame = this.port = this.next = this.form = null;
    this.contentEl.empty();
  }
  // After a change of the files: a new name shows, and the page does not put another board in the place of one that is gone.
  follow(projects, version) {
    if (this.place.view === "new") return void (this.frame || this.draw());
    const now = placeAt(projects, this.place);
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
    this.dress();
    if (!this.pencils.started()) return this.pencils.askStart(this.contentEl);
    const frame = this.frame = this.contentEl.createEl("iframe", { attr: { sandbox: SANDBOX, "data-page": "pencils" } });
    frame.addEventListener("load", () => {
      this.pencils.textBar?.close(this); // the text of the old page
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => this.receive(data, port1);
      frame.contentWindow.postMessage({ pencilsPort: true }, "*", [port2]);
      this.port = port1;
      this.send({ look: look(), saved: this.saved(), panel: this.panel }); // a frame loads again when Obsidian moves its tab, and the text of the frame is old then
      this.sendInsets();
      for (const message of this.early.splice(0)) port1.postMessage(message);
    });
    frame.srcdoc = pageDocument({ hash: this.address(), tab: { look: look(), saved: this.saved(), kind: this.kind, phone: Platform.isPhone, card: this.place.card, panel: this.panel, bar: this.bar } });
    if (this.kind === "new") this.send({ press: '[data-action="project-new"]' });
    this.watch = new ResizeObserver(() => { this.sendInsets(); this.dress(); });
    this.watch.observe(frame);
  }
  openCard(project, card) { return this.pencils.openCard(project, card, this.leaf); }
  get kind() { return this.place.view === "new" ? "new" : ""; }
  get panel() { return this.pencils.cardPanel(); } // the page opens a card in its own editor
  get bar() { return Boolean(this.pencils.textBar) && this.contentEl.ownerDocument === document; } // the toolbar of Obsidian is in the main window only
  address() {
    const { project, view, board } = this.place;
    return this.kind === "new" ? "#home" : `#project/${project}/${view}${board ? `/${board}` : ""}`;
  }
  async onClose() { this.over = null; this.clear(); }
  saved() { return { ...this.app.loadLocalStorage(STORED), ...this.app.loadLocalStorage(UNSAVED) }; }
  keep([key, value]) {
    if (!KEPT.test(key)) return;
    const work = WORK.test(key), name = work ? UNSAVED : STORED, saved = this.app.loadLocalStorage(name) || {};
    if (key.endsWith(":lease") && value) { // "this page holds the work", written each 4 seconds
      if (!Object.hasOwn(saved, key.slice(0, -6))) return;
      this.leases.add(key);
    }
    if (value?.length >= LIMIT) return void (work && this.warn()); // the text before it stays
    if (typeof value === "string" && !(work && ["[]", "null"].includes(value))) saved[key] = value;
    else { delete saved[key]; delete saved[`${key}:lease`]; }
    try { this.app.saveLocalStorage(name, saved); } catch { this.warn(); } // the storage of the device is full
    if (SIZE.test(key)) for (const type of [TAB, DETAILS]) for (const { view } of this.app.workspace.getLeavesOfType(type)) if (view !== this) view.send?.({ saved: { [key]: value } }); // the tabs of a browser share their storage
  }
  warn() {
    if (!this.warned) new Notice("Obsidian cannot keep a copy of this change. Leave this tab open until Pencils saves it.");
    this.warned = true;
  }
  // Obsidian starts again. The page sends its last changes. The answer is the name of this tab if a restart would lose something in it.
  leave() {
    if (!this.port) return "";
    this.send({ leave: true });
    return new Promise((done) => {
      this.left = (typed) => done(typed ? this.getDisplayText() : "");
      setTimeout(this.left, 7000); // a page that gives no answer
    });
  }
  send(message) { if (this.port) this.port.postMessage(message); else this.early?.push(message); }
  // A card that opens on a phone is a step for Back. One that closes by its own button takes its step along, but not if the page went on.
  async step() {
    if (this.form && !this.over && Platform.isPhone) {
      this.stepping = true;
      try { await this.leaf.setViewState({ type: TAB, state: { ...this.place, over: this.form } }); } finally { this.stepping = false; }
    }
    if (!this.form && this.over) setTimeout(() => {
      const { leaf } = this; // its history and its `working` are not in the published API
      if (this.form || !this.over) return;
      if (leaf.working) return this.step();
      if (leaf.history.backHistory.length) leaf.history.back(); else this.over = null;
    }, 300);
  }
  // The page went to another place by itself, for example from a number on Overview to its cards. The tab follows it.
  async went(hash) {
    const [, project, view, board] = hash.split("/"), to = { project, view, board: view === "settings" ? undefined : board };
    this.next = hash;
    if (!project || samePlace(to, this.place)) return; // a new project has no address yet
    const place = placeAt(await this.pencils.projects(), to);
    if (this.next !== hash) return; // the page or the tab went on
    if (!place) return this.draw(); // a page that Obsidian does not have
    this.arrived = true; // Obsidian keeps the place before, so that Back returns to it
    try { await this.leaf.setViewState({ type: TAB, state: place }); } finally { this.arrived = false; }
  }
  async receive({ id, card, document, project = this.place.project, went, scroll, key, focus, copy, keep, save, file, closed, form, more, typed, text, lost, ...request }, port) {
    const { workspace, keymap, mobileNavbar } = this.app; // the last two are not in the published API
    if (card) return this.openCard(project, card);
    if (document) return this.pencils.openDocument({ project, document });
    if (went) return port === this.port && this.went(went);
    if (focus) return workspace.setActiveLeaf(this.leaf);
    if (save) return this.pencils.saveFile(...save).catch(({ message }) => new Notice(`Obsidian did not save this file: ${message}`));
    if (file) return this.pencils.openAttachment(file);
    if (copy !== undefined) return navigator.clipboard.writeText(shared(copy, this.app.vault.getName())).catch(() => new Notice("Obsidian did not copy this."));
    if (keep) return this.keep(keep);
    if (form !== undefined) { this.form = form; this.dress(); return this.step(); }
    if (more) return this.more(more);
    if (lost) return this.pencils.textBar.lost(lost);
    if (text !== undefined) return text ? this.pencils.textBar.open(this, text) : this.pencils.textBar.close(this);
    if (typed !== undefined) return this.left?.(typed || (request.unsaved && this.warned)); // another unsaved change has its copy on this device
    if (closed) return void (this.made || this.leaf.detach());
    if (key) { // as Obsidian's own web viewer does, but only while a person types in this frame
      if ((key.ctrlKey || key.metaKey) && this.frame?.ownerDocument.activeElement === this.frame) keymap.onKeyEvent(new KeyboardEvent("keydown", key));
      return;
    }
    if (scroll !== undefined) {
      this.scroller.scrollTop = scroll;
      return mobileNavbar?.onScroll(this.scroller, scroll); // follows the setting "auto full screen"; Obsidian 1.12 needs the second value
    }
    const answer = await this.pencils.store().then((store) => dispatch(store, request, this.pencils.home.name), ({ message }) => ({ status: 503, type: "application/json", body: JSON.stringify({ error: message }) }));
    if (this.place.view === "new" && request.method === "POST" && answer.status === 201) this.made = true; // the page goes to the new project
    port.postMessage({ id, ...answer });
    this.pencils.save();
  }
  // On a phone the tab has the full screen, and Obsidian's bars are above it. They do not change the insets when they go,
  // so that nothing moves during a scroll.
  sendInsets() {
    if (document.body.hasClass("mod-toolbar-open")) return this.send({ insets: { ...this.measure(), bottom: "0px" } }); // the toolbar of a text is below the frame, in the place of the bars
    if (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--keyboard-height")) > 0) return this.send({ insets: this.measure() }); // the bars are behind the keyboard
    if (!this.insets || !document.body.hasClass("is-hidden-nav")) this.insets = this.measure();
    this.send({ insets: this.insets });
  }
  measure() {
    const style = getComputedStyle(this.contentEl), size = (name) => style.getPropertyValue(name).trim() || "0px";
    if (Platform.isPhone) return { top: size("--view-top-spacing"), bottom: `max(0px, ${size("--view-bottom-spacing")})` }; // below zero while the keyboard is open
    const under = this.frame.ownerDocument.defaultView.innerHeight - this.frame.getBoundingClientRect().bottom; // a tab can be in a window of its own
    return { top: "0px", bottom: `max(0px, ${size("--safe-area-inset-bottom")} - ${under}px)` };
  }
}
