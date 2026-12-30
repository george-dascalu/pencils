// The home device does what two devices must not do at the same time, because Sync would bring two versions of one file:
// the register of the card numbers, and the upgrades of older projects. It is the first desktop that starts Pencils.
import { Notice, Platform, debounce } from "obsidian";
import { INBOX, takeInbox } from "./inbox.js";

const DEVICE = "pencils-device", NAME = "pencils-device-name", QUIET = 5000, MINUTE = 60_000, HOUR = 3_600_000;
const kind = () => (Platform.isIosApp ? (Platform.isPhone ? "iPhone" : "iPad") : Platform.isAndroidApp ? "Android" : Platform.isMacOS ? "Mac" : Platform.isWin ? "Windows PC" : "Linux PC");

export function homeDevice(plugin, pencils) {
  const { app } = plugin;
  let id = app.loadLocalStorage(DEVICE);
  if (!id) app.saveLocalStorage(DEVICE, id = crypto.randomUUID()); // in the storage of the device, which Sync does not carry
  const home = {
    get name() { return app.loadLocalStorage(NAME) || kind(); }, // comments and boards show it
    set name(text) { app.saveLocalStorage(NAME, text.trim() || null); },
    get here() { return plugin.settings.home?.id === id; },
    async claim() {
      plugin.settings.home = { id, name: home.name };
      await plugin.saveData(plugin.settings);
      await home.open(await pencils.store());
    },
    // At the start of a store, and when another device is the home device.
    async open(store) {
      store.home = home.here;
      await store.tidy(true);
      await store.purgeTrash();
      await home.inbox();
    },
    // The lines of the inbox note become cards one minute after the last change, so nobody loses a line that they type.
    get inboxPath() { return `${pencils.folder}/${INBOX}`; },
    async inbox(now = false) {
      const project = plugin.settings.inbox, file = app.vault.getAbstractFileByPath(home.inboxPath);
      if (!home.here || !project || !file) return;
      if (!now && Date.now() - file.stat.mtime < MINUTE - 1000) return void home.inboxLater();
      try {
        const count = await takeInbox(await pencils.store(), project);
        if (count) new Notice(count === 1 ? "The line of the inbox note is a card now." : `${count} lines of the inbox note are cards now.`);
      } catch (error) { new Notice(`The lines of the inbox note stay there: ${error.message}`); }
    },
    inboxLater: debounce(() => home.inbox(), MINUTE, true),
    // After a change from outside. It waits until nothing changes, because Sync brings the notes one by one.
    tend: debounce(async () => (await pencils.store()).tidy(), QUIET, true),
  };
  plugin.registerInterval(window.setInterval(() => pencils.started() && pencils.store().then((store) => store.purgeTrash()), HOUR));
  return home;
}
