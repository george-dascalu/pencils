// The settings of the plugin. They are in data.json, so Sync gives each device the same folder.
import { version } from "../../package.json";
import { Notice, PluginSettingTab, Setting, normalizePath } from "obsidian";

export const DEFAULTS = { folder: "Pencils", cards: "note" };

// A folder of this vault that Obsidian shows and Sync carries, or null.
export function cleanFolder(text) {
  const path = normalizePath(text.trim());
  return path !== "/" && !path.split("/").some((part) => part.startsWith(".")) ? path : null;
}

const report = ({ ms, cards, kept, calls }) => {
  const parts = Object.entries(calls);
  return `Pencils ${version}. Last start: ${ms} ms to the list of projects. ${cards} cards. ${kept} notes from the index. ${parts.reduce((sum, [, n]) => sum + n, 0)} file calls (${parts.map((part) => part.join(" ")).join(", ")}).`;
};

export class Settings extends PluginSettingTab {
  constructor(plugin, pencils) { super(plugin.app, plugin); this.pencils = pencils; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName("Folder").setDesc("The folder of Pencils in this vault.").addText((text) => {
      this.field = text.setValue(this.pencils.folder).inputEl;
      this.field.addEventListener("change", () => this.apply()); // not at each key: a change opens a new store
    });
    new Setting(this.containerEl).setName("Open a card in").setDesc("What a click on a card in a view opens. On a phone it is always the note, and a note of a data source opens as itself.")
      .addDropdown((list) => list.addOptions({ note: "A note beside the view", panel: "A panel in the view" }).setValue(this.plugin.settings.cards).onChange(async (value) => {
        this.plugin.settings.cards = value;
        await this.plugin.saveData(this.plugin.settings);
        this.pencils.showCards();
      }));
    const { home } = this.pencils, { chosen } = home;
    new Setting(this.containerEl).setName("Name of this device").setDesc("Your comments show it.")
      .addText((text) => text.setValue(home.name).onChange((value) => { home.name = value; }));
    new Setting(this.containerEl).setName("Home device")
      .setDesc(`One device gives the cards their numbers and repairs them: ${home.here ? "this one" : chosen ? chosen.name : "none yet"}. Choose a desktop that you use each day.`)
      .addButton((button) => button.setButtonText("Use this device").setDisabled(home.here || home.newer || !this.pencils.started()).onClick(async () => { await home.claim(); this.display(); }));
    const inbox = new Setting(this.containerEl).setName("Inbox note").setDesc(`Each line of the note ${home.inboxPath} becomes a card of this project, one minute after the last change. The home device makes the cards. A line can name another project, a type, a date, a time and tags: “Garden bug: Fix the gate tomorrow 14:00-15:30 #tools”.`);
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
    new Setting(this.containerEl).setName("Data sources").setDesc("Calendars, Jira queries and lists of notes. Each project can show them beside its own cards.")
      .addButton((button) => button.setButtonText("Open").setDisabled(!this.pencils.started()).onClick(async () => {
        this.app.setting?.close(); // not in the published API
        await this.pencils.openDataSources();
      }));
    const { last } = this.plugin;
    if (last) new Setting(this.containerEl).setDesc(`Last start: ${(last.ms / 1000).toFixed(1)} s, ${last.cards} cards.`)
      .addButton((button) => button.setButtonText("Copy for a report").onClick(async () => {
        await this.containerEl.win.navigator.clipboard.writeText(report(last)); // the settings can be in a window of their own
        button.setButtonText("Copied");
      }));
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
