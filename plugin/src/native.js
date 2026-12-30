// "Obsidian navigates": the projects are a panel in Obsidian's sidebar, each view and board is its own tab, and a
// card opens as its note. Pencils draws only what is in a tab, with the colours and the font of Obsidian.
import { Keymap, Notice, Platform, debounce } from "obsidian";
import { makeStore } from "./host.js";
import { indexFile } from "./index-file.js";
import { TAB_STYLE, TabView } from "./tab.js";
import { ProjectsView } from "./panel.js";
import { CARD_STYLE, cardView } from "./card-view.js";
import { PANEL, TAB, VIEWS, nameOf, samePlace } from "./views.js";
import { viewOn } from "../../public/card-fields.js";
import { Settings, DEFAULTS } from "./settings.js";

const STARTED = "pencils-ready"; // in the storage of the device, not in data.json: Sync takes that file to a new phone
const WAIT = 'Wait until Obsidian Sync shows "Fully synced". Then start Pencils on this device.';

export function native(plugin) {
  const { app } = plugin, { workspace, vault } = app;
  let ready, index, go, last = 0;
  // The store does not open before the person starts Pencils here: until Sync is done, the folder is not whole.
  const started = new Promise((done) => { go = done; });
  if (app.loadLocalStorage(STARTED)) go();
  const each = (type, work) => { for (const { view } of workspace.getLeavesOfType(type)) if (view instanceof (type === TAB ? TabView : ProjectsView)) work(view); };
  const pencils = {
    get folder() { return plugin.settings.folder; },
    started: () => Boolean(app.loadLocalStorage(STARTED)),
    askStart(el) {
      const box = el.createDiv("pane-empty");
      box.createEl("p", { text: WAIT });
      box.createEl("button", { cls: "mod-cta", text: "Start" }).addEventListener("click", () => {
        app.saveLocalStorage(STARTED, true);
        go();
        refresh();
      });
    },
    store: () => started.then(() => ready ||= (async () => {
      const at = performance.now(), folder = pencils.folder, store = makeStore({ adapter: vault.adapter, vault }, folder), file = indexFile(store, vault.adapter, `${plugin.manifest.dir}/index.json`);
      plugin.kept = await file.load();
      if (folder === pencils.folder) {
        plugin.store = store;
        plugin.last = null;
        index = file;
        store.openedAt = at;
        save();
      }
      return store;
    })().catch((error) => { ready = null; throw error; })),
    changeFolder() {
      ready = index = null;
      each(TAB, (view) => view.clear()); // a tab of the old folder does not keep its page
      refresh();
      workspace.trigger("layout-change"); // the fields of an open card
    },
    // The projects, each with the places that a tab can show.
    async projects() {
      const store = await this.store(), folder = vault.getAbstractFileByPath(`${this.folder}/Projects`);
      // The store asks for both folders. It does not make them here, because it is read-only.
      const whole = folder?.children && vault.getAbstractFileByPath(`${this.folder}/Organisations`);
      const projects = whole ? (await store.list()).projects.filter(({ archived }) => !archived) : [];
      const all = await Promise.all(projects.map(async ({ id, title, schema }) => {
        const place = { project: id, projectTitle: title }, boards = viewOn(schema, "board") ? (await store.children(id, "boards", { summaries: true })).items : [];
        return { id, title, places: [
          ...Object.keys(VIEWS).filter((view) => viewOn(schema, view)).map((view) => ({ ...place, view, title: nameOf(view) })),
          ...boards.map((board) => ({ ...place, view: "board", board: board.id, title: board.title })),
        ] };
      }));
      if (store === plugin.store && !plugin.last) {
        const cards = (folder?.children || []).flatMap((one) => one.children?.find(({ name }) => name === "tasks")?.children || []);
        plugin.last = { ms: Math.round(performance.now() - store.openedAt), cards: cards.length, kept: plugin.kept, calls: { ...store.calls } };
      }
      return all;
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
      const beside = () => workspace.getLeavesOfType("markdown").find((leaf) => this.card(leaf.view.file) && !leaf.getViewState().pinned) || workspace.createLeafBySplit(from, "vertical");
      const leaf = Platform.isPhone || here ? from : beside();
      await leaf.openFile(file, { active: true });
    },
  };
  cardView(plugin, pencils);
  plugin.addSettingTab(new Settings(plugin, pencils));
  plugin.onExternalSettingsChange = async () => { // data.json from Sync
    const folder = pencils.folder;
    plugin.settings = { ...DEFAULTS, ...(await plugin.loadData()) };
    if (folder !== pencils.folder) pencils.changeFolder();
  };
  const save = debounce(() => index?.save(), 5000, true);
  plugin.saveIndex = () => index?.save();
  plugin.register(() => { index?.save(); });
  for (const name of ["create", "modify", "delete", "rename"]) plugin.registerEvent(vault.on(name, save));

  // A change from Obsidian's editor, from Sync or from a tab: the store reads the files again, and each tab asks for them.
  const files = new Set(), watched = (path) => ["Projects", "Organisations"].some((name) => path?.startsWith(`${pencils.folder}/${name}/`)); // as the watcher of the server
  const refresh = async () => {
    if (!pencils.started()) return void files.clear(); // the start reads all
    const store = await pencils.store(), turn = ++last;
    for (const file of files) store.changed(`/${file}`);
    files.clear();
    const projects = await pencils.projects();
    if (turn !== last) return; // a later change has its own turn
    each(TAB, (view) => view.follow(projects, store.version));
    each(PANEL, (view) => view.draw(projects));
  };
  const tell = debounce(refresh, 100);
  plugin.app.workspace.onLayoutReady(() => {
    for (const name of ["create", "modify", "delete", "rename"]) plugin.registerEvent(vault.on(name, (file, old) => {
      for (const path of [file.path, old]) if (watched(path) && !path.endsWith(".tmp")) { files.add(path); tell(); }
    }));
    if (!workspace.getLeavesOfType(PANEL).length) workspace.getLeftLeaf(false)?.setViewState({ type: PANEL });
  });

  const style = document.head.createEl("style", { text: TAB_STYLE + CARD_STYLE });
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
