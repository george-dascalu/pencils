// One view or board in a tab: Obsidian's header, and the page of Pencils in a closed frame with Obsidian's look.
import { ItemView, Notice, Platform } from "obsidian";
import { dispatch } from "./dispatch.js";
import { pageDocument, SANDBOX } from "./page.js";
import { TAB, iconOf, samePlace } from "./views.js";

const FILTERED = ["list", "tree", "table", "kanban"]; // page.js hides their search and filters until the button shows them

// The settings of the page stay on this device. Obsidian decides the appearance, and the unsent work and the drafts
// of an old tab do not come back.
// shortcut: two open tabs do not see each other's change until one opens again, use a broadcast if that disturbs people
const STORED = "pencils-page", KEPT = /^pencils:(?!appearance|signed-out|pending:|draft:|inline:)/;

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

export const TAB_STYLE = `
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { margin-top: 0 !important; }
.is-phone .workspace-leaf-content[data-type="${TAB}"] .view-content { -webkit-mask-image: var(--view-top-fade-mask); mask-image: var(--view-top-fade-mask); }
.workspace-leaf-content[data-type="${TAB}"] .view-content { padding: 0; overflow: hidden; }
.workspace-leaf-content[data-type="${TAB}"] iframe { border: 0; width: 100%; height: 100%; display: block; }
`;

export class TabView extends ItemView {
  navigation = true;
  place = {}; // project, projectTitle, view, board, title
  scroller = { scrollTop: 0 }; // stands for the scroller in the frame, for Obsidian's full screen
  constructor(leaf, pencils) { super(leaf); this.pencils = pencils; }
  getViewType() { return TAB; }
  getDisplayText() { return this.place.title || "Pencils"; }
  getIcon() { return iconOf(this.place); }
  getState() { return { ...super.getState(), ...this.place }; }
  async setState({ project, projectTitle, view, board, title }, result) {
    if (project && JSON.stringify([project, view, board]) !== JSON.stringify([this.place.project, this.place.view, this.place.board])) {
      this.place = { project, projectTitle, view, board, title };
      this.draw();
      this.pencils.check();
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
    this.frame = this.port = this.next = null;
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
    if (!this.pencils.started()) return this.pencils.askStart(this.contentEl);
    this.tools.toggle(FILTERED.includes(this.place.view));
    const frame = this.frame = this.contentEl.createEl("iframe", { attr: { sandbox: SANDBOX, "data-page": "pencils" } });
    frame.addEventListener("load", () => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => this.receive(data, port1);
      frame.contentWindow.postMessage({ pencilsPort: true }, "*", [port2]);
      this.port = port1;
      this.send({ look: look(), saved: this.saved() }); // a frame loads again when Obsidian moves its tab, and the text of the frame is old then
      this.sendInsets();
      for (const message of this.early.splice(0)) port1.postMessage(message);
    });
    const { project, view, board } = this.place;
    frame.srcdoc = pageDocument({ hash: `#project/${project}/${view}${board ? `/${board}` : ""}`, tab: { look: look(), saved: this.saved() } });
    this.watch = new ResizeObserver(() => this.sendInsets());
    this.watch.observe(frame);
  }
  async onClose() { this.clear(); }
  saved() { return this.app.loadLocalStorage(STORED) || {}; }
  keep([key, value]) {
    if (!KEPT.test(key)) return;
    const saved = this.saved();
    if (typeof value === "string" && value.length < 100_000) saved[key] = value; else delete saved[key];
    this.app.saveLocalStorage(STORED, saved);
  }
  send(message) { if (this.port) this.port.postMessage(message); else this.early?.push(message); }
  // The page went to another place by itself, for example from a number on Overview to its cards. The tab follows it.
  async went(hash) {
    const [, project, view, board] = hash.split("/"), to = { project, view, board };
    this.next = hash;
    if (samePlace(to, this.place)) return;
    const place = (await this.pencils.projects()).flatMap(({ places }) => places).find((one) => samePlace(one, to));
    if (this.next !== hash) return; // the page or the tab went on
    if (!place) return this.draw(); // a page that Obsidian does not have, as the settings
    this.place = place;
    this.tools.toggle(FILTERED.includes(view));
    this.name();
    this.app.workspace.trigger("layout-change"); // the panel marks it
    this.app.workspace.requestSaveLayout();
  }
  async receive({ id, card, document, project = this.place.project, went, scroll, key, focus, copy, keep, person, ...request }, port) {
    const { workspace, keymap, mobileNavbar } = this.app; // the last two are not in the published API
    if (card) return this.pencils.openCard(project, card, this.leaf);
    if (document) return this.pencils.openDocument({ project, document });
    if (went) return port === this.port && this.went(went);
    if (focus) return workspace.setActiveLeaf(this.leaf);
    if (copy !== undefined) return navigator.clipboard.writeText(copy).catch(() => new Notice("Obsidian could not copy this."));
    if (keep) return this.keep(keep);
    if (key) { // as Obsidian's own web viewer does, but only while a person types in this frame
      if ((key.ctrlKey || key.metaKey) && this.frame?.ownerDocument.activeElement === this.frame) keymap.onKeyEvent(new KeyboardEvent("keydown", key));
      return;
    }
    if (scroll !== undefined) {
      this.scroller.scrollTop = scroll;
      return mobileNavbar?.onScroll(this.scroller, scroll); // follows the setting "auto full screen"; Obsidian 1.12 needs the second value
    }
    const answer = await this.pencils.store().then((store) => dispatch(store, request), ({ message }) => ({ status: 503, type: "application/json", body: JSON.stringify({ error: message }) }));
    port.postMessage({ id, ...answer });
    this.pencils.save();
    // The page shows a change before the answer. A new page shows the file again.
    if (answer.status !== 403 || !person || port !== this.port) return;
    new Notice(JSON.parse(answer.body).error);
    const at = this.scroller.scrollTop;
    this.draw();
    if (at) this.send({ scroll: at });
  }
  // On a phone the tab has the full screen, and Obsidian's bars are above it. They do not change the insets when they go,
  // so that nothing moves during a scroll.
  sendInsets() {
    if (!this.insets || !document.body.hasClass("is-hidden-nav")) this.insets = this.measure();
    this.send({ insets: this.insets });
  }
  measure() {
    const style = getComputedStyle(this.contentEl), size = (name) => style.getPropertyValue(name).trim() || "0px";
    if (Platform.isPhone) return { top: size("--view-top-spacing"), bottom: size("--view-bottom-spacing") };
    const under = window.innerHeight - this.frame.getBoundingClientRect().bottom;
    return { top: "0px", bottom: `max(0px, ${size("--safe-area-inset-bottom")} - ${under}px)` };
  }
}
