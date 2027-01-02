// The document for the frame: the body of public/index.html, one style element and one classic script.
import APP from "../dist/page/app.txt";
import APPEARANCE from "../dist/page/appearance.txt";
import STYLES from "../dist/page/styles.txt";
import BODY from "../dist/page/body.txt";
import { frameHost } from "./frame-host.js";

// The HTML parser must not see a tag inside a script. The escape is valid in strings and in regular expressions.
const inert = (script) => script.replace(/<(?=!--|\/?script)/gi, "\\x3c");

// off: names of the replacements to leave out ("storage", "route"), to see what the page does without them.
// The frame of the page. With allow-scripts alone, Chromium sends no submit event, confirm() answers false,
// and there is no new window and no download. The frame stays closed: allow-same-origin is not here.
export const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-downloads";

// In a tab Obsidian has the navigation, so the bars of Pencils go. The rest of the page keeps its place.
const TAB_STYLE = `
html[data-tab] :is(.topbar, .sidebar, .sidebar-overlay, .hero, .stats-strip) { display: none !important; }
html[data-tab] { color: var(--ink); background: var(--paper); --tabbar-clearance: max(0px, var(--inset-bottom, 0px)); }
html[data-tab] :is(.count, .kanban-column) { background: var(--surface-soft); }
html[data-tab] * { scrollbar-color: var(--scrollbar) transparent; }
:where(html[data-tab] *) { scrollbar-width: thin; } /* weak, so a part that hides its scrollbar in the app hides it here too */
html[data-tab] .task-id { color: var(--muted); }
html[data-tab] .main.project-main { box-sizing: border-box; padding-top: var(--inset-top, 0px); }
html[data-tab] .canvas { --board-paper: var(--paper); --board-line: var(--line); background-color: var(--paper); }
html[data-tab] .task-editor-page { box-sizing: border-box; padding: var(--inset-top, 0px) 0 max(0px, var(--inset-bottom, 0px)); }
html[data-tab] .task-editor-page > form { --inset-top: 0px; --inset-bottom: 0px; } /* the page has this space */
html[data-tab] .task-row:hover { background: var(--selected); }
/* The space at the left was for the menu button of Pencils, which a tab does not have. */
@media (max-width: 600px) { html[data-tab] .main.project-main > #view-toolbar { margin-inline-start: 8px; } }
/* The menu of the header has the actions of a board. The row stays for two versions that a person must compare. Its place stays, because
   a panel opens beside the button that has its action. */
html[data-tab] .main[data-layout-view="board"] > #view-toolbar:not(:has([data-feature="recovery"])) { position: absolute; top: var(--inset-top, 0px); inset-inline-end: 8px; height: 0; min-height: 0; margin: 0; padding: 0; border: 0; overflow: hidden; visibility: hidden; }
html[data-tab] .toast:not(.error) { border: 1px solid var(--line); background: var(--surface-soft); color: var(--ink); }
/* A button in Obsidian's header shows the search and the filters. A filter that is on keeps them there. */
html[data-tab]:not([data-tools]) .main:is([data-layout-view="list"], [data-layout-view="tree"], [data-layout-view="table"], [data-layout-view="kanban"]) > #view-toolbar:not(:has(.filter-active, .filter-count, #search:not(:placeholder-shown))) { display: none; }
html[data-phone]:not([data-tools]) .main:is([data-layout-view="calendar"], [data-layout-view="capacity"]) .toolbar:not(:has(.filter-active, .filter-count, #search:not(:placeholder-shown))) > .toolbar-left,
html[data-phone]:not([data-tools]) .main[data-layout-view="timeline"] > #view-toolbar:not(:has(.filter-active, .filter-count, #search:not(:placeholder-shown))) { display: none; }
/* On a phone and an iPad the toolbar of Obsidian has the tools of a text (text-bar.js), so the row of Pencils goes and the text gets its place.
   Expand stays at the top right of the description, and the field for the address of a link opens from the bottom of the text. */
html[data-host-bar] :is(#task-form[data-editor-mode="rich"] .task-description, .task-note-card[data-editor-mode="rich"], #board-comment-form[data-editor-mode="rich"]) > .task-rich-tools { height: 0; min-height: 0; margin-block: 0; padding: 0; border: 0; }
html[data-host-bar] :is(#task-form[data-editor-mode="rich"] .task-description, .task-note-card[data-editor-mode="rich"], #board-comment-form[data-editor-mode="rich"]) > .task-rich-tools > .rich-toolbar-shell { display: none; }
html[data-host-bar] #task-form[data-editor-mode="rich"] .task-description > .task-rich-tools:has(> .rich-link-field.hidden) { position: static; }
html[data-host-bar] #task-form[data-editor-mode="rich"] .task-description [data-description-expand] { top: calc(26px - var(--control-height) / 2); right: -8px; }
html[data-host-bar] #task-form[data-editor-mode="rich"] .task-description > .task-rich-tools:has(> .rich-link-field:not(.hidden)) > [data-description-expand] { display: none; }
html[data-host-bar] #task-form[data-editor-mode="rich"] .task-description > .inline-rich { border-radius: var(--field-radius); }
/* Settings and the card editor: Obsidian has the look, the keys, the bookmarks, the files and their versions. Nothing here makes cards by itself or writes a log. */
html[data-tab] :is(.setting-row:has([data-feature="project-history"]), .task-dialog :is([data-feature="task-history"], [data-bookmark])),
html[data-tab] :is([data-settings-section="personal"], [data-settings-section="bars"], [data-settings-section="hotkeys"], [data-settings-section="account"], [data-settings-section="automation"], [data-settings-section="sources"], [data-settings-section="audit"], [data-settings-section="backups"], [data-settings-section="diagnostics"]) { display: none !important; }
/* A page that shows only the list of the settings has the word in Obsidian's header. */
@media (max-width: 780px) { html[data-tab] .settings-navigation h1 { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); } }
/* The panel "Card details": the note has the title, the text, the person, the status, the priority and the tags. */
html[data-tab="card"] { --paper: var(--side) !important; --surface: var(--side) !important; }
html[data-tab="card"] :is(.task-identity, .task-title-row, .task-description, .task-fields, .task-tags, .task-secondary-actions, .task-editor-head [data-action="dialog-close"]) { display: none !important; }
html[data-tab="card"] .task-sections { flex: 1 1 0 !important; max-height: none !important; } /* the text leaves its height to them */
/* A new project has only its form in the tab. */
html[data-tab="new"] #app { visibility: hidden; }
/* On a phone the form is the page, between Obsidian's header, which has its name, and Obsidian's bar. */
@media (max-width: 600px) {
  html[data-tab="new"] .project-create-dialog { box-sizing: border-box; width: 100%; max-width: none; height: 100dvh; max-height: none; margin: 0; padding: var(--inset-top, 0px) 0 max(0px, var(--inset-bottom, 0px)); border: 0; border-radius: 0; }
  html[data-tab="new"] .project-create-dialog .dialog-head { display: none; }
}
/* A change that is not saved: the page has the warning in its top bar, and a tab has it as a line above the view. */
html[data-tab] #save-state { display: contents; }
html[data-tab] .app-save-warning:not([hidden]) { margin: 0 8px 4px; }
html[data-tab] .app-save-warning-toggle { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--control-height); padding: 0 8px; border: 0; border-radius: var(--control-radius); background: var(--surface-soft); color: var(--danger, #b34438); font-size: var(--type-body); text-align: start; }
html[data-tab] .app-save-warning-toggle > .icon { flex: none; width: var(--control-icon-size); height: var(--control-icon-size); }
/* The List runs under Obsidian's header, because the header goes when the List scrolls. A notice is above the List, so then it does not. */
html[data-tab]:not([data-tools]) .main.project-main[data-layout-view="list"]:not(:has(> .page-notices > :not(#save-state), > .page-notices .app-save-warning:not([hidden]))) { padding-top: 0; }
html[data-tab]:not([data-tools]) .main.project-main[data-layout-view="list"]:not(:has(> .page-notices > :not(#save-state), > .page-notices .app-save-warning:not([hidden]))) > #view-content { padding-top: var(--inset-top, 0px); }
`;

// The limits of the Pencils server, for a page that is one text: it makes no request at all. A request to the address of
// Obsidian is refused there, and Obsidian shows an error window when the tab closes before the answer.
const policy = (nonce) => `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-src https: http:; base-uri 'none'; form-action 'none'`;

export function pageDocument({ hash = "", off = [], phone = false, tab = null } = {}) {
  const nonce = crypto.randomUUID();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy(nonce)}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script nonce="${nonce}">${inert(`(${frameHost})(${JSON.stringify({ hash, off, phone, tab })});`)}</script>
<script nonce="${nonce}">${inert(APPEARANCE)}</script>
<style>${STYLES}${tab ? TAB_STYLE : ""}</style></head><body>${BODY}
<script nonce="${nonce}">${inert(APP)}</script></body></html>`;
}
