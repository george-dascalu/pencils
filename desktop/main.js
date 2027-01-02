import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, net, screen, session, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_SERVER, normalizeServerURL, navigationAllowed, itemWindowAllowed, externalURL, restoreBounds, readPreferences, writePreferences } from './config.js';
import { normalizeZoom, stepZoom } from './zoom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const connectionURL = pathToFileURL(path.join(here, 'connection.html')).href;
const icon = path.join(here, '../public/icon-1024.png');
app.setName('Pencils');
if (process.env.PENCILS_DESKTOP_USER_DATA) app.setPath('userData', path.resolve(process.env.PENCILS_DESKTOP_USER_DATA));
app.setDesktopName('pencils.desktop');
// Tells the web app this build opens cards, documents and boards in windows of their own (F0.23-60);
// older builds would load such an address in the workspace itself.
app.userAgentFallback = `${app.userAgentFallback} PencilsItemWindows/1`;

let workspace = null, connection = null, preferences = {}, server = '', connecting = false, automatic = false, problem = '';
// Windows that each hold one card, document or board (F0.23-60).
const items = new Set();
const secure = { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false };
const background = () => nativeTheme.shouldUseDarkColors ? '#1e2521' : '#f9f9f5';
const persist = () => writePreferences(app.getPath('userData'), preferences);
function bringForward(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function openExternal(value) {
  const url = externalURL(value);
  if (url) shell.openExternal(url).catch(() => dialog.showErrorBox('The link did not open', 'Your default browser did not open this address.'));
}
function savedServer() {
  try { return normalizeServerURL(process.env.PENCILS_SERVER_URL || preferences.server || DEFAULT_SERVER); }
  catch { return DEFAULT_SERVER; }
}
// Each window holds one live-event connection, and Chromium gives one server 6 connections over
// HTTP/1.1: the 5th item window never loaded, and then no window got an answer to a save. The switch
// that lifts the limit works only from the start, so it names the server that this start connects to.
preferences = readPreferences(app.getPath('userData'));
const freeHost = new URL(savedServer()).hostname;
app.commandLine.appendSwitch('ignore-connections-limit', freeHost);
// A server chosen later has the limit until the next start: 3 item windows leave connections for requests.
const itemLimit = () => new URL(server).hostname === freeHost ? 20 : 3;
function connectionSender(event) {
  if (!connection || event.sender !== connection.webContents || event.senderFrame !== connection.webContents.mainFrame || event.senderFrame.url !== connectionURL)
    throw new Error('This action is only available from the connection window.');
}
function rememberWindow() {
  if (!workspace || workspace.isDestroyed()) return;
  preferences.bounds = workspace.getNormalBounds();
  preferences.maximized = workspace.isMaximized();
  try { persist(); } catch (error) { console.error('Pencils did not save the desktop window:', error.message); }
}
// The app's zoom: the workspace's, or an item window's when that has focus. New windows start at the last.
function zoomWindow(win, action) {
  if (!win || win.isDestroyed() || !(win === workspace || items.has(win)) || !['in', 'out', 'reset'].includes(action)) return;
  const contents = win.webContents;
  preferences.zoomFactor = stepZoom(contents.getZoomFactor(), action);
  contents.setZoomFactor(preferences.zoomFactor);
  try { persist(); } catch (error) { dialog.showErrorBox('Zoom is not saved', error.message); }
}
function showConnection(message = '', auto = false) {
  if (connection && !connection.isDestroyed()) return bringForward(connection);
  problem = message; automatic = auto;
  connection = new BrowserWindow({ width: 510, height: 370, minWidth: 390, minHeight: 320, title: 'Connect to Pencils', icon, show: false, autoHideMenuBar: true,
    parent: workspace || undefined, backgroundColor: background(), webPreferences: { ...secure, preload: path.join(here, 'preload.cjs') } });
  connection.setMenu(null);
  connection.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  connection.webContents.on('will-navigate', event => event.preventDefault());
  connection.once('ready-to-show', () => { if (!auto) bringForward(connection); });
  connection.on('closed', () => { connection = null; });
  void connection.loadURL(connectionURL);
}
function allowPopup(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = (event, url) => {
    if (url !== 'about:blank' && !(externalURL(url)?.startsWith('https:') || navigationAllowed(url, server))) event.preventDefault();
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', event => event.preventDefault());
}
const appWindow = () => ({ minWidth: 640, minHeight: 480, title: 'Pencils', icon, autoHideMenuBar: true, backgroundColor: background(),
  webPreferences: { ...secure, zoomFactor: normalizeZoom(preferences.zoomFactor), preload: path.join(here, 'workspace-preload.cjs') } });
// The workspace and each item's own window share these guards.
function guardWorkspace(win) {
  const contents = win.webContents;
  // Keep app zoom separate from sign-in popups and reapply the preference after navigation.
  contents.setZoomMode('isolated');
  contents.on('did-finish-load', () => contents.setZoomFactor(normalizeZoom(preferences.zoomFactor)));
  const guard = (event, url) => {
    if (!navigationAllowed(url, server)) { event.preventDefault(); openExternal(url); }
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event, url) => { if (!navigationAllowed(url, server)) event.preventDefault(); });
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.setWindowOpenHandler(({ url, frameName }) => {
    // Miro's existing sign-in flow opens a blank window then navigates it after requesting OAuth.
    // It stays sandboxed and unprivileged; ordinary external links use the default browser.
    if (url === 'about:blank' && frameName === 'pencils-miro' && BrowserWindow.getAllWindows().length - items.size < 4)
      return { action: 'allow', overrideBrowserWindowOptions: { width: 720, height: 780, autoHideMenuBar: true, webPreferences: secure } };
    // A card, document or board in a window of its own; it lasts until the workspace closes.
    if (itemWindowAllowed(url, server))
      return items.size < itemLimit() ? { action: 'allow', outlivesOpener: true, overrideBrowserWindowOptions: { ...appWindow(), width: 1000, height: 760 } } : { action: 'deny' };
    if (navigationAllowed(url, server)) void contents.loadURL(url).catch(() => {});
    else openExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (child, { url }) => {
    if (!itemWindowAllowed(url, server)) { child.setMenu(null); allowPopup(child.webContents); return; }
    items.add(child);
    child.on('closed', () => items.delete(child));
    guardWorkspace(child);
  });
  contents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Continue to edit', 'Leave'], defaultId: 0, cancelId: 0, title: 'Unsaved changes', message: 'This page has changes that are not saved. Leave it?' });
    if (choice === 1) event.preventDefault();
  });
}
function createWorkspace() {
  const bounds = preferences.bounds && typeof preferences.bounds === 'object' ? preferences.bounds : {};
  const area = Number.isFinite(bounds.x) && Number.isFinite(bounds.y) ? screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y }).workArea : screen.getPrimaryDisplay().workArea;
  workspace = new BrowserWindow({ ...restoreBounds(bounds, area), ...appWindow(), show: false });
  if (preferences.maximized) workspace.maximize();
  const win = workspace, contents = win.webContents;
  guardWorkspace(win);
  contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3 && !connecting) showConnection('Pencils cannot reach the server. Make sure that it runs. Then connect again.');
  });
  contents.on('render-process-gone', () => showConnection('The workspace stopped. Connect again to open it.'));
  win.on('close', rememberWindow);
  win.on('closed', () => {
    if (workspace === win) workspace = null;
    for (const item of items) item.close();
  });
  return win;
}
async function connect(value) {
  if (connecting) return { ok: false, error: 'A connection is already in progress.' };
  connecting = true;
  const previous = server;
  let created = false;
  try {
    const chosen = normalizeServerURL(value);
    const response = await net.fetch(`${chosen}/api/health`, { signal: AbortSignal.timeout(10000), redirect: 'error', credentials: 'omit' });
    const health = response.ok && await response.json();
    if (!health?.ok || typeof health.version !== 'string') throw new Error('This address did not respond as a Pencils server.');
    server = chosen;
    if (!workspace) { createWorkspace(); created = true; }
    await workspace.loadURL(`${chosen}/`);
    // Another server's items close once the workspace has moved to this one.
    if (chosen !== previous) for (const item of items) item.close();
    preferences.server = chosen;
    persist();
    bringForward(workspace);
    // Let the local renderer receive the result before closing its window.
    setTimeout(() => connection?.close(), 50);
    return { ok: true };
  } catch (error) {
    server = previous;
    if (created && workspace) { workspace.destroy(); workspace = null; }
    bringForward(connection);
    return { ok: false, error: /server|address|bookmark/i.test(error.message) ? error.message : 'Pencils did not connect. Check the server address and make sure that Pencils runs. Then try again.' };
  } finally { connecting = false; }
}
function menus() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Connect to server…', click: () => showConnection() },
      { label: 'Open in browser', click: () => openExternal(workspace?.webContents.getURL() || savedServer()) },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [
      { role: 'reload' }, { type: 'separator' },
      { id: 'app-zoom-in', label: 'Zoom In', accelerator: 'CommandOrControl+Plus', registerAccelerator: false, click: (_item, win) => zoomWindow(items.has(win) ? win : workspace, 'in') },
      { id: 'app-zoom-out', label: 'Zoom Out', accelerator: 'CommandOrControl+-', registerAccelerator: false, click: (_item, win) => zoomWindow(items.has(win) ? win : workspace, 'out') },
      { id: 'app-zoom-reset', label: 'Actual Size (100%)', accelerator: 'CommandOrControl+0', registerAccelerator: false, click: (_item, win) => zoomWindow(items.has(win) ? win : workspace, 'reset') },
      { type: 'separator' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' },
    ] },
    { label: 'Help', submenu: [{ label: 'About Pencils', click: () => dialog.showMessageBox({ type: 'info', title: 'Pencils', message: `Pencils Desktop ${app.getVersion()}`, detail: `Connected to ${server || savedServer()}.\nYour workspace and data live on your Pencils server.` }) }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => bringForward(connection || workspace));
  app.on('activate', () => { if (workspace || connection) bringForward(connection || workspace); else showConnection('', true); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(() => {
    // Remote pages have no desktop bridge and can request only user-initiated clipboard access
    // or fullscreen. Camera, microphone, geolocation, arbitrary devices and notifications stay off.
    const permitted = (contents, permission, details = {}) => contents && navigationAllowed(details.requestingUrl || contents.getURL(), server) &&
      (permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(permitted(contents, permission, details)));
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => permitted(contents, permission, details));
    session.defaultSession.on('will-download', (_event, item) => item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())) }));
    ipcMain.handle('pencils:connection-state', event => { connectionSender(event); return { server: savedServer(), automatic, error: problem, connected: !!workspace, version: app.getVersion() }; });
    ipcMain.handle('pencils:connect', (event, value) => { connectionSender(event); return connect(value); });
    ipcMain.handle('pencils:cancel-connection', event => { connectionSender(event); connection.close(); });
    ipcMain.on('pencils:zoom', (event, action) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (event.senderFrame === event.sender.mainFrame && navigationAllowed(event.senderFrame.url, server)) zoomWindow(win, action);
    });
    menus(); showConnection('', true);
  }).catch(error => { dialog.showErrorBox('Pencils did not start', error.message); app.quit(); });
}
