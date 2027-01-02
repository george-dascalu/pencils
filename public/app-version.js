// @ts-check
export const APP_VERSION = '0.25.32';

/** @param {(version: string) => void} onVersion */
export function watchAppVersion(onVersion) {
  let checking = false;
  async function check() {
    if (checking) return;
    checking = true;
    try {
      const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) return;
      const { version } = await response.json();
      if (typeof version === 'string' && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) onVersion(version);
    } catch { /* A connectivity failure is shown by the workspace's save state. */ }
    finally { checking = false; }
  }
  check();
  const timer = setInterval(check, 60000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  window.addEventListener('focus', check);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('online', check); window.removeEventListener('focus', check); };
}

/**
 * Whether an open tab may reload itself for the server's version: hidden, nothing unsent, and not
 * already tried for this version (a stale cache would loop).
 * @param {{ loaded: string, server: string | undefined, hidden: boolean, unsent: boolean, reloaded: string | null }} tab
 */
export function shouldReload({ loaded, server, hidden, unsent, reloaded }) {
  return !!server && server !== loaded && hidden && !unsent && reloaded !== server;
}

/**
 * Text a person typed that nothing has sent: a field that differs from how it was drawn, or a comment.
 * @param {(field: HTMLInputElement) => unknown} [saved] whether the page saved the text of this field
 */
export function hasTypedText(saved = () => false) {
  // Not a field that code fills: a hidden one (a document mirrors its text there, and the save queue
  // has that text), one that only shows a value (a link to copy), or a table's formula bar, which
  // shows the selected cell until it is in use. A form that saves by itself makes its saved text the
  // default again (settingsSettled in project-settings.js).
  const fields = 'textarea:not([hidden], [readonly]), input:not([hidden], [readonly], [type=checkbox], [type=radio], [type=search], [type=hidden], [type=range], [type=color], [type=file], [type=button], [type=submit], .sheet-formula:not(:focus))';
  return [...document.querySelectorAll(fields)].some((el) => {
    const field = /** @type {HTMLInputElement} */ (el);
    return field.value.trim() !== '' && field.value !== field.defaultValue && !saved(field);
  }) || [...document.querySelectorAll('.comment-input')].some((el) => el.textContent?.trim());
}

let dismissed = '';
/**
 * Reload for a new release when that loses nothing; otherwise say so in one line.
 * @param {string} server the version the server just reported
 * @param {() => boolean} unsent
 * @param {string} close the close button's icon
 * @param {(button: Element) => boolean | Promise<boolean>} ask whether the Reload button may reload now
 */
export function applyUpdate(server, unsent, close, ask = () => true) {
  const key = 'pencils:reloaded-for';
  if (shouldReload({ loaded: APP_VERSION, server, hidden: document.hidden, unsent: server !== APP_VERSION && unsent(), reloaded: sessionStorage.getItem(key) })) {
    sessionStorage.setItem(key, server);
    location.reload();
    return;
  }
  const shown = document.querySelector('#app-update');
  if (server === APP_VERSION) return void shown?.remove();
  if (shown || dismissed === server) return;
  const line = document.createElement('div');
  line.id = 'app-update';
  line.className = 'toast';
  line.innerHTML = `<span class="toast-text">A new version of Pencils is ready.</span><button type="button" class="button small">Reload</button><button type="button" class="toast-close" data-toast-close aria-label="Dismiss notification">${close}</button>`;
  line.querySelector('.button')?.addEventListener('click', async (event) => { if (await ask(/** @type {Element} */ (event.currentTarget))) location.reload(); });
  line.querySelector('.toast-close')?.addEventListener('click', () => { dismissed = server; line.remove(); });
  document.querySelector('#toasts')?.prepend(line);
}
