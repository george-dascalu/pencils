// The home device does what two devices must not do at the same time, because Sync would bring two versions of one file:
// the register of the card numbers, the correction of notes and the cards of the inbox note. It is the first desktop that
// starts Pencils. A note says which device it is, because Sync does not carry the settings of a plugin at first.
import { Notice, Platform, debounce } from "obsidian";
import { FORMAT, HOME, homeNote, homeOf } from "../../server/home-note.js";
import { INBOX, takeInbox } from "./inbox.js";

const DEVICE = "pencils-device", NAME = "pencils-device-name", FORM = "pencils-format", QUIET = 5000, MINUTE = 60_000, HOUR = 3_600_000;
const kind = () => (Platform.isIosApp ? (Platform.isPhone ? "iPhone" : "iPad") : Platform.isAndroidApp ? "Android" : Platform.isMacOS ? "Mac" : Platform.isWin ? "Windows PC" : "Linux PC");

export function homeDevice(plugin, pencils) {
  const { app } = plugin;
  let id = app.loadLocalStorage(DEVICE);
  if (!id) app.saveLocalStorage(DEVICE, id = crypto.randomUUID()); // in the storage of the device, which Sync does not carry
  const home = {
    get name() { return app.loadLocalStorage(NAME) || kind(); }, // comments and boards show it
    set name(text) { app.saveLocalStorage(NAME, text.trim() || null); },
    get id() { return id.slice(0, 8); },
    chosen: null,
    newer: false, // the files have a form that this version does not know
    form: FORMAT, // the form that the home device knows
    get here() { return home.chosen?.id === id && !home.newer; },
    get notePath() { return `${pencils.folder}/${HOME}`; },
    async look() {
      const { adapter } = app.vault, read = () => adapter.read(home.notePath).catch(() => null);
      let text = await read();
      if (text === "") { await new Promise((done) => setTimeout(done, 1000)); text = await read(); } // a file is empty for a moment while another program writes it
      const note = homeOf(text);
      home.chosen = note?.id ? note : null;
      home.free = !note && (text !== null || !(await adapter.exists(home.notePath))); // with a note that nobody can read, the person decides, or two desktops would write it in turns
      if (note?.format) app.saveLocalStorage(FORM, note.format); // for a note that is deleted, empty or cut later: the files still have the newer form
      home.newer = (app.loadLocalStorage(FORM) || 0) > FORMAT;
      home.form = home.here ? FORMAT : note ? note.format ?? 0 : app.loadLocalStorage(FORM) || FORMAT;
      if (home.here && note.format < FORMAT) await adapter.write(home.notePath, homeNote(id, home.name)); // before the first save in the new form
    },
    async claim() {
      (await pencils.store()).home = true; // so the note, which comes back as a change, starts nothing
      await app.vault.adapter.write(home.notePath, homeNote(id, home.name));
      await home.open(await pencils.store());
    },
    // At the start of a store, and when another device is the home device.
    async open(store) {
      await home.look();
      if (home.free && !home.newer && Platform.isDesktopApp && app.vault.getAbstractFileByPath(`${pencils.folder}/Projects`)) return home.claim();
      if (!home.free && !home.chosen && !home.newer && Platform.isDesktopApp) new Notice("Two devices are the home device of Pencils, or none. Choose one in the settings of Pencils.", 0);
      const waits = home.newer && !(await pencils.update.look()); // without a new version here, there is no button "Restart"
      home.waits?.hide();
      if (waits) home.waits = new Notice("Another device has a newer version of Pencils. This device shows your projects, but it saves no change until it has that version too. Wait for Sync, then restart Obsidian.", 0);
      Object.assign(store, { home: home.here, person: home.name, readOnly: home.newer, patience: MINUTE });
      if (home.newer) return;
      await store.settleAll();
      if (await store.tidy(true)) home.later();
      await store.purgeTrash();
      await home.inbox();
    },
    // The lines of the inbox note become cards one minute after the last change, so nobody loses a line that they type.
    get inboxPath() { return `${pencils.folder}/${INBOX}`; },
    async inbox(now = false) {
      const project = plugin.settings.inbox, file = app.vault.getAbstractFileByPath(home.inboxPath);
      if (!home.here || !project || !file) return;
      if (!now) await (await pencils.store()).flush(); // a line that a person types now is a change too
      if (!now && Date.now() - file.stat.mtime < MINUTE - 1000) return void home.inboxLater();
      try {
        const { cards, entries } = await takeInbox(await pencils.store(), project, new Date(file.stat.mtime));
        const made = [cards && `${cards} ${cards === 1 ? "card" : "cards"}`, entries && `${entries} ${entries === 1 ? "entry" : "entries"} in trackers`].filter(Boolean);
        if (made.length) new Notice(`New from the inbox note: ${made.join(" and ")}.`);
      } catch (error) { new Notice(`The lines of the inbox note stay there: ${error.message}`); }
    },
    inboxLater: debounce(() => home.inbox(), MINUTE, true),
    // After a change from outside. It waits until nothing changes, because Sync brings the notes one by one.
    tend: debounce(async () => {
      const store = await pencils.store();
      if (home.free && !home.newer && Platform.isDesktopApp) return home.open(store);
      if (await store.tidy() || store.before.size) home.later(); // a file that another device writes now, or a value that waits for the note which explains it
    }, QUIET, true),
    later: debounce(() => home.tend(), MINUTE, true),
  };
  plugin.registerInterval(window.setInterval(() => pencils.started() && pencils.store().then((store) => store.purgeTrash()), HOUR));
  return home;
}
