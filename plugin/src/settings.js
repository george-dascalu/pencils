// The settings of the plugin. They are in data.json, so Sync gives each device the same folder.
import { version } from "../../package.json";
import { Modal, Notice, PluginSettingTab, Setting, normalizePath } from "obsidian";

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

// The new names before any file gets one (server/names.js).
class Names extends Modal {
  constructor(app, plan, change) { super(app); Object.assign(this, { plan, change }); }
  onOpen() {
    this.setTitle("Names of the files");
    this.contentEl.createEl("p", { text: "First wait until Obsidian Sync is done on all your devices. Then close Obsidian on the other ones." });
    const list = this.contentEl.createEl("ul", "pencils-names"), count = this.plan.length;
    for (const { from, to } of this.plan) list.createEl("li", { text: `${from} → ${to}` });
    new Setting(this.contentEl).addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) => button.setButtonText(count === 1 ? "Change 1 name" : `Change ${count} names`).setCta().onClick(async () => {
        button.setDisabled(true).setButtonText("Wait…"); // approximately 5 seconds for 1,000 files
        try { await this.change(); } catch (error) { new Notice(`Not all files have the new name: ${error.message}`, 0); }
        this.close();
      }));
  }
}

export class Settings extends PluginSettingTab {
  constructor(plugin, pencils) { super(plugin.app, plugin); this.pencils = pencils; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName("Folder").setDesc("The folder of Pencils in this vault.").addText((text) => {
      this.field = text.setValue(this.pencils.folder).inputEl;
      this.field.addEventListener("change", () => this.apply()); // not at each key: a change opens a new store
    });
    new Setting(this.containerEl).setName("Open a card in").setDesc("What a click on a card in a view opens. On a phone, each of them has the full page. A note of a data source opens as itself.")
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
    const inbox = new Setting(this.containerEl).setName("Inbox note").setDesc(`Each line of the note ${home.inboxPath} becomes a card of this project, one minute after the last change. The home device makes the cards. A line can name another project, a type, a date, a time and tags: “Garden bug: Fix the gate tomorrow 14:00-15:30 #tools”. A line such as “Weight: 71.4 kg” goes into the tracker with that name.`);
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
    const names = (text, options) => (button) => button.setButtonText(text).setDisabled(!home.here || !this.pencils.started()).onClick(async () => {
      const store = await this.pencils.store(), plan = await store.namePlan(options);
      if (!plan.length) return void new Notice("No file needs another name.");
      new Names(this.app, plan, () => store.giveNames(options)).open();
    });
    new Setting(this.containerEl).setName("Names of the files").setDesc("A project, a document and a board give their title to the file as its name. A card gives its ID and its title, such as GARD-12 Dig the beds. Files from an earlier version keep their name until you change them here, on the home device. You see the new names first.")
      .addButton(names("Change old names", { old: true })).addButton(names("Back to IDs", { back: true }));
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
    if (!folder) return void new Notice("Enter a folder of this vault. It cannot be a hidden folder.");
    if (folder === this.pencils.folder) return;
    this.plugin.settings.folder = folder;
    await this.plugin.saveData(this.plugin.settings);
    this.pencils.changeFolder();
  }
  hide() { // the window can close while the field still has the focus
    if (this.field && cleanFolder(this.field.value)) this.apply();
  }
}
