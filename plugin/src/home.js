// The home device does what two devices must not do at the same time, because Sync would bring two versions of one file:
// the register of the card numbers, the correction of notes and the cards of the inbox note. It is the first desktop that
// starts Pencils. A note says which device it is, because Sync does not carry the settings of a plugin at first.
import { Notice, Platform, debounce } from "obsidian";
import { INBOX, takeInbox } from "./inbox.js";

const DEVICE = "pencils-device", NAME = "pencils-device-name", QUIET = 5000, MINUTE = 60_000, HOUR = 3_600_000;
const kind = () => (Platform.isIosApp ? (Platform.isPhone ? "iPhone" : "iPad") : Platform.isAndroidApp ? "Android" : Platform.isMacOS ? "Mac" : Platform.isWin ? "Windows PC" : "Linux PC");

const HOME = "Home device.md";

// The ID and the name in the note, or null without a note, or with one that Sync merged from two.
export function homeOf(text) {
  const id = /^device: *([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\s*$/m.exec(text)?.[1];
  let name = "";
  try { name = JSON.parse(/^name: *(".*")\s*$/m.exec(text)[1]); } catch { /* a person can change it */ }
  return id ? { id, name: name || "another device" } : null;
}
const homeNote = (id, name) => `---\ndevice: ${id}\nname: ${JSON.stringify(name)}\n---\nThis device gives the cards of Pencils their numbers and corrects them. To use another one, open the settings of Pencils there. Do not delete this note.\n`;

export function homeDevice(plugin, pencils) {
  const { app } = plugin;
  let id = app.loadLocalStorage(DEVICE);
  if (!id) app.saveLocalStorage(DEVICE, id = crypto.randomUUID()); // in the storage of the device, which Sync does not carry
  const home = {
    get name() { return app.loadLocalStorage(NAME) || kind(); }, // comments and boards show it
    set name(text) { app.saveLocalStorage(NAME, text.trim() || null); },
    get id() { return id.slice(0, 8); },
    chosen: null,
    get here() { return home.chosen?.id === id; },
    get notePath() { return `${pencils.folder}/${HOME}`; },
    async look() {
      const text = await app.vault.adapter.read(home.notePath).catch(() => null);
      home.chosen = text === null ? null : homeOf(text);
      home.free = text === null; // with a note that nobody can read, the person decides, or two desktops would write it in turns
    },
    async claim() {
      (await pencils.store()).home = true; // so the note, which comes back as a change, starts nothing
      await app.vault.adapter.write(home.notePath, homeNote(id, home.name));
      await home.open(await pencils.store());
    },
    // At the start of a store, and when another device is the home device.
    async open(store) {
      await home.look();
      if (home.free && Platform.isDesktopApp && app.vault.getAbstractFileByPath(`${pencils.folder}/Projects`)) return home.claim();
      if (!home.free && !home.chosen && Platform.isDesktopApp) new Notice("Two devices are the home device of Pencils, or none. Choose one in the settings of Pencils.", 0);
      Object.assign(store, { home: home.here, person: home.name });
      await store.settleAll();
      await store.tidy(true);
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
        const count = await takeInbox(await pencils.store(), project);
        if (count) new Notice(count === 1 ? "The line of the inbox note is a card now." : `${count} lines of the inbox note are cards now.`);
      } catch (error) { new Notice(`The lines of the inbox note stay there: ${error.message}`); }
    },
    inboxLater: debounce(() => home.inbox(), MINUTE, true),
    // After a change from outside. It waits until nothing changes, because Sync brings the notes one by one.
    tend: debounce(async () => { const store = await pencils.store(); return home.chosen || !home.free ? store.tidy() : home.open(store); }, QUIET, true),
  };
  plugin.registerInterval(window.setInterval(() => pencils.started() && pencils.store().then((store) => store.purgeTrash()), HOUR));
  return home;
}
