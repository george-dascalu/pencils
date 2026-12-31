import { Plugin } from "obsidian";
import { native } from "./native.js";
import { DEFAULTS } from "./settings.js";

export default class Pencils extends Plugin {
  async onload() {
    this.settings = { ...DEFAULTS, ...(await this.loadData()) };
    native(this);
  }
}
