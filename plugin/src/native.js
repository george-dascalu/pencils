// "Obsidian navigates": the projects are a panel in Obsidian's sidebar, each view and board is a tab, and a
// card opens as its note. Pencils draws only what is in a tab, with the colours and the font of Obsidian.
import { Keymap, MarkdownView, Notice, Platform, TextFileView, debounce } from "obsidian";
import { homeDevice } from "./home.js";
import { makeStore } from "./host.js";
import { indexFile } from "./index-file.js";
import { SavingLock } from "../../server/saving-lock.js";
import { TAB_STYLE, TabView, dropLeases } from "./tab.js";
import { PANEL_STYLE, ProjectsView } from "./panel.js";
import { CARD_STYLE, cardView } from "./card-view.js";
import { Ask } from "./card-note.js";
import { follow } from "./links.js";
import { Pick, findCard } from "./pick.js";
import { cardsOf, dueCards } from "./today.js";
import { DetailsView } from "./details.js";
import { DETAILS, PANEL, TAB, samePlace } from "./views.js";
import { placeAt, places } from "./places.js";
import { dispatch } from "./dispatch.js";
import { Settings, DEFAULTS } from "./settings.js";
import { updates } from "./update.js";
import { dataSourceHost } from "./data-source-host.js";
import { DataSources } from "../../server/data-sources.js";

const STARTED = "pencils-ready"; // in the storage of the device, not in data.json: Sync takes that file to a new phone
const SAVED = /\.(csv|json|md|svg|png|pdf|txt)$/i; // what the page exports
const PAPER = /^(txt|csv|zip)$/i; // the attachments of Pencils that Obsidian cannot show, for the device
const WAIT = 'Wait until Obsidian Sync shows "Fully synced". Then start Pencils on this device.';

export function native(plugin) {
  const { app } = plugin, { workspace, vault } = app;
  let ready, index, go, last = 0, on = true, edits = Promise.resolve();
  // The store does not open before the person starts Pencils here: until Sync is done, the folder is not whole.
  const started = new Promise((done) => { go = done; });
  if (app.loadLocalStorage(STARTED)) go();
  const each = (type, work) => { for (const { view } of workspace.getLeavesOfType(type)) if (view instanceof { [TAB]: TabView, [PANEL]: ProjectsView, [DETAILS]: DetailsView }[type]) work(view); };
  const pencils = {
    get folder() { return plugin.settings.folder; },
    started: () => Boolean(app.loadLocalStorage(STARTED)),
    // A file of the vault and a record of the store (server/names.js). Before the store is open, nobody knows them.
    addressOf: (file) => (plugin.store && file?.path.startsWith(`${pencils.folder}/`) ? plugin.store.address(`/${file.path}`) : ""),
    pathOf(project, kind, id) { try { return plugin.store.file(project, kind, id).slice(1); } catch { return ""; } }, // two files can have one ID
    askStart(el) {
      const box = el.createDiv("pane-empty");
      box.createEl("p", { text: WAIT });
      box.createEl("button", { cls: "mod-cta", text: "Start" }).addEventListener("click", () => {
        app.saveLocalStorage(STARTED, true);
        go();
        refresh();
        workspace.trigger("layout-change"); // the fields of an open card
      });
    },
    store: () => started.then(() => ready ||= (async () => {
      const at = performance.now(), folder = pencils.folder;
      await home.look();
      const store = makeStore({ adapter: vault.adapter, vault }, folder, { home: home.here, device: home.id, person: home.name, readOnly: home.newer }), file = indexFile(store, vault.adapter, `${plugin.manifest.dir}/index.json`);
      // On a desktop the Pencils app can use the same folder. Obsidian's own files have no call for a file that only one program can make.
      if (Platform.isDesktopApp) store.saving = new SavingLock(window.require("fs").promises, vault.adapter.getFullPath(folder), "plugin");
      plugin.kept = await file.load();
      if (folder === pencils.folder) {
        plugin.store = store;
        plugin.last = null;
        index = file;
        store.openedAt = at;
        store.dataSources = new DataSources(store, dataSourceHost(app, folder));
        store.flush = flush;
        store.events.on("change", () => { if (!taking) tell(); });
        store.events.on("board-copy", ({ board, copy, old }) => new Notice(old ? `An older version of the board "${board}" came back. The version before it is in the board "${copy}".`
          : `Two devices changed the same part of the board "${board}". The version of this device is in the board "${copy}".`, 0));
        store.events.on("joined", ({ title, copy }) => new Notice(`Two devices changed "${title}" while one of them had no connection. ${copy ? `The text of the other device is in "${copy}".` : "The text of the other device is in the hidden folder .pencils/old."}`, 0));
        setTimeout(() => home.open(store).catch(console.error)); // after this answer, which a claim needs
        store.init().then(() => workspace.trigger("layout-change"), () => {}); // the open notes: nobody knew before which one is a card
      }
      return store;
    })().catch((error) => { ready = null; throw error; })),
    changeFolder() {
      ready = index = this.known = null;
      last++; // an answer of the old folder comes too late
      for (const type of [TAB, DETAILS]) each(type, (view) => view.clear()); // a tab of the old folder does not keep its page
      refresh();
      workspace.trigger("layout-change"); // the fields of an open card
    },
    async projects() {
      const store = await this.store(), all = await places(store, vault);
      if (store === plugin.store && !plugin.last) {
        const cards = (vault.getAbstractFileByPath(`${this.folder}/Projects`)?.children || []).flatMap((one) => one.children?.find(({ name }) => name === "tasks")?.children || []);
        plugin.last = { ms: Math.round(performance.now() - store.openedAt), cards: cards.length, kept: plugin.kept, calls: { ...store.calls } };
      }
      save();
      return this.known = all; // the settings need them at once
    },
    // A document is a note, so Obsidian opens it, as from its own list of files.
    async openDocument({ project, document }, event, mod = Keymap.isModEvent(event)) {
      const file = vault.getAbstractFileByPath((await this.store()).file(project, "documents", document).slice(1));
      if (!file) return void new Notice("The note of this document is not here.");
      if (Platform.isPhone) workspace.leftSplit.collapse();
      await workspace.getLeaf(mod).openFile(file, { active: true });
    },
    // A card beside its List keeps its place, so then the List's tab is the one in use.
    besideCard() {
      const note = workspace.getMostRecentLeaf();
      if (Platform.isPhone || !this.card(note?.view.file)) return;
      return workspace.getLeavesOfType(TAB).filter((one) => one.parent !== note.parent && !one.getViewState().pinned).sort((a, b) => b.activeTime - a.activeTime)[0]; // the time is not in the published API
    },
    async openPlace(place, event, mod = Keymap.isModEvent(event)) {
      if (place.document) return this.openDocument(place, event, mod);
      const open = !mod && workspace.getLeavesOfType(TAB).find((leaf) => samePlace(leaf.getViewState().state, place));
      if (Platform.isPhone) workspace.leftSplit.collapse();
      if (open) {
        workspace.setActiveLeaf(open, { focus: true });
        return open.loadIfDeferred(); // a tab from the last start has no view before a person looks at it
      }
      const leaf = mod ? workspace.getLeaf(mod) : this.besideCard() || workspace.getLeaf(false);
      await leaf.setViewState({ type: TAB, state: place, active: true });
    },
    // A request as a tab makes it. The person sees why the store refuses one.
    async ask(method, url, body) {
      const answer = await dispatch(await this.store(), { method, url: `/api/projects${url}`, body: body && JSON.stringify(body) }, home.name), data = JSON.parse(answer.body);
      if (answer.status < 300) return data;
      new Notice(data.error);
      return null;
    },
    // Changes some fields of a card or a document as they are now, with the text that a person just typed in its note.
    edit(project, kind, id, change) { // one after the other: the second of two quick edits needs the revision of the first
      return edits = edits.catch(() => {}).then(async () => {
        await (await this.store()).flush();
        const now = await this.ask("GET", `/${project}/${kind}/${id}`);
        return now && this.ask("PATCH", `/${project}/${kind}/${id}`, { ...change, revision: now.revision });
      });
    },
    // Before a restart of Obsidian: the pages and the open notes give their last text, and each save is complete.
    // If a restart would lose something in a page, all stays as it is, and the answer is the name of that page.
    async settle() {
      const pages = [], notes = [], all = (work) => { for (const type of [TAB, DETAILS]) each(type, work); };
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));
      document.activeElement?.blur(); // a field of a note saves its text then. A tap on an iPhone does not take the focus
      all((view) => pages.push(view.leave()));
      workspace.iterateAllLeaves(({ view }) => {
        if (view.containerEl.querySelector(".pencils-add")?.value.trim()) pages.push(view.getDisplayText()); // a subtask that is not added
        if (view instanceof TextFileView) notes.push(view);
      });
      const open = (await Promise.all(pages)).find(Boolean);
      if (open) return open;
      await edits.catch(() => {}); // the person saw this error
      await Promise.all(notes.map(async (view) => {
        while (view.saving) await pause(50); // Obsidian 1.12 does not wait for a save that runs already. Not in the published API
        await view.save();
      }));
      all((view) => view.clear()); // a page with a save that waits for the person would stop the restart. The next start shows that save again
      await pause(100); // what a page sends when it closes
      await plugin.store?.queue;
    },
    async openDetails() {
      const leaf = workspace.getLeavesOfType(DETAILS)[0] || workspace.getRightLeaf(false);
      await leaf.setViewState({ type: DETAILS, active: true });
      await workspace.revealLeaf(leaf);
    },
    // A phone does not show the name of an icon. There the menu of the note and the right drawer have the details.
    inDrawer: () => Platform.isPhone && typeof workspace.rightSplit.selectTab === "function", // not in the published API
    async place(project, view, board) { return placeAt(await this.projects(), { project, view, board }); },
    async openSettings(project, section) {
      await this.openPlace(await this.place(project, "settings"));
      if (section) workspace.getActiveViewOfType(TabView)?.send({ press: `[data-settings-section="${section}"]` });
    },
    // An organisation has one list for all its projects, and the page of each of them shows it.
    async openDataSources() {
      const projects = (await this.projects()).filter(({ places }) => places.some(({ view }) => view === "overview")), first = [...new Map([...projects].reverse().map((one) => [one.organisation.id, one])).values()].reverse();
      if (!first.length) return void new Notice("Make a project first.");
      if (first.length === 1) return this.openSettings(first[0].id, "data-sources");
      new Pick(app, "Data sources of…", first, ({ organisation }) => organisation.title, ({ id }) => this.openSettings(id, "data-sources")).open();
    },
    newProject() { return this.openPlace({ project: "new", projectTitle: "Pencils", view: "new", title: "New project" }, null, "tab"); }, // this tab closes with its form
    async newCard(project) { // in the open view, or in the first view of the project that shows cards
      const { view } = this.besideCard() || workspace.getMostRecentLeaf() || {};
      if (view instanceof TabView && view.place.project === project && view.takesCards) {
        if (Platform.isPhone) workspace.leftSplit.collapse();
        workspace.setActiveLeaf(view.leaf, { focus: true });
        return view.newCard();
      }
      const { places } = (await this.projects()).find(({ id }) => id === project), place = places.find(({ view }) => !["overview", "board", "documents"].includes(view)) || places[0];
      await this.openPlace(place);
      workspace.getActiveViewOfType(TabView)?.newCard();
    },
    async newDocument(project, title = "Untitled") {
      const made = await this.ask("POST", `/${project}/documents`, { title, body: "" });
      if (made) await this.openDocument({ project, document: made.id });
    },
    async newBoard(project) {
      const made = await this.ask("POST", `/${project}/boards`, { title: "Untitled board" });
      if (made) await this.openPlace(await this.place(project, "board", made.id));
    },
    findCard: () => findCard(app, pencils),
    today(projects) { return dueCards(projects, (project) => cardsOf(app, this.pathOf(project, "project").replace(/project\.md$/, "tasks"), (file) => this.card(file)?.id)); },
    async askNewCard(id) { // for the project of the open tab, or the only one, or the one that the person chooses
      const projects = (await this.projects()).filter(({ places }) => places.some(({ view }) => view === "overview")), { view } = workspace.getMostRecentLeaf() || {};
      const now = id || (projects.length === 1 ? projects[0].id : view instanceof TabView ? view.place.project : this.card(view?.file)?.project);
      if (projects.some((one) => one.id === now)) return this.newCard(now);
      new Pick(app, "New card in…", projects, ({ title }) => title, ({ id }) => this.newCard(id)).open();
    },
    async openAny() {
      const all = (await this.projects()).flatMap(({ title, places }) => places.map((place) => ({ title, place })));
      new Pick(app, "Open a view, a board or a document", all, ({ title, place }) => `${title} / ${place.title}`, ({ place }, event) => this.openPlace(place, event)).open();
    },
    async openLink(link) {
      const projects = await this.projects(), store = await this.store(), cards = {}; // from the store: at the start, Obsidian's own index can still be empty
      if (link.card || (link.view && !link.project)) for (const { id } of projects) cards[id] = (await store.children(id, "tasks", { shared: true })).items;
      const { card, form, document, place, today, error } = follow(link, projects, (project) => cards[project]);
      if (error) new Notice(error);
      else if (card) await this.openCard(card.project, card.id, workspace.getLeaf(false), true);
      else if (place) await this.openPlace(place);
      else if (document) new Ask(app, `New document in ${document.project.title}`, (title) => this.newDocument(document.project.id, title), { label: "Title", button: "Create", value: document.title, empty: "Untitled" }).open();
      else if (today) {
        await reveal();
        each(PANEL, (view) => view.showToday());
        if (!dueCards(projects, (project) => cards[project]).length) new Notice("No card is due today or earlier.");
      }
      else await this.askNewCard(form);
    },
    // A frame on a phone saves no file. The file goes where Obsidian puts the attachments of this vault.
    async saveFile(name, data) {
      if (!SAVED.test(name)) throw new Error("Pencils does not export this kind of file.");
      const path = await app.fileManager.getAvailablePathForAttachment(name.replace(/[\\/:*?"<>|#^[\]]/g, "-"));
      await vault.createBinary(path, data);
      new Notice(`Saved in this vault: ${path}`);
    },
    // A picture or a file of a card is in the vault already, so Obsidian shows it.
    openAttachment(url) {
      const [, project, name] = /^\/api\/projects\/([\w-]+)\/attachments\/([^/?]+)/.exec(url) || [], path = project && `${this.pathOf(project, "project").replace(/project\.md$/, "")}attachments/${decodeURIComponent(name)}`;
      const file = path && vault.getAbstractFileByPath(path);
      if (!file) return void new Notice("This file is not here.");
      const shows = app.viewRegistry.getTypeByExtension(file.extension); // Obsidian gives another kind to the device, and a new tab would stay empty
      if (shows || PAPER.test(file.extension)) return workspace.openLinkText(path, "", shows ? "tab" : false);
      new Notice(`Obsidian cannot show this kind of file. You find it in the vault: ${path}`, 0); // it can be a program
    },
    cardPanel: () => plugin.settings.cards === "panel" && !Platform.isPhone,
    showCards: () => each(TAB, (view) => view.send({ panel: view.panel })),
    // A phone has one place, so the card takes the tab and Back returns. Elsewhere the cards share one tab beside the list.
    async openCard(project, id, from, here = false) {
      const store = await this.store(), note = store.dataSources.note(project, id); // a note of a data source is a card of no project
      const file = vault.getAbstractFileByPath(note || store.file(project, "tasks", id).slice(1));
      if (!file) return void new Notice("The note of this card is not here.");
      const beside = () => workspace.getLeavesOfType("markdown").find((leaf) => (this.card(leaf.view.file) || (leaf === this.note?.leaf && leaf.view.file === this.note.file)) && !leaf.getViewState().pinned) || workspace.createLeafBySplit(from, "vertical");
      const leaf = Platform.isPhone || here ? from : beside();
      this.note = note && { leaf, file }; // and not a tab where the person opened the same note
      await leaf.openFile(file, { active: true });
    },
  };
  const home = pencils.home = homeDevice(plugin, pencils);
  pencils.update = updates(plugin, pencils);
  // Obsidian saves a typed text after two seconds. A save of Pencils asks for it at once, or one of the two is lost.
  const flush = async () => {
    for (const { view } of workspace.getLeavesOfType("markdown")) if (view instanceof MarkdownView && view.file?.path.startsWith(`${pencils.folder}/`)) await view.save();
  };
  cardView(plugin, pencils);
  let onCard = false, before; // before: the panel that the drawer had. The choice of a person stays until the last card closes
  const drawer = async () => {
    const { rightSplit } = workspace, card = Boolean(pencils.card(workspace.getMostRecentLeaf()?.view.file)), now = () => rightSplit.children[rightSplit.currentTab];
    if (!pencils.inDrawer() || !pencils.started() || card === onCard) return;
    onCard = card;
    const details = workspace.getLeavesOfType(DETAILS)[0];
    if (!card) {
      const others = rightSplit.children.filter((leaf) => leaf !== details); // after a restart, "before" can be the details too
      if (details && now() === details && others.length) rightSplit.selectTab(others.includes(before) ? before : others[0]);
      return;
    }
    before = now();
    const leaf = details || workspace.getRightLeaf(false);
    await leaf.setViewState({ type: DETAILS });
    if (onCard) rightSplit.selectTab(leaf);
  };
  workspace.onLayoutReady(drawer);
  for (const name of ["file-open", "layout-change"]) plugin.registerEvent(workspace.on(name, drawer));
  // Obsidian's own list of files opens a board in its Canvas. On a phone, the menu of a card opens its details: "pane" is its first part.
  plugin.registerEvent(workspace.on("file-menu", (menu, file) => {
    const [, project, board] = /^Projects\/([\w-]+)\/boards\/([^/]+)\.canvas$/.exec(pencils.addressOf(file)) || [];
    if (project && pencils.started()) menu.addItem((item) => item.setTitle("Open as a Pencils board").setIcon("layout-dashboard").onClick(async () => {
      const place = await pencils.place(project, "board", board);
      if (place) await pencils.openPlace(place); else new Notice("Pencils cannot read this board.");
    }));
    if (pencils.inDrawer() && pencils.started() && pencils.card(file)) {
      menu.sections?.splice(menu.sections.indexOf("quick") + 1, 0, "pencils"); // not in the API of Obsidian: without it, the line is the last one
      menu.addItem((item) => item.setSection("pencils").setTitle("Card details").setIcon("panel-right").onClick(() => pencils.openDetails()));
    }
  }));
  plugin.addSettingTab(new Settings(plugin, pencils));
  plugin.onExternalSettingsChange = async () => { // data.json from Sync
    const folder = pencils.folder;
    plugin.settings = { ...DEFAULTS, ...(await plugin.loadData()) };
    pencils.showCards();
    if (folder !== pencils.folder) pencils.changeFolder();
    else if (plugin.store) await home.inbox(); // it can have another project now
  };
  const save = pencils.save = debounce(() => { if (on) index?.save(); }, 5000, true); // after each answer of the store
  plugin.saveIndex = () => index?.save();
  plugin.register(() => { on = false; last++; }); // the folder of the plugin can be gone then. A lost index costs only time

  // A change from Obsidian's editor, from Sync or from a tab: the store reads the files again, and each tab asks for them.
  let taking = false; // the store tells of a change that this function gives it
  const notes = debounce(() => plugin.store?.dataSources.changed().catch(console.error), 1000); // a project can show other notes of the vault
  const files = new Set(), watched = (path) => ["Projects", "Organisations"].some((name) => path?.startsWith(`${pencils.folder}/${name}/`)); // as the watcher of the server
  const refresh = async () => {
    if (!on || !pencils.started()) return void files.clear(); // the start reads all
    const turn = ++last, store = await pencils.store();
    const all = [...files];
    files.clear();
    for (const file of all) if (!(await store.ownWrite(`/${file}`))) {
      taking = true; store.changed(`/${file}`); taking = false;
      await store.outside(`/${file}`);
      home.tend();
    }
    if (!home.chosen) home.tend(); // the first project of a new folder
    const projects = await pencils.projects();
    if (turn !== last) return; // a later change has its own turn
    each(TAB, (view) => view.follow(projects, store.version));
    each(PANEL, (view) => view.draw(projects));
    each(DETAILS, (view) => view.follow(projects, store.version));
    pencils.dress(); // Obsidian tells an open card of the change before the store knows it
  };
  const tell = debounce(refresh, 100);
  pencils.refresh = refresh;
  pencils.check = () => workspace.onLayoutReady(tell); // a tab from the last start: its files can be others now
  plugin.app.workspace.onLayoutReady(() => {
    for (const name of ["create", "modify", "delete", "rename"]) plugin.registerEvent(vault.on(name, (file, old) => {
      for (const path of [file.path, old]) if (watched(path) && !path.endsWith(".tmp")) { files.add(path); tell(); }
      if (["delete", "rename"].includes(name) && !watched(file.path)) notes();
      if (file.path === home.inboxPath && pencils.started()) home.inboxLater();
      if (file.path === home.notePath && plugin.store) home.look().then(() => (home.here !== plugin.store.home || home.newer !== plugin.store.readOnly) && home.open(plugin.store)).catch(console.error); // another device is the home device, or has a newer version now
    }));
    if (!workspace.getLeavesOfType(PANEL).length) workspace.getLeftLeaf(false)?.setViewState({ type: PANEL });
  });

  const style = document.head.createEl("style", { text: TAB_STYLE + CARD_STYLE + PANEL_STYLE });
  plugin.register(() => style.remove());
  dropLeases(app);
  plugin.registerView(TAB, (leaf) => new TabView(leaf, pencils));
  plugin.registerView(DETAILS, (leaf) => new DetailsView(leaf, pencils));
  plugin.registerView(PANEL, (leaf) => new ProjectsView(leaf, pencils));
  // The list "Today" follows the properties that Obsidian has in memory, and the clock.
  const today = debounce(() => each(PANEL, (view) => view.draw()), 1000);
  plugin.registerEvent(app.metadataCache.on("changed", ({ path }) => (watched(path) ? today() : notes())));
  plugin.registerEvent(app.metadataCache.on("resolved", () => { today(); notes(); }));
  plugin.registerDomEvent(document, "visibilitychange", () => today());
  plugin.registerInterval(window.setInterval(() => today(), 60_000));
  const reveal = async () => {
    const leaf = workspace.getLeavesOfType(PANEL)[0] || workspace.getLeftLeaf(false);
    await leaf.setViewState({ type: PANEL, active: true });
    await workspace.revealLeaf(leaf);
  };
  plugin.addCommand({ id: "projects", name: "Show the projects", callback: reveal });
  plugin.addCommand({ id: "inbox", name: "Make cards of the inbox note now", checkCallback: (asks) => {
    const can = pencils.started() && home.here && Boolean(plugin.settings.inbox);
    if (can && !asks) home.inbox(true);
    return can;
  } });
  const begin = (work) => () => (pencils.started() ? work() : reveal()); // the panel has the button "Start"
  plugin.addCommand({ id: "new-card", name: "New card", callback: begin(() => pencils.askNewCard()) });
  plugin.addCommand({ id: "open", name: "Open a view, a board or a document", callback: begin(() => pencils.openAny()) });
  plugin.registerObsidianProtocolHandler("pencils", ({ action, vault, ...link }) => begin(() => pencils.openLink(link))());
  plugin.addCommand({ id: "find-card", name: "Find a card", callback: begin(() => pencils.findCard()) });
  plugin.addCommand({ id: "card-details", name: "Card details", callback: () => pencils.openDetails() });
  plugin.addRibbonIcon("pencil", "Pencils projects", reveal);
}
