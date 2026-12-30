import { _electron as electron } from 'playwright';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, useApp } from '../fixtures.mjs';

const require = createRequire(import.meta.url), root = fileURLToPath(new URL('../../', import.meta.url));
const app = useApp(async store => {
  const project = await store.createProject({ title: 'Desktop workspace' });
  const card = await store.createTask(project.id, { title: 'Desktop card' });
  const board = (await store.snapshot(project.id)).boards[0];
  return { project, card, board };
});
let native, profile;
test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Electron includes its own Chromium runtime.');
  profile = await fs.mkdtemp(path.join(os.tmpdir(), 'pencils-electron-'));
});
test.afterEach(async () => {
  await native?.close(); native = null;
  if (profile) await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 });
});
async function launch(server = app.base) {
  const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
  const args = process.env.PENCILS_DESKTOP_EXECUTABLE ? [] : [root];
  if (process.platform === 'linux') {
    // A headless Playwright browser does not make electron.launch headless. Keep all native
    // windows off the owner's desktop, including launches in the affected/release suites.
    args.unshift('--ozone-platform=headless', '--ozone-override-screen-size=1920,1080');
    delete env.DISPLAY; delete env.WAYLAND_DISPLAY; delete env.WAYLAND_SOCKET; delete env.XDG_RUNTIME_DIR;
    env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=/nonexistent';
  }
  native = await electron.launch({ chromiumSandbox: true, executablePath: process.env.PENCILS_DESKTOP_EXECUTABLE || require('electron'), args, env: { ...env, PENCILS_SERVER_URL: server, PENCILS_DESKTOP_USER_DATA: profile } });
  return native;
}
async function workspace() {
  await expect.poll(() => native.windows().some(page => page.url().startsWith(app.base))).toBe(true);
  const page = native.windows().find(page => page.url().startsWith(app.base));
  await expect(page.locator('.topbar')).toBeAttached();
  await expect.poll(() => native.evaluate(({ BrowserWindow }, base) => {
    const windows = BrowserWindow.getAllWindows();
    return windows.length === 1 && windows[0].webContents.getURL().startsWith(base) && windows[0].isVisible();
  }, app.base)).toBe(true);
  // A shown Wayland window can still be waiting for keyboard focus from the compositor.
  await native.evaluate(({ BrowserWindow }, base) => {
    const win = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base));
    win.focus(); win.webContents.focus();
  }, app.base);
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  return page;
}
const zoom = () => native.evaluate(({ BrowserWindow }, base) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base)).webContents.getZoomFactor(), app.base);
const menuZoom = action => native.evaluate(({ Menu }, action) => Menu.getApplicationMenu().getMenuItemById(`app-zoom-${action}`).click(), action);

test('automated Linux app windows have no connection to the personal desktop', async () => {
  test.skip(process.platform !== 'linux', 'Linux display isolation.');
  await launch(); await workspace();
  expect(await native.evaluate(({ app, screen }) => ({
    platform: app.commandLine.getSwitchValue('ozone-platform'),
    display: process.env.DISPLAY, wayland: process.env.WAYLAND_DISPLAY,
    socket: process.env.WAYLAND_SOCKET, runtime: process.env.XDG_RUNTIME_DIR,
    bus: process.env.DBUS_SESSION_BUS_ADDRESS,
    size: screen.getPrimaryDisplay().size,
  }))).toEqual({ platform: 'headless', display: undefined, wayland: undefined, socket: undefined, runtime: undefined, bus: 'unix:path=/nonexistent', size: { width: 1920, height: 1080 } });
});

test('the app starts with Chromium sandboxing enabled', async () => {
  await launch(); await workspace();
  expect(await native.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox'))).toBe(false);
});

test('app zoom shortcuts resize the interface and persist across reloads and restarts', async () => {
  await launch(); const page = await workspace(), width = await page.evaluate(() => innerWidth);
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', ctrlKey: true, bubbles: true, cancelable: true }));
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }));
  });
  expect(await zoom()).toBeCloseTo(1);
  await page.keyboard.press('Control+=');
  await expect.poll(zoom).toBeCloseTo(1.1);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(width);
  await page.reload(); await workspace(); await expect.poll(zoom).toBeCloseTo(1.1);
  await native.close(); native = null;
  await launch(''); const reopened = await workspace(); await expect.poll(zoom).toBeCloseTo(1.1);
  await reopened.keyboard.press('Control+-'); await expect.poll(zoom).toBeCloseTo(1);
  await reopened.keyboard.press('Control+Shift+='); await expect.poll(zoom).toBeCloseTo(1.1);
  await reopened.keyboard.press('Control+0'); await expect.poll(zoom).toBeCloseTo(1);
});

test('native View zoom controls and Ctrl-wheel zoom the app', async () => {
  await launch(); const page = await workspace();
  await menuZoom('in'); await expect.poll(zoom).toBeCloseTo(1.1);
  await menuZoom('out'); await expect.poll(zoom).toBeCloseTo(1);
  await page.mouse.move(500, 350);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
  await expect.poll(zoom).toBeCloseTo(1.1);
  await menuZoom('reset'); await expect.poll(zoom).toBeCloseTo(1);
});

test('board zoom keeps its own shortcuts while View can still scale the app', async () => {
  await launch(); const page = await workspace();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${app.base}/#project/${app.project.id}/board`);
  await expect(page.locator('#canvas')).toBeVisible();
  await page.keyboard.press('Control+0');
  const transform = () => page.locator('#canvas-world').evaluate(element => element.style.transform);
  const before = await transform();
  await page.keyboard.press('Control+='); await expect.poll(transform).not.toBe(before);
  expect(await zoom()).toBeCloseTo(1);
  await page.mouse.move(500, 350);
  const beforeWheel = await transform();
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
  await expect.poll(transform).not.toBe(beforeWheel);
  expect(await zoom()).toBeCloseTo(1);
  const camera = await transform();
  await menuZoom('in'); await expect.poll(zoom).toBeCloseTo(1.1);
  expect(await transform()).toBe(camera);
});

test('the native app loads the shared workspace, saves a card and keeps renderer privileges isolated', async () => {
  await launch(); const page = await workspace();
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${app.card.id}"]:visible`).first().click();
  await expect(page.locator('#task-form')).toBeVisible();
  await page.locator('#task-form [name="title"]').fill('Edited in Electron');
  await page.locator('#task-form [name="title"]').press('Tab');
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.find(t => t.id === app.card.id)?.title).toBe('Edited in Electron');
  expect(await page.evaluate(() => [typeof window.require, typeof window.process, typeof window.pencilsConnection])).toEqual(['undefined', 'undefined', 'undefined']);
  const prefs = await native.evaluate(({ BrowserWindow }, base) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base)).webContents.getLastWebPreferences(), app.base);
  expect(prefs).toMatchObject({ nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false });
  await page.screenshot({ path: test.info().outputPath('pencils-desktop-workspace.png') });
});

test('an unreachable server has an accessible retry screen and accepts a working address', async () => {
  await launch('http://127.0.0.1:1');
  const page = await native.firstWindow();
  await expect(page.locator('#connection-status')).toHaveAttribute('data-error', '');
  await expect(page.getByLabel('Server address')).toBeEditable();
  await page.getByLabel('Server address').fill('file:///etc/passwd');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('#connection-status')).toContainText('server address');
  await page.screenshot({ path: test.info().outputPath('pencils-desktop-connection.png') });
  await page.getByLabel('Server address').fill(app.base);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await workspace();
  const saved = JSON.parse(await fs.readFile(path.join(profile, 'desktop.json'), 'utf8'));
  expect(saved.server).toBe(app.base);
});

test('server, window size and browser preferences survive closing and reopening the app', async () => {
  await launch(); const page = await workspace();
  await page.evaluate(() => localStorage.setItem('desktop-persistence-check', 'kept'));
  await native.evaluate(({ BrowserWindow }, base) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base)).setBounds({ width: 1000, height: 700 }), app.base);
  // Wayland applies the compositor's size asynchronously; close only after the resize lands.
  await expect.poll(() => native.evaluate(({ BrowserWindow }, base) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base)).getNormalBounds().width, app.base)).toBe(1000);
  await native.close(); native = null;
  expect(JSON.parse(await fs.readFile(path.join(profile, 'desktop.json'), 'utf8')).bounds).toMatchObject({ width: 1000, height: 700 });
  await launch(''); const restored = await workspace();
  expect(await restored.evaluate(() => localStorage.getItem('desktop-persistence-check'))).toBe('kept');
  await expect.poll(() => native.evaluate(({ BrowserWindow }, base) => {
    const { width, height } = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(base)).getNormalBounds();
    return { width, height };
  }, app.base)).toEqual({ width: 1000, height: 700 });
});

test('unsafe links and untrusted navigation cannot replace the app or create privileged windows', async () => {
  await launch(); const page = await workspace();
  const before = page.url();
  await native.evaluate(({ shell }) => { globalThis.openedLinks = []; shell.openExternal = async url => { globalThis.openedLinks.push(url); }; });
  await page.evaluate(() => { window.open('file:///etc/passwd'); window.open('javascript:alert(1)'); });
  await expect.poll(() => native.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  expect(await native.evaluate(() => globalThis.openedLinks)).toEqual([]);
  await page.evaluate(() => { const link = document.createElement('a'); link.href = 'data:text/html,<h1>Untrusted</h1>'; document.body.append(link); link.click(); link.remove(); });
  expect(page.url()).toBe(before);
  await page.evaluate(() => window.open('https://example.com/notes'));
  await expect.poll(() => native.evaluate(() => globalThis.openedLinks)).toEqual(['https://example.com/notes']);
});

// Owner request F0.23-60: a card, document or board opens in a window of its own, which keeps the
// workspace's guards, its zoom keys and its isolation (public/item-window.js builds the address).
test('an item opens in a window of its own that keeps the workspace guards', async () => {
  await launch(); const page = await workspace();
  // The build tells the web app it opens item windows, so the menus offer them (public/item-window.js).
  expect(await page.evaluate(() => navigator.userAgent)).toMatch(/ PencilsItemWindows\/1$/);
  await native.evaluate(({ shell }) => { globalThis.openedLinks = []; shell.openExternal = async url => { globalThis.openedLinks.push(url); }; });
  const card = await app.store.createTask(app.project.id, { title: 'Window card' });
  const address = `${app.base}/?window=card&card=${card.id}#project/${app.project.id}/overview`;
  await page.evaluate(address => window.open(address, '_blank', 'noopener'), address);
  await expect.poll(() => native.windows().some(win => win.url() === address)).toBe(true);
  const item = native.windows().find(win => win.url() === address);
  await expect(item.locator('#task-form [name=title]')).toHaveValue('Window card');
  await expect(item.locator('html')).toHaveAttribute('data-item-window', 'card');
  const windows = () => native.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => ({ url: win.webContents.getURL(), visible: win.isVisible() })));
  expect(await windows()).toEqual(expect.arrayContaining([{ url: address, visible: true }, expect.objectContaining({ url: page.url() })]));
  expect(page.url(), 'the workspace stays where it was').not.toContain('window=');
  // The same renderer isolation and zoom keys as the workspace (a board keeps the keys for its canvas).
  expect(await item.evaluate(() => [typeof require, typeof process, typeof window.pencilsDesktop])).toEqual(['undefined', 'undefined', 'undefined']);
  const itemZoom = () => native.evaluate(({ BrowserWindow }, address) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL() === address).webContents.getZoomFactor(), address);
  await item.evaluate(() => document.activeElement?.blur());
  await item.keyboard.press('Control+0');
  await item.keyboard.press('Control+=');
  await expect.poll(itemZoom).toBeGreaterThan(1);
  // Its links and windows follow the workspace's rules.
  await item.evaluate(() => { window.open('file:///etc/passwd'); window.open('javascript:alert(1)'); window.open('https://example.com/card-link'); });
  await expect.poll(() => native.evaluate(() => globalThis.openedLinks)).toEqual(['https://example.com/card-link']);
  await item.evaluate(() => { const link = document.createElement('a'); link.href = 'data:text/html,<h1>Untrusted</h1>'; document.body.append(link); link.click(); link.remove(); });
  expect(item.url()).toBe(address);
  expect((await windows()).length).toBe(2);
});

const live = () => app.store.events.listenerCount('change');
// Improvement report, item 18: each window holds one live-event connection, and Chromium gives one
// server 6 connections over HTTP/1.1. A window past that number must still load, and every window
// must still get answers (a save is a request too).
test('seven item windows all load and hold live events, and requests still get answers', async () => {
  await launch(); const page = await workspace();
  // The workspace alone: a connection of the test before this one has gone by then.
  await expect.poll(live).toBe(1);
  const addresses = [];
  for (let n = 1; n <= 7; n++) {
    const card = await app.store.createTask(app.project.id, { title: `Window ${n}` });
    const address = `${app.base}/?window=card&card=${card.id}#project/${app.project.id}/overview`;
    addresses.push(address);
    await page.evaluate(address => window.open(address, '_blank', 'noopener'), address);
    await expect.poll(() => native.windows().some(win => win.url() === address)).toBe(true);
    await expect(native.windows().find(win => win.url() === address).locator('#task-form [name=title]'), `item window ${n}`).toHaveValue(`Window ${n}`);
  }
  await expect.poll(live, 'each item window holds its own connection').toBe(8);
  const answers = win => win.evaluate(() => fetch('/api/health', { signal: AbortSignal.timeout(5000) }).then(response => response.ok, () => false));
  expect(await answers(page), 'the workspace').toBe(true);
  expect(await answers(native.windows().find(win => win.url() === addresses.at(-1))), 'the last item window').toBe(true);
});

// The switch that lifts the limit names the server of the start. A server chosen later keeps the
// limit until the next start, so it gets 3 item windows: more would leave no connection for a save.
test('a server chosen after the start gets three item windows, and requests still get answers', async () => {
  await launch('http://localhost:1');
  const connect = await native.firstWindow();
  await connect.getByLabel('Server address').fill(app.base);
  await connect.getByRole('button', { name: 'Connect', exact: true }).click();
  const page = await workspace();
  await expect.poll(live).toBe(1);
  const count = () => native.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().includes('window=card')).length);
  for (let n = 1; n <= 4; n++) {
    const card = await app.store.createTask(app.project.id, { title: `Later ${n}` });
    // Without noopener the page learns at once if the app refused the window.
    const opened = await page.evaluate(address => !!window.open(address, '_blank'), `${app.base}/?window=card&card=${card.id}#project/${app.project.id}/overview`);
    expect(opened, `item window ${n}`).toBe(n <= 3);
  }
  await expect.poll(count).toBe(3);
  await expect.poll(live, 'the workspace and three item windows hold a connection each').toBe(4);
  expect(await page.evaluate(() => fetch('/api/health', { signal: AbortSignal.timeout(5000) }).then(response => response.ok, () => false))).toBe(true);
});

test('workspace exports download through Electron without navigating away', async () => {
  await launch(); const page = await workspace(), before = page.url(), destination = path.join(profile, 'export.md');
  await native.evaluate(({ session }, destination) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(destination));
  }, destination);
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['# Desktop export\n'], { type: 'text/markdown' }));
    link.download = 'export.md'; document.body.append(link); link.click(); link.remove();
  });
  await expect.poll(() => fs.readFile(destination, 'utf8').catch(() => '')).toBe('# Desktop export\n');
  expect(page.url()).toBe(before);
});
