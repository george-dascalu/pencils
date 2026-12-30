import { Plugin } from "obsidian";
import { native } from "./native.js";

export default class Pencils extends Plugin {
  onload() { native(this); }
}
