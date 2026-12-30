// The settings of the plugin. They are in data.json, so Sync gives each device the same folder.
import { Notice, PluginSettingTab, Setting, normalizePath } from "obsidian";

export const DEFAULTS = { folder: "Pencils" };

// A folder of this vault that Obsidian shows and Sync carries, or null.
export function cleanFolder(text) {
  const path = normalizePath(text.trim());
  return path !== "/" && !path.split("/").some((part) => part.startsWith(".")) ? path : null;
}

const lastStart = ({ ms, cards, kept, calls }) => {
  const parts = Object.entries(calls);
  return `Last start: ${ms} ms to the list of projects. ${cards} cards. ${kept} notes from the index. ${parts.reduce((sum, [, n]) => sum + n, 0)} file calls (${parts.map((part) => part.join(" ")).join(", ")}).`;
};

export class Settings extends PluginSettingTab {
  constructor(plugin, pencils) { super(plugin.app, plugin); this.pencils = pencils; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName("Folder").setDesc("The folder of Pencils in this vault.").addText((text) => {
      this.field = text.setValue(this.pencils.folder).inputEl;
      this.field.addEventListener("change", () => this.apply()); // not at each key: a change opens a new store
    });
    const { home } = this.pencils, chosen = this.plugin.settings.home;
    new Setting(this.containerEl).setName("Name of this device").setDesc("Your comments show it.")
      .addText((text) => text.setValue(home.name).onChange((value) => { home.name = value; }));
    new Setting(this.containerEl).setName("Home device")
      .setDesc(`One device gives the cards their numbers and repairs them: ${home.here ? "this one" : chosen ? chosen.name : "none yet"}. Choose a desktop that you use each day.`)
      .addButton((button) => button.setButtonText("Use this device").setDisabled(home.here || !this.pencils.started()).onClick(async () => { await home.claim(); this.display(); }));
    const inbox = new Setting(this.containerEl).setName("Inbox note").setDesc(`Each line of the note ${home.inboxPath} becomes a card of this project, one minute after the last change. The home device makes the cards.`);
    // Not after a wait: a list that joins the open page later stops the window of Obsidian 1.16.2.
    if (this.pencils.known) inbox.addDropdown((list) => {
      list.addOption("", "Off");
      for (const { id, title } of this.pencils.known) list.addOption(id, title);
      list.setValue(this.plugin.settings.inbox || "").onChange(async (value) => {
        this.plugin.settings.inbox = value;
        await this.plugin.saveData(this.plugin.settings);
        if (value && !this.app.vault.getAbstractFileByPath(home.inboxPath)) await this.app.vault.create(home.inboxPath, "");
        await home.inbox();
      });
    });
    if (this.plugin.last) this.containerEl.createEl("p", { cls: "setting-item-description", text: lastStart(this.plugin.last) });
  }
  async apply() {
    const folder = cleanFolder(this.field.value);
    if (!folder) return void new Notice("Give a folder in this vault. It cannot be hidden.");
    if (folder === this.pencils.folder) return;
    this.plugin.settings.folder = folder;
    await this.plugin.saveData(this.plugin.settings);
    this.pencils.changeFolder();
  }
  hide() { // the window can close while the field still has the focus
    if (this.field && cleanFolder(this.field.value)) this.apply();
  }
}
