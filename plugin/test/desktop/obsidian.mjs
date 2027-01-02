// What each desktop test needs: a throw-away vault, an isolated Obsidian with the plugin, and short names for its parts.
// `page`, `vault` and the others change with each test: import them by name, and do not copy them at the top of a file.
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launch } from "./launch.mjs";

const here = new URL(".", import.meta.url).pathname;
export let scratch, vault, app, page, lines; // lines: the console of Obsidian and of the frames

// prepare(vault) changes the demo vault before Obsidian opens it. press: false leaves the button "Start" of a new device.
// touch: true is a touch screen.
export function useObsidian(prepare, options) {
  test.beforeEach(async () => {
    scratch = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-"));
    vault = path.join(scratch, "vault");
    execFileSync("node", [here + "make-vault.mjs", vault]);
    lines = [];
    await prepare?.(vault);
    await start(options);
  });
  test.afterEach(async ({}, info) => {
    if (info.status !== info.expectedStatus) console.log(lines.slice(-15).join("\n"));
    await app?.close();
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); // Obsidian's helpers write for a moment after the exit
  });
}
// Opens Obsidian on the vault. For a restart: `await app.close(); await start();`.
export async function start({ press = true, touch } = {}) {
  app = await launch(scratch, vault, { touch });
  page = app.page;
  page.on("console", (message) => lines.push(`${message.type()}: ${message.text()}${message.text().startsWith("Failed to load") ? ` ${message.location().url}` : ""}`));
  page.on("pageerror", (error) => lines.push(`uncaught: ${error.stack || JSON.stringify([error.name, error.message, String(error)])}`));
  const trust = page.getByRole("button", { name: /Trust author and enable plugins/i });
  const loaded = () => page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"], null, { timeout: 20000 });
  let first = false; // the second start does not ask. The plugin can load before the click has its answer
  await Promise.race([trust.waitFor({ state: "visible", timeout: 20000 }).then(() => { first = true; return trust.click(); }), loaded()]);
  await page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"]);
  if (first) { // Obsidian opens its settings then: 1.16 in a second window, where its next dialog would open too, and 1.12 in this one
    await settingsWindow();
    await page.evaluate(() => window.app.setting.close());
    await expect.poll(() => page.context().pages().length).toBe(1);
  }
  await page.locator(".modal-container").waitFor({ state: "detached" });
  if (press && !(await page.evaluate(() => window.app.loadLocalStorage("pencils-ready")))) {
    await command(page, "projects");
    await panel().getByRole("button", { name: "Start" }).click();
  }
}
export async function settingsWindow() {
  const other = () => page.context().pages().find((one) => one !== page);
  await expect.poll(async () => Boolean(other()) || await page.locator(".modal.mod-settings").count() > 0, { timeout: 10000 }).toBe(true);
  return other() || page;
}
// The choice "Open a card in" of the settings of Pencils.
export async function openCardsIn(name) {
  await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
  await (await settingsWindow()).locator(".setting-item", { hasText: "Open a card in" }).locator("select").first().selectOption({ label: name }); // 1.16 has a hidden second one
  await page.evaluate(() => window.app.setting.close());
  await expect.poll(() => page.context().pages().length).toBe(1);
  const cards = await page.evaluate(() => window.app.plugins.plugins.pencils.settings.cards); // in the file too: phone() loads Obsidian again
  await expect.poll(async () => fs.readFile(path.join(vault, ".obsidian/plugins/pencils/data.json"), "utf8").then((text) => JSON.parse(text).cards).catch(() => null)).toBe(cards);
}
export const OTHER_HOME = `---\ndevice: 0f0f0f0f-0000-4000-8000-000000000001\nname: "Desk"\n---\n`; // the note of another home device
export const command = (target, id) => target.evaluate((name) => window.app.commands.executeCommandById(`pencils:${name}`), id);
export const shot = async (target, name) => { await fs.mkdir(here + "../../dist", { recursive: true }); await target.screenshot({ path: `${here}../../dist/${name}.png` }); };

async function again(kind) {
  await page.waitForFunction((name) => document.body?.classList.contains(name) && window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"], kind, { timeout: 20000 });
}
export async function phone(kind = "is-phone", width = 390, height = 844) {
  await page.setViewportSize({ width, height }); // first: the app is a phone only on a narrow screen
  await page.evaluate(() => window.app.emulateMobile(true)).catch(() => {}); // the app loads again
  await again(kind);
}

// Real touches of the frame. held: what to do before the fingers move.
export async function fingers() {
  const session = await page.context().newCDPSession(page), send = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return async (from, to, held) => { // each finger goes from its first place to its last in 8 steps
    await send("touchStart", from);
    await held?.();
    for (let n = 1; n <= 8; n++) await send("touchMove", from.map(([x, y], i) => [x + (to[i][0] - x) * n / 8, y + (to[i][1] - y) * n / 8]));
    await send("touchEnd", []);
  };
}

// "Obsidian navigates" (the owner's choice, 30 December 2026): the projects are a panel in Obsidian's sidebar, each
// view and board is a tab without the bars of Pencils, and a card opens as its note.
export const active = ".workspace-leaf.mod-active", panel = () => page.locator('.workspace-leaf-content[data-type="pencils-projects"]');
export const inTab = () => page.frameLocator(`${active} iframe[data-page]`), rows = () => inTab().locator(".task-row[data-task-order-row]");
export const tabTitle = () => page.locator(`.workspace-tab-header.is-active.mod-active .workspace-tab-header-inner-title`);
export async function openPlace(name) {
  page.setDefaultTimeout(6000);
  await command(page, "projects");
  await panel().getByText(name, { exact: true }).click();
  await expect(page.locator(".is-phone .workspace-drawer.mod-left")).toBeHidden(); // Obsidian 1.12 loses the panel when it opens again before that
}
export const placeOf = (record) => record.on_disk || record.file; // the file has the title as its name, and `file` is the address with the ID
export const note = async (title, line = `title: ${title}`) => { // the file of a card, found without Obsidian
  const folder = path.join(vault, "Pencils", "Projects");
  for (const name of await fs.readdir(folder, { recursive: true })) if (/tasks\/.*\.md$/.test(name) && (await fs.readFile(path.join(folder, name), "utf8")).includes(`${line}\n`)) return path.join(folder, name);
  throw new Error(`No note has the line "${line}".`);
};
// A request from the frame to Obsidian's own address is a fault too: Obsidian shows an error window if the tab closes meanwhile.
// "illegal access" comes from Obsidian, also with the plugin off: its Settings window closed before its code there ended.
export const noFaults = () => expect.soft(lines.filter((line) => /^uncaught|no answer|FAILED|ERR_BLOCKED_BY_CLIENT/.test(line) && !/"illegal access"/.test(line))).toEqual([]);
