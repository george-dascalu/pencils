// The parts of the module "obsidian" that a test without Obsidian touches. normalizePath is as in Obsidian 1.16.
export const normalizePath = (path) => path.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, "") || "/";
export class PluginSettingTab {}
export class Modal {}
export class Setting {}
export class Notice {}
export const debounce = (run) => run;
