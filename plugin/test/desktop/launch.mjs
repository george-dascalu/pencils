import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

// OBSIDIAN_ASAR: optional path of an Obsidian app file to run in place of the packaged version. The file is
// only read: a copy goes into the throw-away profile.
// touch: the pages see a finger and no mouse, as on an iPhone and an iPad.
export async function launch(scratch, vault, { asar = process.env.OBSIDIAN_ASAR, touch = false } = {}) {
  const home = path.join(scratch, "home"), profile = path.join(home, ".config", "obsidian");
  await fs.mkdir(profile, { recursive: true });
  if (asar) await fs.copyFile(asar, path.join(profile, path.basename(asar)));
  await fs.writeFile(path.join(profile, "obsidian.json"), JSON.stringify({
    vaults: { test: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true,
  }));
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent" };
  // The graphics card belongs to the owner's work: these name only drivers that draw without it.
  Object.assign(env, { __EGL_VENDOR_LIBRARY_FILENAMES: "/usr/share/glvnd/egl_vendor.d/50_mesa.json", VK_DRIVER_FILES: "/usr/share/vulkan/icd.d/lvp_icd.json" });
  delete env.DISPLAY; delete env.WAYLAND_DISPLAY; delete env.WAYLAND_SOCKET; delete env.XDG_RUNTIME_DIR;
  const child = spawn("/usr/bin/obsidian", [
    "--ozone-platform=headless", "--ozone-override-screen-size=1280,900", "--disable-gpu",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    ...(touch ? ["--touch-events=enabled", "--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1"] : []),
  ], { env, stdio: ["ignore", "ignore", "pipe"] });
  process.once("exit", () => child.kill()); // a run that stops in the middle of a test leaves no Obsidian open
  child.stderr.on("data", (chunk) => { if (/FATAL|Check failed/.test(chunk)) console.log(`Obsidian crashed: ${chunk}`); }); // a crash looks like a slow test
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Obsidian gave no DevTools address in 30 s")), 30000);
    child.stderr.on("data", (chunk) => {
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(String(chunk));
      if (found) { clearTimeout(timer); resolve(found[1]); }
    });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Obsidian stopped with code ${code}`)); });
  });
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent("page");
  return { page, async close() {
    await browser.close().catch(() => {});
    if (child.exitCode === null) { const gone = new Promise((resolve) => child.once("exit", resolve)); child.kill(); await gone; }
  } };
}
