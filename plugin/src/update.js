// Obsidian loads the code of a plugin only at its start, and a phone stays open for days. So after Sync brought a newer version, the old
// code still runs. This finds the new files and says it one time, with a button that starts Obsidian again.
import { Notice, debounce } from "obsidian";
import { version } from "../../package.json";

// The version of the files on this device if it is newer than `than`, or nothing. Sync brings the two files one by one. Obsidian reads
// the manifests only at its start, so this reads the file. The build puts the version into the code as `a="1.2.3"`.
export async function newVersion(adapter, dir, than = version) {
  try {
    const { version: next } = JSON.parse(await adapter.read(`${dir}/manifest.json`));
    return next.localeCompare(than, undefined, { numeric: true }) > 0 && (await adapter.read(`${dir}/main.js`)).includes(`="${next}"`) ? next : "";
  } catch { return ""; } // a file that is away, or half of one
}

export function updates(plugin, pencils) {
  const { app } = plugin, { dir } = plugin.manifest;
  let here = "", said = "", notice;
  const ask = (text) => { notice?.hide(); notice = new Notice(text, 0).addButton("Restart", restart); };
  const restart = async () => {
    try {
      const open = await pencils.settle();
      if (open) return ask(`"${open}" has a change that is not saved. Save it or close it. Then restart Obsidian.`);
      if (!app.commands.executeCommandById("app:reload")) new Notice("Close Obsidian. Then open it again.", 0); // commands are not in the published API
    } catch (error) { ask(`Obsidian did not restart, because a text is not saved: ${error.message}`); }
  };
  // True if a newer version is on this device. The message comes one time for each text.
  const look = async () => {
    here = await newVersion(app.vault.adapter, dir, here || version) || here;
    if (!here) return false;
    const text = `Pencils ${here} is on this device. Restart Obsidian to use it.${pencils.home.newer ? " Until then, this device saves no change." : ""}`;
    if (text !== said) {
      said = text;
      pencils.home.waits?.hide();
      ask(text);
    }
    return true;
  };
  const later = debounce(look, 1000, true);
  app.workspace.onLayoutReady(later); // files that came while Obsidian started
  plugin.registerEvent(app.vault.on("raw", (path) => { if ([`${dir}/main.js`, `${dir}/manifest.json`].includes(path)) later(); })); // not in the published API: also the hidden files
  plugin.registerDomEvent(document, "visibilitychange", () => { if (!document.hidden) later(); });
  plugin.register(() => { later.cancel(); notice?.hide(); });
  return { look };
}
