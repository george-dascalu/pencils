// The home device does what two devices must not do at the same time, because Sync would bring two versions of one file:
// the register of the card numbers, and the upgrades of older projects. It is the first desktop that starts Pencils.
import { Platform, debounce } from "obsidian";

const DEVICE = "pencils-device", NAME = "pencils-device-name", QUIET = 5000, HOUR = 3_600_000;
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
      await store.repair();
      await store.purgeTrash();
    },
    // After a change from outside. It waits until nothing changes, because Sync brings the notes one by one.
    tend: debounce(async () => {
      const store = await pencils.store();
      if (await store.untidy()) await store.repair();
    }, QUIET, true),
  };
  plugin.registerInterval(window.setInterval(() => pencils.started() && pencils.store().then((store) => store.purgeTrash()), HOUR));
  return home;
}
