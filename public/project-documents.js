import { documentPaneChoices } from "./document-pane-picker.js";
import { typeIcon } from "./task-types.js";
import { DOCUMENT_CHARACTERS, documentStatsCache } from './document-performance.js';
import { releaseCodeHighlights } from './document-code.js';
import { createDocumentSheet, sheetFormatting, sheetContent } from "./document-sheet.js";
import { documentEmbedPicker } from "./document-embed-picker.js";
import { historyPages } from "./history-pages.js";
import { syncTopbarTitle } from "./topbar-title.js";
import { tableEdit } from "./document-sheet-model.js";
import { panelCategories } from "./document-insert.js";
import { markdownDocumentEditor } from "./document-editor.js";
import { documentReadingSearch } from "./document-reading-search.js";
import { documentMarkdown } from "./document-markdown.js";
import { documentHeadings, documentOutline, documentReference, documentSection, resolveDocument, resolveCard, linkPath, obsidianDocumentURI } from "./document-model.js";
import { isDone, statusLabel, canTransition, initialStatus, transitionError } from "./workflow-model.js";
import { priorityLabel } from "./task-priority.js";
import { parseTaskQuery, runTaskQuery } from "./document-task-query.js";
import { plainMentions, linkMentions, unlinkedMentions } from "./document-mentions.js";
import { expandTemplate, templatePrompts, templateDocuments, inTemplatesFolder, formatDate } from "./document-templates.js";
import { documentProperties, checkTags, matchesDocument, frontmatterTags } from "./document-properties.js";
import { makeAnchor, documentThreads, threadRoots, validComment } from "./document-comments.js";
import { boardComments } from "./board-comments.js";
import { sketchPad } from "./sketch-pad.js";
import { taskColorAttributes } from "./task-colors.js";
import { anchoredPanel } from "./anchored-panel.js";
import { canOpenWindows, openItemWindow } from "./item-window.js";
import { folderTree } from "./folder-tree.js";
import { richToolbar } from "./canvas-rich-text.js";
import { installToolbarScroll, floatMenuPanel } from "./rich-toolbar-scroll.js";
import { randomUUID } from "./uuid.js";
import { allowsTextAutofocus, focusOnOpen } from "./open-focus.js";
import { offlineCopy } from "./offline-copy.js";
import { contextualPopoverSelector } from './toolbar-scroll.js';
import { TABLE_TEMPLATE_MARKER, tableLayoutTemplates } from './document-table-format.js';
import { makeDocumentTable } from './document-table-model.js';
import { serializeDocumentTable } from './document-table-format.js';
import { mountLayoutTray, removeLayoutTray, tabBar } from "./layout-tray.js";

export function projectDocuments(ctx) {
  const { state, api, sync, storage, esc, icon, renderView, toast } = ctx;
  let editor = null, form = null, current = null, project = null, renderer = null, paneEditor = null, paneRenderer = null, seen = null;
  let readingSearch = null, formatScroll = null, paneFormatScroll = null;
  let focusProject = null; // Temporary writing mode; never saved to the document or project.
  let mode = storage.get("document-mode", "live");
  let documentWidth = storage.get("document-width", "page") === "full" ? "full" : "page";
  if (!["live", "source", "reading"].includes(mode)) mode = "live";
  const all = () => state.documents || [];
  const loadEmbedTable = async record => record.table || (await api(endpoint(project, record.id))).table;
  function rendererFor(id) {
    const pid = project;
    return documentMarkdown({ documents: () => state.project?.id === pid ? all() : [], project: () => pid,
      current: () => all().find(d => d.id === id), loadTable: record => record.table || api(endpoint(pid, record.id)).then(d => d.table),
      esc, icon, cards: () => state.tasks || [], cardHTML });
  }
  function embedPanel(button, target = editor) {
    documentEmbedPicker({ button, panels, documents: all, currentId: current.id, esc, loadTable: loadEmbedTable,
      insert: value => target?.insert(value, { block: true, focus: allowsTextAutofocus() }) });
  }
  async function saveTableLayout(title, body) {
    if (!title) throw Error('Give this layout a name.');
    const pid = project;
    if (tableLayoutTemplates(all(), folders()).some(doc => doc.title.toLowerCase() === title.toLowerCase())) throw Error('A table layout already has that name. Choose another name.');
    let folder = folders().find(f => f.title === 'Tables' && inTemplatesFolder(f.parent, folders()));
    if (!folder) {
      const updated = await explorer.updateFolders(list => {
        let templates = list.find(f => !f.parent && f.title.toLowerCase() === 'templates');
        if (!templates) { templates = { id: `folder-${randomUUID()}`, title: 'Templates', parent: null }; list.push(templates); }
        folder = list.find(f => f.parent === templates.id && f.title === 'Tables');
        if (!folder) { folder = { id: `folder-${randomUUID()}`, title: 'Tables', parent: templates.id }; list.push(folder); }
        return list;
      });
      if (!updated || state.project?.id !== pid) throw Error('Open this project again before you save its table layout.');
    }
    const record = await api(endpoint(pid), { method: 'POST', body: { title, body: `${TABLE_TEMPLATE_MARKER}\n\n${body}`, folder: folder.id } });
    if (state.project?.id === pid) { state.documents = [...all(), record]; updateExplorer(); }
  }
  function insertTablePanel(button, target = editor) {
    const layouts = tableLayoutTemplates(all(), folders()).sort((a,b) => a.title.localeCompare(b.title));
    const box = showPanel(button, 'Insert table', `<form class="document-table-template-form"><label>Table layout<select name="layout"><option value="">Blank table</option>${layouts.map(doc => `<option value="${esc(doc.id)}">${esc(doc.title)}</option>`).join('')}</select></label><div class="document-table-dimensions"><label>Rows<input name="rows" type="number" min="2" max="100" value="2" required></label><label>Columns<input name="columns" type="number" min="1" max="100" value="2" required></label></div><button class="button primary">Insert table</button></form>`,320);
    if (!box) return;
    const fields = box.querySelector('form').elements;
    fields.layout.addEventListener('change', () => { box.querySelector('.document-table-dimensions').hidden = !!fields.layout.value; });
    box.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const chosen = layouts.find(doc => doc.id === fields.layout.value);
      const body = chosen ? chosen.body.trimStart().slice(TABLE_TEMPLATE_MARKER.length).trim() : serializeDocumentTable(makeDocumentTable(Array.from({length:Number(fields.rows.value)},()=>Array(Number(fields.columns.value)).fill(''))));
      closePanel(); target?.insert(body, { block: true, focus: allowsTextAutofocus() });
    });
  }

  // showPanel returns the panel, or nothing when its opener, pressed again, closed it.
  const panels = anchoredPanel(ctx), showPanel = panels.show, closePanel = panels.close;
  const explorer = folderTree({ ...ctx, kind: "document", label: "Documents", placeholder: "Find a document or #tag…", glyph: d => d.document_type === "table" ? "table" : "file", panels,
    items: all, selected: () => state.selectedDocument, matches: matchesDocument, itemMenu: (button, id) => rowMenu(button, id),
    beforeMove: item => item.what === "item" ? flushDocument(item.id) : undefined,
    onMove: ({ item }) => {
      if (item) {
        state.documents = all().map(d => d.id === item.id ? item : d);
        if (current?.id === item.id) { current = item; explorer.active = item.folder; }
      }
      syncChanged();
    } });
  const folders = explorer.folders, updateExplorer = explorer.update;
  const endpoint = (pid, id = "") => `/projects/${pid}/documents${id ? `/${id}` : ""}`;
  const selected = () => all().find(d => d.id === state.selectedDocument);
  const listKey = () => `document:${state.project.id}`;
  const MODES = [["live", "Live preview", "pencil"], ["source", "Source", "code"], ["reading", "Reading", "preview"]];
  const viewsGroup = () => `<section class="document-tool-group" aria-label="Document view">${MODES.map(([key, title, glyph]) => `<button type="button" class="document-panel-item" data-document-mode="${key}" aria-pressed="${mode === key}">${icon(glyph)}${title}${mode === key ? icon("check") : ""}</button>`).join("")}</section>`;
  // Open documents show as tabs, and a second pane can show another document beside or below
  // (iPad and desktop). Both are remembered per project in this browser; phones keep one document.
  const narrow = () => matchMedia("(max-width: 600px), (max-height: 500px)").matches;
  const tabsKey = () => `document-tabs:${state.project.id}`, splitKey = () => `document-split:${state.project.id}`;
  const openTabs = () => { const saved = storage.get(tabsKey(), []); return Array.isArray(saved) ? saved.filter(id => all().some(d => d.id === id)) : []; };
  const splitState = () => {
    const saved = storage.get(splitKey(), null);
    return saved?.id !== state.selectedDocument && all().some(d => d.id === saved?.id)
      ? { id: saved.id, mode: MODES.some(([key]) => key === saved.mode) ? saved.mode : "live", direction: saved.direction === "rows" ? "rows" : "columns", size: Number.isFinite(saved.size) ? Math.max(25, Math.min(75, saved.size)) : 50 } : null;
  };
  const setSplit = (split) => storage.set(splitKey(), split);
  const download = (record) => {
    const url = URL.createObjectURL(new Blob([record.body || ""], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${record.title.replace(/[\\/:*?"<>|]/g, "-") || "Document"}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  function syncChanged() {
    if (!form?.isConnected || state.project?.id !== project) return;
    const entry = sync.entries.get(endpoint(project, current.id));
    const problem = entry?.error || entry?.conflict || sync.storageError;
    form.querySelector("[data-document-save-problem]").hidden = !problem;
    form.querySelector("[data-document-save]").textContent =
      sync.storageError ? "Browser draft storage is not available. Keep this page open and export your draft from Recovery & backups."
      : entry?.conflict ? "This document changed elsewhere. Review your unsaved edits."
      : entry?.error ? "Changes kept in this browser. Open Recovery & backups to review the save." : "";
    form.querySelector("[data-document-recovery]").hidden = !problem;
    const secondary=document.querySelector('.document-pane'),paneProblem=secondary?.querySelector('[data-pane-save-problem]'),paneEntry=splitState()&&sync.entries.get(endpoint(project,splitState().id));
    if(paneProblem){const problem=paneEntry?.error||paneEntry?.conflict||sync.storageError;paneProblem.hidden=!problem;paneProblem.querySelector('span').textContent=sync.storageError?'Browser draft storage is not available. Keep this page open.':paneEntry?.conflict?'This document changed elsewhere. Review its unsaved edits.':paneEntry?.error?'Changes kept in this browser. Review the unsaved edits.':'';}
    renderTaskQueries(form); renderer?.hydrate(form);
    if(secondary){renderTaskQueries(secondary);paneRenderer?.hydrate(secondary);}
    refreshComments();
    updateExplorer();
  }
  async function flushDocument(id = current?.id) {
    if (id === current?.id) editor?.flush();
    if (id === splitState()?.id) paneEditor?.flush();
    const url = endpoint(state.project.id, id);
    const entry = sync.entries.get(url);
    if (entry) await sync.run(entry);
    if (sync.entries.has(url)) throw Error("This document is not saved yet. Save it before you continue.");
  }
  async function moveDocument(id, folder) {
    const pid = state.project.id;
    await flushDocument(id);
    const url = endpoint(pid, id), latest = await api(url);
    const record = await api(url, { method: "PATCH", body: { revision: latest.revision, folder: folder || null } });
    if (state.project?.id !== pid) return;
    state.documents = all().map(d => d.id === id ? record : d);
    if (current?.id === id) { current = record; explorer.active = record.folder; }
    explorer.expand(folder);
    updateExplorer(); syncChanged();
    toast("Document moved.");
  }
  // Renames a document other than the open one (whose title field saves its own name). shown: the name
  // that the field opened with. Where another window renamed it meanwhile, the save queue asks.
  async function renameDocument(id, title, shown) {
    const pid = state.project.id, base = all().find(d => d.id === id);
    if (!base) return;
    state.documents = all().map(d => d.id === id ? { ...d, title } : d);
    const saving = sync.enqueue(endpoint(pid, id), base, { title }, { shown: { title: shown } });
    updateExplorer(); updateTabs(true);
    await saving;
    if (state.project?.id === pid) { updateExplorer(); updateTabs(true); }
  }
  // A document's ⋯ menu in the list (owner request T84), for any document, open or not.
  function rowMenu(button, id) {
    if (!all().some(d => d.id === id)) return;
    const item = (action, glyph, label, extra = "") => `<button type="button" class="document-panel-item ${extra}" data-document-row-action="${action}" data-document-id="${esc(id)}">${icon(glyph)}${label}</button>`;
    showPanel(button, "Document actions", `<section class="document-tool-group">${canOpenWindows() ? item("new-window", "new-window", "Open in new window") : ""}${item("rename", "pencil", "Rename")}${item("move", "folder", "Move to folder")}</section><section class="document-tool-group">${item("delete", "trash", "Delete", "danger")}</section>`, 240, { menu: true });
  }
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-document-row-action]");
    const doc = button && all().find(d => d.id === button.dataset.documentId);
    if (!doc) return;
    const action = button.dataset.documentRowAction;
    if (action === "new-window") { closePanel(); openItemWindow("document", state.project.id, doc.id); }
    else if (action === "rename") renamePanel(button, doc);
    else if (action === "move") movePanel(button, doc);
    else showPanel(button, "Delete document", `<p>Move this document to Trash? It stays there for 30 days.</p><button type="button" class="button danger" data-document-action="delete" data-document-id="${esc(doc.id)}">Move to Trash</button>`);
  });
  function movePanel(button, doc = selected()) {
    const box = showPanel(button, "Move document", `<form><label class="field">Folder<select name="folder">${explorer.options(doc?.folder)}</select></label><div class="document-panel-actions"><button class="button primary">Move</button></div></form>`);
    if (!box) return;
    box.querySelector("form").addEventListener("submit", async event => {
      event.preventDefault();
      const submit = event.submitter; submit.disabled = true;
      try { await moveDocument(doc.id, event.target.elements.folder.value); closePanel(true); }
      catch (error) { toast(error.message, true); submit.disabled = false; }
    });
  }
  // Names a document; new documents open with this panel, and naming one puts the caret in its text.
  function renamePanel(button, doc = current, created = false) {
    // The saved record: the editor's own copy can hold a name that another window has replaced.
    doc = all().find(d => d.id === doc.id) || doc;
    const box = showPanel(button, "Rename document", `<form><label class="field">Document name<input name="title" required maxlength="300" value="${esc(doc.title)}" autocomplete="off"></label><div class="document-panel-actions"><button type="submit" class="button primary">Rename</button></div></form>`);
    if (!box) return;
    const field = box.querySelector("input");
    if (focusOnOpen(field, box.querySelector("button"))) field.select();
    box.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = field.value.trim() || "Untitled document";
      // A new document that keeps its name still gets the caret in its text.
      if (title === doc.title && !created) return closePanel(true);
      if (doc.id !== current?.id) {
        try { await renameDocument(doc.id, title, doc.title); closePanel(true); } catch (error) { toast(error.message, true); }
        return;
      }
      form.elements.title.value = title;
      form.elements.title.dispatchEvent(new CustomEvent("input", { bubbles: true, detail: { shown: doc.title } }));
      closePanel(!(created && editor?.jump));
      if (created) editor?.jump?.(Infinity);
    });
  }
  // New → From template: pick a document from a "Templates" folder, answer its {{prompt:…}}
  // questions, and open the new document with the caret at {{cursor}}.
  function templatePanel(button) {
    const templates = templateDocuments(all().filter(doc => doc.document_type !== "table" && !doc.body?.trimStart().startsWith(TABLE_TEMPLATE_MARKER)), folders()).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }));
    const box = showPanel(button, "New from template", templates.length
      ? `<div class="document-template-list">${templates.map(t => `<button type="button" class="document-panel-item" data-template="${esc(t.id)}">${icon("file")}<span>${esc(t.title)}</span></button>`).join("")}</div>`
      : `<p class="field-hint">Put documents in a folder named Templates to start new documents from them. Templates can use {{title}}, {{date}}, {{time}}, {{project}}, {{cursor}} and {{prompt:Question}}.</p>`);
    if (!box) return;
    box.addEventListener("click", event => {
      const template = templates.find(t => t.id === event.target.closest("[data-template]")?.dataset.template);
      if (template) templateForm(button, template);
    });
  }
  function templateForm(button, template) {
    const prompts = templatePrompts(template.body || "");
    const box = showPanel(button, template.title, `<form><label class="field">Document name<input name="title" required maxlength="300" value="${esc(template.title)}" autocomplete="off"></label>${prompts.map((label, i) => `<label class="field">${esc(label)}<input name="prompt-${i}" maxlength="500" autocomplete="off"></label>`).join("")}<p class="form-error" role="alert" hidden></p><div class="document-panel-actions"><button type="submit" class="button primary">Create document</button></div></form>`);
    if (!box) return;
    const field = box.querySelector("input");
    if (focusOnOpen(field, box.querySelector("button"))) field.select();
    box.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const title = data.get("title").trim() || template.title;
      const answers = Object.fromEntries(prompts.map((label, i) => [label, data.get(`prompt-${i}`)]));
      const { body, cursor } = expandTemplate(template.body || "", { title, project: state.project.title, answers });
      const submit = event.target.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        const record = await create(title, body, { folder: inTemplatesFolder(explorer.active, folders()) ? null : explorer.active, caret: cursor });
        closePanel();
        if (record && state.view !== "documents") openDocument(record.id);
      } catch (error) {
        const problem = box.querySelector(".form-error");
        problem.textContent = error.message; problem.hidden = false;
        submit.disabled = false;
      }
    });
  }
  // Today: this day's note (YYYY-MM-DD) in the Daily folder, made from a "Daily" template when there is one.
  const DAILY = "# {{date:dddd D MMMM YYYY}}\n\n## Cards due\n\n```tasks\nnot done\nassignee is me\ndue before tomorrow\nsort by due\n```\n\n## Notes\n\n{{cursor}}\n";
  async function today() {
    const date = formatDate(new Date(), "YYYY-MM-DD");
    let daily = folders().find(f => !f.parent && f.title.trim().toLowerCase() === "daily");
    if (!daily) {
      const isDaily = f => !f.parent && f.title.trim().toLowerCase() === "daily";
      daily = { id: `folder-${randomUUID()}`, title: "Daily", parent: null };
      if (!(await explorer.updateFolders(list => list.some(isDaily) ? list : [...list, daily]))) return;
      daily = folders().find(isDaily);
    }
    const existing = all().find(d => d.folder === daily.id && d.title === date);
    if (existing) return openDocument(existing.id);
    const template = templateDocuments(all().filter(doc => doc.document_type !== "table"), folders()).find(t => t.title.trim().toLowerCase() === "daily");
    const { body, cursor } = expandTemplate(template?.body ?? DAILY, { title: date, project: state.project.title });
    const record = await create(date, body, { folder: daily.id, caret: cursor });
    if (record && state.view !== "documents") openDocument(record.id);
  }
  async function versionsPanel(button) {
    const pid = project, id = current.id;
    await flushDocument(id);
    const latest = await api(endpoint(pid, id) + (current.document_type === "table" ? "?table=0" : ""));
    const pages = historyPages(api, latest.file), result = await pages.more();
    if (project !== pid || current?.id !== id) return;
    // Saving a comment keeps a copy without making a version; show each version once.
    const seen = new Set();
    const versions = [{ ...latest, data: latest, current: true }, ...result.versions].filter(v => !v.data.version || !seen.has(v.data.version) && seen.add(v.data.version));
    const label = v => v.data.version ? `Version ${v.data.version}` : v.current ? "Version 1" : "Earlier save";
    const box = showPanel(button, "Page versions", `<div class="document-version-list">${versions.map((v,i) => `<button type="button" class="document-panel-item" data-version-index="${i}"><span>${esc(label(v))}${v.current ? " · Current" : ""}</span><time>${esc(v.updated ? new Date(v.updated).toLocaleString() : "")}</time></button>`).join("")}</div><section class="document-version-detail" hidden></section>`, 520);
    if (!box) return;
    const more = document.createElement("button"); more.type = "button"; more.className = "button small"; more.textContent = "Load older versions"; more.hidden = !result.next;
    box.querySelector(".document-version-list").after(more);
    more.onclick = async () => { more.disabled = true; try {
      const page = await pages.more();
      for (const v of page.versions) {
        if (v.data.version && seen.has(v.data.version)) continue;
        if (v.data.version) seen.add(v.data.version);
        const i = versions.push(v) - 1;
        box.querySelector(".document-version-list").insertAdjacentHTML("beforeend", `<button type="button" class="document-panel-item" data-version-index="${i}"><span>${esc(label(v))}</span><time>${esc(v.updated ? new Date(v.updated).toLocaleString() : "")}</time></button>`);
      }
      more.hidden = !page.next;
    } catch (error) { toast(error.message, true); } finally { more.disabled = false; } };
    let selection = 0;
    box.querySelector(".document-version-list").addEventListener("click", async event => {
      const item = event.target.closest("[data-version-index]"); if (!item) return;
      const row = versions[Number(item.dataset.versionIndex)], token = ++selection;
      let version;
      try { version = row.current ? row : await pages.version(row.revision); }
      catch (error) { toast(error.message, true); return; }
      if (selection !== token || !box.isConnected) return;
      box.querySelectorAll("[data-version-index]").forEach(b => b.setAttribute("aria-pressed", String(b === item)));
      const detail = box.querySelector(".document-version-detail"); detail.hidden = false;
      detail.innerHTML = `<h3>${esc(version.title)}</h3><article class="document-prose">${renderer.render(version.body)}</article>${version.current ? "" : '<div class="document-panel-actions"><button type="button" class="button primary" data-restore-document-version>Restore this version</button></div>'}`;
      renderTaskQueries(detail);
      detail.querySelector("[data-restore-document-version]")?.addEventListener("click", async event => {
        event.currentTarget.disabled = true;
        try {
          await flushDocument(id);
          const saved = all().find(d => d.id === id);
          const record = await api("/history", { method: "POST", body: { file: latest.file, version: version.revision, revision: saved.revision } });
          if (project !== pid || current?.id !== id) return;
          state.documents = all().map(d => d.id === id ? record : d);
          open(id); toast(`Restored as version ${record.version}.`);
        } catch (error) { toast(error.message, true); if (detail.isConnected) detail.querySelector("button").disabled = false; }
      });
    });
  }
  function changed(event) {
    const key = event.target.name;
    if (!["title", "body"].includes(key)) return;
    const base = all().find(d => d.id === current.id) || current;
    // Only the field that changed: the other one can still hold what another writer has replaced.
    const changes = { [key]: key === "title" ? form.elements.title.value.trim() || "Untitled document" : form.elements.body.value };
    const before = key === "body" ? seen : event.detail?.shown;
    if (key === "body") seen = changes.body;
    // While a save waits, also an edit back to the record's value goes to the queue: the queue can hold
    // other text than the record (a save of Move or Properties gave the page the file's record).
    if (base[key] === changes[key] && !sync.entries.has(endpoint(project, current.id))) return;
    current = { ...base, ...changes };
    if (state.project?.id === project)
      state.documents = all().map(d => d.id === current.id ? current : d);
    if (key === "title") { updateTabs(true); syncTopbarTitle(state); }
    // SaveQueue retains every edit in browser storage before sending it, merges
    // independent edits and preserves conflicts for the shared Recovery screen.
    // The text that the editor showed before the edit goes with it (`seen`). The page's record can hold
    // another writer's text: a merge, or a save of Move or Properties, does not draw the editor again.
    // The queue then joins the two, or asks. A rename starts from the name that its field opened with.
    void sync.enqueue(endpoint(project, current.id), base, changes, {delay:250, shown: before === undefined ? null : { [key]: before }});
    syncChanged();
    updateStats();
  }
  let statsId, countStats=documentStatsCache();
  function updateStats(changes) {
    if (!form) return;
    if(statsId!==current?.id){statsId=current?.id;countStats=documentStatsCache();}
    const stats = countStats(form.elements.body.value,changes);
    const text = `${stats.words.toLocaleString()} words · ${stats.characters.toLocaleString()} characters`;
    form.querySelector("[data-document-stats]").textContent = text;
    const tools = document.querySelector(".document-tool-stats");
    if (tools) tools.textContent = text;
  }
  function setMode(next, focus = true) {
    readingSearch?.close();
    // A spreadsheet keeps a cell being edited instead (its setMode commits it).
    if (next === "reading" && current?.document_type !== "table") editor.escape();
    mode = next; storage.set("document-mode", next);
    form.dataset.documentMode = mode;
    const table = current?.document_type === "table";
    const reading = form.querySelector(".document-reading"), host = form.querySelector(".document-codemirror");
    if (!table) {
      host.hidden = mode === "reading";
      reading.hidden = mode !== "reading";
    }
    form.querySelector(".document-formatting").hidden = mode === "reading";
    const [, label, glyph] = MODES.find(([key]) => key === mode);
    const tools = form.querySelector('.document-heading [data-document-action="tools"]');
    tools.dataset.documentCurrentMode = mode;
    tools.title = `Document tools — ${label}`;
    tools.setAttribute("aria-description", `Current view: ${label}`);
    tools.querySelector(".document-mode-indicator").innerHTML = icon(glyph);
    for (const button of document.querySelectorAll("#document-form [data-document-mode], .layout-tray [data-document-mode]"))
      button.setAttribute("aria-pressed", String(button.dataset.documentMode === mode));
    editor.setMode(mode);
    // A spreadsheet's views (F0.21-88) act like a document's, on its grid.
    if (table) {
      if (focus) allowsTextAutofocus() ? editor.focus() : document.querySelector(".tabs .tab.active")?.focus({ preventScroll: true });
      return;
    }
    if (mode === "reading") {
      reading.innerHTML = `<div class="document-page document-prose">${renderer.render(form.elements.body.value,false,true)}</div>`;
      for (const heading of reading.querySelectorAll("h1,h2,h3,h4,h5,h6")) if (!heading.id) heading.id = `document-heading-${heading.textContent.trim().replace(/\s+/g, "-").toLocaleLowerCase()}`;
      editor.hydrate(reading);
      if (focus) reading.focus();
    } else {
      releaseCodeHighlights(reading); reading.replaceChildren();
      if (focus) {
        if (allowsTextAutofocus()) editor.focus();
        // Otherwise the Documents tab takes focus (the view was chosen from its tray or ⋯).
        else document.querySelector(".tabs .tab.active")?.focus({ preventScroll: true });
      }
    }
  }
  function setDocumentWidth(next) {
    documentWidth = next;
    storage.set("document-width", next);
    form.dataset.documentWidth = next;
    for (const button of document.querySelectorAll("[data-document-action=width]")) {
      button.setAttribute("aria-pressed", String(next === "full"));
      button.title = next === "full" ? "Use page width" : "Use full width";
      button.innerHTML = icon(next === "full" ? "width-page" : "width-full") + (button.classList.contains("document-panel-item") ? (next === "full" ? "Use page width" : "Use full width") : "");
    }
    editor?.view?.requestMeasure();
  }
  const inFocus = () => focusProject === state.project?.id && state.view === 'documents';
  function syncFocus() {
    const active = !!(form?.isConnected && inFocus());
    document.querySelector('.main')?.classList.toggle('document-focus', active);
    const button = form?.querySelector('[data-document-action="focus"]');
    if (button) {
      button.setAttribute('aria-pressed', String(active));
      button.title = active ? 'Exit focus mode (Esc)' : 'Focus mode';
      button.innerHTML = icon(active ? 'shrink' : 'fullscreen');
    }
    editor?.view?.requestMeasure();
    paneEditor?.view?.requestMeasure();
  }
  function setFocus(active) {
    focusProject = active ? state.project.id : null;
    if (active) {
      ctx.closeList?.();
      closePanel(); commentPanel?.close(); readingSearch?.close();
      state.layoutTray = null; removeLayoutTray();
      for (const menu of document.querySelectorAll('.document-formatting details[open]')) {
        menu.open = false; floatMenuPanel(menu);
      }
    }
    syncFocus();
    if (!active) syncTray();
    // Keep the caret and undo history. A toolbar tap must not summon a touch keyboard.
    if (!allowsTextAutofocus()) {
      // Phones hide the button outside Focus mode (F0.21-87), so the keyboard goes to ⋯, which holds it.
      const button = form.querySelector('[data-document-action="focus"]');
      (button.getClientRects().length ? button : form.querySelector('[data-document-action="tools"]')).focus({ preventScroll: true });
    }
    else if (current.document_type !== 'table' && mode === 'reading') form.querySelector('.document-reading').focus({ preventScroll: true });
    else editor?.focus();
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !inFocus() || state.dialog || state.menu ||
      document.querySelector(`dialog[open], ${contextualPopoverSelector}, #shared-select-menu`)) return;
    event.preventDefault(); event.stopPropagation();
    setFocus(false);
  });
  // A card mention's chip: type, key, title (or the link's label) and status, in the shared field order.
  function cardHTML(task, label) {
    return `${typeIcon(icon, state.config, task.type)}<span class="document-card-key">${esc(task.key || task.id)}</span><span class="document-card-title">${esc(label || task.title)}</span><span class="field-chip field-chip-status" ${task.archived ? "" : taskColorAttributes(state, "status", task.status)}>${esc(task.archived ? "Archived" : statusLabel(state.config, task.status))}</span>`;
  }
  // "Card from text": the selection, or the current line without its list or heading marker,
  // becomes a card linked to this document, and the text becomes a mention of it.
  // "```tasks" blocks: the project's matching cards as rows (type, key, title, assignee, status,
  // priority), with a box that completes the card. Blocks re-render whenever saves change.
  // Comments on the text (document-comments.js): threads in the shared comments panel, anchored to
  // their quote and saved with the record through the save queue, as card comments are.
  const docComments = (doc) => doc?.comments == null ? [] : Array.isArray(doc.comments) && doc.comments.every(validComment) ? doc.comments : null;
  // The latest copy (saves, and pending edits from the save queue, land in state.documents).
  const commented = () => all().find(d => d.id === current?.id) || current;
  let commentPanel = null, thread = null; // thread: { id, anchor (until its first comment), comments }
  const threadComments = (id) => { const list = docComments(commented()) || [], roots = threadRoots(list); return structuredClone(list.filter(c => roots.get(c.id) === id)); }; // the save queue can have the record's own list
  const threadsNow = () => documentThreads(form.elements.body.value, docComments(commented()) || []);
  function refreshComments() {
    if (!editor || !current || current.document_type === "table") return;
    editor.setComments(threadsNow().filter(t => t.range).map(t => ({ ...t.range, id: t.id })));
    if (thread && !thread.anchor) {
      // A thread deleted elsewhere starts again at the same words.
      const anchor = thread.comments.find(c => c.id === thread.id)?.anchor;
      thread.comments = threadComments(thread.id);
      if (!thread.comments.length) thread.anchor = anchor;
      commentPanel?.sync();
    }
  }
  function openThread(id, anchor = null) {
    if (docComments(commented()) === null) { toast("The comments property of this document has other data. Change it in Obsidian.", true); return; }
    commentPanel ||= boardComments(ctx, () => state.session?.user?.username || "Workspace", prefix => `${prefix}-${randomUUID()}`, {
      host: document.querySelector(".documents-workspace"),
      trigger: "[data-comment-thread]",
      anchor: () => form?.querySelector(".document-writing"),
      item: () => thread,
      title: () => current?.title || "Document",
      context: () => {
        const quote = thread?.anchor?.quote ?? threadComments(thread?.id).find(c => c.anchor)?.anchor.quote ?? "";
        const detached = !thread?.anchor && !threadsNow().find(t => t.id === thread?.id)?.range;
        return `<blockquote class="document-comment-quote">${esc(quote)}</blockquote>${detached ? '<p class="field-hint">Detached: this text is no longer in the document.</p>' : ""}`;
      },
      onClose: (focus) => { if (focus && editor) focusOnOpen(editor.view.contentDOM); },
      change: (mutate) => {
        // The panel edits comments in place, so the save queue's base is a copy taken first.
        const base = structuredClone(commented()), previous = docComments(base), before = { id: thread.id, anchor: thread.anchor }, words = thread.anchor ?? thread.comments.find(c => c.id === thread.id)?.anchor;
        if (!previous) { toast("The comments property of this document has other data. Change it in Obsidian.", true); return; }
        mutate();
        // A new thread's first comment carries the anchor; later ones answer it. A thread whose
        // comments are all deleted starts again at the same words.
        const first = thread.comments.find(c => !c.replyTo);
        if (thread.anchor && first) { first.anchor = thread.anchor; thread.id = first.id; delete thread.anchor; }
        for (const c of thread.comments) if (!c.replyTo && c.id !== thread.id) c.replyTo = thread.id;
        if (!thread.comments.length) thread.anchor = words;
        // The thread's comments keep their places, so saves from two people merge.
        const roots = threadRoots(previous), mine = new Map(thread.comments.map(c => [c.id, c]));
        const comments = previous.flatMap(c => roots.get(c.id) !== thread.id ? [c] : mine.has(c.id) ? [mine.get(c.id)] : []);
        comments.push(...thread.comments.filter(c => !roots.has(c.id)));
        // The server keeps up to 500, as for cards; one more would hold back the document's text too.
        if (comments.length > 500) {
          Object.assign(thread, before, { comments: threadComments(before.id) });
          toast("A document can have up to 500 comments. Delete some before you add more.", true);
          return;
        }
        current = { ...commented(), comments };
        state.documents = all().map(d => d.id === current.id ? current : d);
        void sync.enqueue(endpoint(project, current.id), base, { comments });
        refreshComments();
      },
    });
    commentPanel.close();
    thread = { id: id || `thread-${randomUUID()}`, anchor, comments: id ? threadComments(id) : [] };
    commentPanel.open(thread);
  }
  // Sketches (sketch-pad.js): saving writes a new SVG and strokes pair, and the document embeds the
  // SVG ("![[attachments/s-….svg]]", which Obsidian shows). A saved sketch reopens from its strokes.
  const pad = sketchPad(ctx);
  function sketch(file = null) {
    // Only a sketch's own attachment name reaches the API (the attribute can come from raw HTML).
    if (file !== null && !/^attachments\/s-[\w-]+\.svg$/.test(file)) return;
    const pid = project, id = current.id;
    pad.open({
      id: `${pid}:${id}:${file || "new"}`,
      load: file && (() => api(`/projects/${pid}/${file.replace(/\.svg$/, ".json")}`)),
      async save(strokes) {
        const saved = await api(`/projects/${pid}/sketches`, { method: "POST", body: { strokes } });
        if (project !== pid || current?.id !== id) throw new Error("Open the document again to add this sketch. The sketch waits in the pad.");
        if (mode === "reading") setMode("live", false);
        const view = editor.view, text = view.state.doc.toString(), changes = [];
        for (let at = file ? text.indexOf(file) : -1; at >= 0; at = text.indexOf(file, at + file.length)) changes.push({ from: at, to: at + file.length, insert: saved.path });
        if (changes.length) view.dispatch({ changes });
        else editor.insert(`![[${saved.path}]]\n`);
      },
    }).catch(error => toast(error.message, true));
  }
  function commentOnText() {
    const { from, to } = selectedRange();
    if (from >= to) { toast("Select text, or write a line, to comment on it.", true); return; }
    openThread(null, makeAnchor(editor.view.state.doc.toString(), from, to));
  }
  // Properties and tags (document-properties.js): frontmatter Obsidian reads, edited in their toolbar dropdown. Each change saves on its own, after any pending text, naming only what it changes.
  const splitList = (text) => text.split(",").map(t => t.trim()).filter(Boolean);
  function propertyInput(name, value, type) {
    const label = `aria-label="${esc(name)}"`;
    if (type === "checkbox") return `<label class="document-checkbox-target"><input type="checkbox" class="document-checkbox" ${label} ${value ? "checked" : ""}></label>`;
    if (type === "number") return `<input type="number" step="any" ${label} value="${esc(String(value))}">`;
    if (type === "date") return `<input type="date" ${label} value="${esc(value)}">`;
    if (type === "list") return `<input type="text" ${label} value="${esc(value.join(", "))}" placeholder="Values, separated by commas">`;
    return `<input type="text" ${label} value="${esc(value)}" maxlength="1000">`;
  }
  function propertiesHTML(doc) {
    const tags = frontmatterTags(doc);
    return `<div class="document-properties" data-tags="${esc(JSON.stringify(tags))}">
      <div class="document-property-list">${documentProperties(doc).map(([name, value, type]) => `<div class="document-property" data-property="${esc(name)}" data-type="${type}" data-value="${esc(JSON.stringify(value))}"><span class="document-property-name" title="${esc(name)}">${esc(name)}</span>${propertyInput(name, value, type)}<button type="button" class="icon-button" data-property-remove aria-label="Remove ${esc(name)}" title="Remove ${esc(name)}">${icon("close")}</button></div>`).join("")}
        <div class="document-property"><span class="document-property-name">Tags</span><input type="text" name="document-tags" aria-label="Tags" value="${esc(tags.join(", "))}" placeholder="Tags, separated by commas"></div></div>
      <button type="button" class="button small" data-property-add>${icon("plus")}Add property</button></div>`;
  }
  function propertiesPanel(button = form?.querySelector('[data-document-action="properties"]')) {
    const box = showPanel(button, "Properties", propertiesHTML(current), 440);
    if (!box) return;
    button.setAttribute('aria-expanded','true');
    box.addEventListener('change',event=>{if(event.target.matches('.document-properties input'))propertyChanged(event.target).catch(error=>toast(error.message,true));});
    box.addEventListener('click',event=>{
      const remove=event.target.closest('[data-property-remove]'),add=event.target.closest('[data-property-add]');
      if(remove){const row=remove.closest('[data-property]');saveProperties({remove:[row.dataset.property]}).then(()=>row.remove(),error=>toast(error.message,true));}
      if(add)addPropertyPanel(add);
    });
    return box;
  }
  const showProperties = doc => { const box = panels.element?.querySelector('.document-properties'); if(box)box.outerHTML=propertiesHTML(doc); };
  // `check(latest)` names a problem (such as a value changed elsewhere since it was shown); the
  // saved values are then shown instead of being overwritten.
  let propertySaving = Promise.resolve();
  function saveProperties(change, check = () => null) {
    const run = propertySaving.then(async () => {
      const pid = state.project.id, id = current.id;
      await flushDocument(id);
      const url = endpoint(pid, id), latest = await api(url);
      const keep = (record) => {
        if (state.project?.id !== pid) return false;
        state.documents = all().map(d => d.id === id ? record : d);
        if (current?.id === id) current = record;
        return current?.id === id;
      };
      const problem = check(latest);
      if (problem) { if (keep(latest)) showProperties(latest); throw new Error(problem); }
      const record = await api(url, { method: "PATCH", body: { revision: latest.revision, document_properties: change } });
      keep(record);
      syncChanged();
      return record;
    });
    propertySaving = run.catch(() => {});
    return run;
  }
  const changedElsewhere = "This changed in another window or in Obsidian. This is the saved version.";
  async function propertyChanged(input) {
    const box = input.closest(".document-properties");
    if (input.name === "document-tags") {
      const record = await saveProperties({ tags: checkTags(splitList(input.value)) }, latest => JSON.stringify(frontmatterTags(latest)) === box.dataset.tags ? null : changedElsewhere);
      box.dataset.tags = JSON.stringify(frontmatterTags(record));
      return;
    }
    const row = input.closest("[data-property]");
    if (!row) return;
    const { property: name, type } = row.dataset;
    if (["number", "date"].includes(type) && !input.value) throw new Error(`Fill in “${name}”, or remove it.`);
    const value = type === "checkbox" ? input.checked : type === "number" ? Number(input.value) : type === "list" ? splitList(input.value) : input.value;
    const record = await saveProperties({ set: { [name]: value } }, latest => JSON.stringify(latest[name]) === row.dataset.value ? null : changedElsewhere);
    row.dataset.value = JSON.stringify(record[name]);
  }
  function addPropertyPanel(button) {
    const types = [["text", "Text"], ["number", "Number"], ["date", "Date"], ["checkbox", "Checkbox"], ["list", "List"]];
    const box = showPanel(button, "Add property", `<form><label class="field">Name<input name="name" required maxlength="60" autocomplete="off"></label><label class="field">Type<select name="type">${types.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><p class="form-error" role="alert" hidden></p><div class="document-panel-actions"><button type="submit" class="button primary">Add</button></div></form>`);
    if (!box) return;
    box.querySelector("form").addEventListener("submit", async event => {
      event.preventDefault();
      const data = new FormData(event.target), name = data.get("name").trim();
      const value = { text: "", number: 0, date: formatDate(new Date(), "YYYY-MM-DD"), checkbox: false, list: [] }[data.get("type")];
      try {
        const record = await saveProperties({ set: { [name]: value } }, latest => Object.keys(latest).some(key => key.toLowerCase() === name.toLowerCase()) ? `“${name}” is already there.` : null);
        closePanel();
        if (current?.id !== record.id) return;
        const section = propertiesPanel()?.querySelector(".document-properties");
        if (!section) return;
        focusOnOpen([...section.querySelectorAll("[data-property]")].find(row => row.dataset.property === name)?.querySelector("input"), section.querySelector("[data-property-add]"));
      } catch (error) {
        const problem = box.querySelector(".form-error");
        problem.textContent = error.message; problem.hidden = false;
      }
    });
  }
  // In the personal space, queries read the cards of every project you can open (loaded with each document).
  let everywhere = null, everywhereRequest = 0; // { tasks, configs: Map(project ID → workflow config) }
  async function loadEverywhere() {
    const request = ++everywhereRequest, data = await api("/overview");
    if (request !== everywhereRequest) return;
    everywhere = { tasks: data.tasks, configs: new Map(data.projects.map(p => [p.id, p.schema])) };
    if (form?.isConnected) renderTaskQueries(form);
  }
  // Cards that came from an offline copy load again when the page turns live.
  offlineCopy.whenLive(() => { if (everywhere) { everywhere = null; loadEverywhere().catch(() => {}); } });
  // Cards from several projects may share an ID, so rows name their project too.
  const queryTask = (element) => queryTasks().find(t => t.id === (element.dataset.taskQueryDone || element.dataset.taskQueryOpen) && (t.project || "") === (element.dataset.taskQueryProject || t.project || ""));
  const queryConfig = (t) => (state.project?.personal && everywhere?.configs.get(t.project)) || state.config;
  function taskRow(t) {
    const config = queryConfig(t), colors = { ...state, config };
    const done = isDone(config, t);
    return `<div class="document-task-row"><label class="document-checkbox-target"><input type="checkbox" class="document-checkbox" ${done ? "checked" : ""} ${t.status ? "" : "disabled"} data-task-query-done="${esc(t.id)}" data-task-query-project="${esc(t.project || "")}" aria-label="Done: ${esc(t.title)}"></label><button type="button" class="document-task-open" data-task-query-open="${esc(t.id)}" data-task-query-project="${esc(t.project || "")}" aria-label="Open ${esc(t.key || t.id)}: ${esc(t.title)}">${typeIcon(icon, state.config, t.type)}<span class="document-card-key">${esc(t.key || t.id)}</span><span class="document-task-title">${esc(t.title)}</span></button><span class="document-task-fields field-box">${ctx.assigneeHTML(t)}<span class="field-chip field-chip-status" ${taskColorAttributes(colors, "status", t.status)}>${esc(statusLabel(config, t.status))}</span><span class="field-chip field-chip-priority" role="img" aria-label="Priority: ${esc(priorityLabel(t.priority || "none"))}" ${taskColorAttributes(colors, "priority", t.priority)}>${icon(`priority-${t.priority || "none"}`)}</span></span></div>`;
  }
  const queryTasks = () => state.project?.personal ? everywhere?.tasks || [] : state.tasks || [];
  function renderTaskQueries(root) {
    for (const block of root?.querySelectorAll("[data-document-task-query]") || []) {
      if (block.dataset.query == null) block.dataset.query = block.textContent;
      const query = parseTaskQuery(block.dataset.query);
      const { tasks, total } = runTaskQuery(queryTasks(), query, { config: state.config, configFor: queryConfig, me: state.session?.user?.username || "" });
      block.dataset.rendered = "true";
      const html = `${query.errors.length ? `<p class="form-error">Not understood: ${query.errors.map(esc).join(", ")}</p>` : ""}${tasks.map(taskRow).join("") || '<p class="field-hint">No cards match.</p>'}${total > tasks.length ? `<p class="field-hint">${total - tasks.length} more not shown.</p>` : ""}`;
      // Every save calls this, so unchanged rows stay as they are, and focus stays on the same card.
      if (renderedQueries.get(block) !== html) {
        const focused = block.contains(document.activeElement) && document.activeElement.dataset.taskQueryDone;
        block.innerHTML = html;
        renderedQueries.set(block, html);
        if (focused) block.querySelector(`[data-task-query-done="${CSS.escape(focused)}"]`)?.focus();
      }
      // Bound on the block: editable components stop clicks from reaching the form.
      block.onchange = event => { if (event.target.dataset.taskQueryDone) completeCard(event.target); };
      block.onclick = event => {
        const open = event.target.closest("[data-task-query-open]");
        if (!open) return;
        event.preventDefault();
        const task = queryTask(open);
        if (task?.project && task.project !== state.project.id) ctx.openProject(task.project).then(opened => opened && ctx.taskDialog(task.id));
        else ctx.taskDialog(open.dataset.taskQueryOpen);
      };
      // A tap ticks the box without focusing the editor, which would open the iPhone keyboard.
      let tap = null;
      block.ontouchstart = event => {
        tap = event.touches.length === 1 && event.target.closest("[data-task-query-done]") ? { x: event.touches[0].clientX, y: event.touches[0].clientY, input: event.target.closest("[data-task-query-done]") } : null;
      };
      block.ontouchmove = event => { const t = event.touches[0]; if (tap && (!t || Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10)) tap = null; };
      block.ontouchend = event => {
        if (!tap) return;
        const { input } = tap;
        tap = null;
        event.preventDefault();
        input.checked = !input.checked;
        completeCard(input);
      };
    }
  }
  const renderedQueries = new WeakMap();
  async function completeCard(input) {
    const task = queryTask(input), config = task ? queryConfig(task) : state.config, doneStatuses = config.done || [];
    const wanted = input.checked ? doneStatuses : [initialStatus(config), ...config.statuses].filter(s => !doneStatuses.includes(s));
    const target = task && wanted.find(s => canTransition(config, task.status, s));
    try {
      if (!task) throw new Error("This card no longer exists.");
      if (!target) throw new Error(transitionError(config, task.status, wanted[0]));
      if (task.project && task.project !== state.project.id)
        await api(`/projects/${task.project}/tasks/${task.id}`, { method: "PATCH", body: { status: target, revision: task.revision } }).finally(() => loadEverywhere().catch(() => {}));
      else await ctx.patchTask(task.id, { status: target }, false);
    } catch (error) { toast(error.message, true); }
    renderTaskQueries(form);
  }
  // A few words either side of a mention, to show what Link will change.
  const mentionContext = (body, { index, length }) => {
    const start = Math.max(0, index - 30), end = Math.min(body.length, index + length + 30);
    return `${start ? "…" : ""}${body.slice(start, end).replace(/\s+/g, " ").trim()}${end < body.length ? "…" : ""}`;
  };
  let makingCard = false;
  // The selection, or the current line without its list, quote or heading marker.
  function selectedRange() {
    const view = editor.view, range = view.state.selection.main;
    if (!range.empty) return { from: range.from, to: range.to };
    const line = view.state.doc.lineAt(range.from);
    return { from: line.from + /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*|#{1,6}\s+)?/.exec(line.text)[0].length, to: line.to };
  }
  async function makeCard() {
    if (makingCard) return;
    const view = editor.view, { from, to } = selectedRange();
    const text = view.state.sliceDoc(from, to), [first = "", ...rest] = text.trim().split("\n");
    // Titles hold 300 characters; the rest of a long first line starts the description.
    const title = first.slice(0, 300), body = [first.slice(300), ...rest].join("\n").trim();
    if (!title) { toast("Select text, or write a line, to make a card from it.", true); return; }
    const pid = project, docId = current.id, before = view.state.doc;
    makingCard = true;
    let task;
    try { task = await api(`/projects/${pid}/tasks`, { method: "POST", body: { title, body, documents: [docId] } }); }
    finally { makingCard = false; }
    if (state.project?.id === pid && !state.tasks.some((t) => t.id === task.id)) state.tasks = [...state.tasks, task];
    // Replace the text only if the document has not changed meanwhile; otherwise just report the card.
    if (editor?.view === view && current?.id === docId && view.state.doc.eq(before))
      view.dispatch({ changes: { from, to, insert: `${text.match(/^\s*/)[0]}[[${task.key || task.id}]]${text.match(/\s*$/)[0]}` } });
    else toast(`Card ${task.key || task.id} created.`);
  }
  function followLink(reference) {
    const target = resolveDocument(reference, all(), state.tasks);
    const card = !target && resolveCard(reference, state.tasks || []);
    if (card) { ctx.taskDialog(card.id); return; }
    if (!target) { toast("No document or card in this project matches. Use [[ to choose one.", true); return; }
    const fragment = reference.includes("#") ? reference.slice(reference.indexOf("#") + 1) : "";
    if (target.id !== current.id) open(target.id);
    if (target.document_type === 'table') { if (fragment) void editor?.jumpReference?.('#' + fragment); return; }
    if (fragment) requestAnimationFrame(() => {
      if (!form) return;
      const body = form.elements.body.value, section = documentSection(body, '#' + fragment);
      const at = section ? body.indexOf(section) : -1;
      if (at >= 0) { setMode("live", false); editor.jump(at); }
    });
  }
  function obsidianSettings(button) {
    const prefs = storage.get("obsidian-documents", {});
    const box = showPanel(button, "Open in Obsidian", `<p>Open these same Markdown files in Obsidian to use its plugins. Obsidian must be on your device, with access to this folder.</p><form id="document-obsidian-settings"><label class="field">Obsidian vault name<input name="vault" value="${esc(prefs.vault || "")}" required maxlength="300" placeholder="Your vault name"></label><label class="field">Pencils folder inside that vault <span class="field-hint">(optional)</span><input name="folder" value="${esc(prefs.folder || "")}" placeholder="Leave blank if Pencils is the vault root"></label><p class="field-hint">Saved on this device. Documents open from <code>Projects/…/documents/…</code>. The browser does not copy or sync your vault to another device.</p><div class="document-panel-actions"><button class="button primary" type="submit">Save settings</button></div><p class="form-error" role="alert" hidden></p></form>`, 420);
    if (!box) return;
    box.querySelector("form").addEventListener("submit", event => {
      event.preventDefault(); event.stopPropagation();
      const data = new FormData(event.target);
      const value = { vault: data.get("vault").trim(), folder: data.get("folder").trim() };
      try {
        obsidianDocumentURI(current, { ...value, place: state.project?.on_disk });
        storage.set("obsidian-documents", value);
        closePanel(true); updateObsidianLink(); toast("Obsidian vault saved. Use Open in Obsidian to open this document.");
      } catch (error) {
        const message = box.querySelector(".form-error"); message.hidden = false; message.textContent = error.message;
      }
    });
  }
  function updateObsidianLink() {
    if (!form) return;
    const button = form.querySelector('[data-document-action="obsidian"]');
    const prefs = storage.get("obsidian-documents", {});
    const uri = obsidianDocumentURI(current, { ...prefs, place: state.project?.on_disk });
    button.href = uri || "#";
    button.dataset.configured = String(!!uri);
  }
  function reset() {
    document.querySelector('.main')?.classList.remove('document-focus');
    if (state.view !== 'documents' || focusProject !== state.project?.id) focusProject = null;
    document.querySelector(".topbar .document-tabs")?.remove();
    // The list panel holds the board list in board views (board-explorer.js).
    const host = document.querySelector("#list-panel");
    if (host?.querySelector("#document-explorer")) { host.innerHTML = ""; delete host.dataset.kind; }
    explorer.reset();
    closePanel();
    readingSearch?.destroy(); readingSearch = null;
    formatScroll?.destroy();formatScroll=null;
    commentPanel?.destroy(); commentPanel = null; thread = null;
    pad.close();
    paneResize?.(); paneResize=null;
    paneFormatScroll?.destroy();paneFormatScroll=null;
    paneEditor?.flush(); paneEditor?.destroy(); paneEditor = null;
    editor?.flush();
    editor?.destroy();
    renderer?.destroy(); paneRenderer?.destroy(); paneRenderer = null;
    editor = form = current = project = renderer = null;
  }
  let scrolled = null; // { id, scroll: { selector: scrollTop } } for the open document
  let pendingCaret = null; // { id, at }: where a document made from a template starts its caret
  function tabsHTML() {
    const list = openTabs();
    return `<nav class="document-tabs" aria-label="Open documents">${list.map(id => {
      const doc = all().find(d => d.id === id), title = doc.title;
      return `<div class="document-tab"><button type="button" class="document-tab-open" data-document-tab="${esc(id)}" title="${esc(title)}" ${id === state.selectedDocument ? 'aria-current="page"' : ""}>${icon(doc.document_type === "table" ? "table" : "file")}<span>${esc(title)}</span></button>${list.length > 1 ? `<button type="button" class="icon-button" data-document-action="close-tab" data-document-id="${esc(id)}" aria-label="Close ${esc(title)}" title="Close ${esc(title)}">${icon("close")}</button>` : ""}</div>`;
    }).join("")}</nav>`;
  }
  function openTab(id) {
    // Keep the active tab and editor mounted on a click, including the first half of a double-click.
    if (id !== current?.id) open(id);
    document.querySelector(`[data-document-tab="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }
  function updateTabs(namesOnly = false) {
    const strip = document.querySelector(".document-tabs");
    // A blur can commit a name while another tab is being pressed. Preserve that target so the
    // same click can still switch files, rather than replacing the whole strip underneath it.
    if (strip && namesOnly) for (const button of strip.querySelectorAll('[data-document-tab]')) {
      const doc = all().find(d => d.id === button.dataset.documentTab);
      if (!doc) continue;
      button.title = doc.title; button.querySelector('span').textContent = doc.title;
      const close = button.parentElement.querySelector('[data-document-action="close-tab"]');
      if (close) { close.title = `Close ${doc.title}`; close.setAttribute('aria-label', close.title); }
    }
    else if (strip) strip.outerHTML = tabsHTML();
    for (const select of document.querySelectorAll('[data-document-pane-select],[data-document-first-select]')) fillPanePicker(select);

  }
  function renameTab(button) {
    const id = button.dataset.documentTab, doc = all().find(d => d.id === id);
    if (!doc || !button.isConnected) return;
    closePanel();
    const input = document.createElement('input');
    input.className = 'document-tab-name'; input.name = 'title'; input.value = doc.title;
    input.maxLength = 300; input.autocomplete = 'off';
    input.setAttribute('aria-label', 'File name');
    input.setAttribute('aria-description', 'Enter to save. Escape to cancel.');
    const strip = button.closest('.document-tabs'), editing = new AbortController();
    button.replaceWith(input);
    // A double-click is an explicit request to edit this text, including on touch screens.
    input.focus({ preventScroll: true }); input.select();
    let finished = false;
    const finish = (save, restoreFocus = false) => {
      if (finished) return;
      finished = true;
      editing.abort();
      const title = input.value.trim();
      input.replaceWith(button);
      if (save && title && title !== doc.title) {
        if (current?.id === id && form?.isConnected) {
          form.elements.title.value = title;
          form.elements.title.dispatchEvent(new CustomEvent('input', { bubbles: true, detail: { shown: doc.title } }));
        } else void renameDocument(id, title, doc.title).catch(error => toast(error.message, true));
      }
      if (restoreFocus) document.querySelector(`[data-document-tab="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    };
    // Do not shrink the edited tab between pointer-down and click on its neighbour (especially
    // on iPad). Commit on that click instead of its focus change, keeping the hit target still.
    strip.addEventListener('pointerdown', event => {
      if (event.target.closest('button')) event.preventDefault();
    }, { capture: true, signal: editing.signal });
    strip.addEventListener('click', event => {
      if (event.target.closest('button')) finish(true);
    }, { capture: true, signal: editing.signal });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', event => {
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      finish(event.key === 'Enter', true);
    });
  }
  document.addEventListener('keydown', event => {
    const button = event.target.closest('[data-document-tab]');
    if (button && event.key === 'F2') { event.preventDefault(); event.stopPropagation(); renameTab(button); }
  });
  function closeTab(id) {
    const list = openTabs(), rest = list.filter(t => t !== id), next = rest[Math.min(list.indexOf(id), rest.length - 1)];
    storage.set(tabsKey(), rest);
    // The next tab may be in the second pane; it moves to the main pane and the split ends.
    if (id === state.selectedDocument) { if (splitState()?.id === next) setSplit(null); openTab(next); return; }
    if(splitState()?.id===id){setSplit(null);showPane();}
    updateTabs();
    document.querySelector(`[data-document-tab="${CSS.escape(next)}"]`)?.focus();
  }
  // Opening the second pane's document in the main pane swaps the two, so no document shows twice.
  function swapPane(id) {
    const split = splitState();
    if (split?.id === id) setSplit({ ...split, id: state.selectedDocument });
  }
  const paneFilters = [
    { id: 'all', label: 'All files', icon: 'documents' }, { id: 'markdown', label: 'Documents', icon: 'file' },
    { id: 'table', label: 'Tables', icon: 'table' }, { id: 'open', label: 'Open files', icon: 'folder' }, { id: 'bookmarked', label: 'Bookmarked files', icon: 'star' },
  ];
  function panePickerHTML(first = false) {
    return `<select class="document-pane-select" ${first ? 'data-document-first-select' : 'data-document-pane-select'} aria-label="Document in the ${first ? 'first' : 'second'} pane" data-select-search="Search files…" data-select-search-label="Search files" data-select-item-label="file" data-select-empty="No files match." data-select-filter-label="File filters" data-select-filters="${esc(JSON.stringify(paneFilters))}"></select>`;
  }
  function fillPanePicker(select) {
    const first = select.hasAttribute('data-document-first-select'), split = splitState();
    const id = first ? current?.id : split?.id, exclude = first ? split?.id : current?.id;
    const rows = documentPaneChoices({ documents: all(), folders: folders(), current: id, exclude,
      opened: [...openTabs(), current?.id, split?.id], bookmarked: all().filter(doc => ctx.bookmarks?.has('doc', project, doc.id)).map(doc => doc.id) });
    select.innerHTML = rows.map(row => `<option value="${esc(row.id)}" data-icon="${row.icon}" data-select-description="${esc(row.description)}" data-select-keywords="${esc(row.keywords)}" data-select-categories="${row.categories.join(' ')}" ${row.id === id ? 'selected' : ''}>${esc(row.title)}</option>`).join('');
    select.title = all().find(doc => doc.id === id)?.title || '';
  }
  function bindPanePicker(select) {
    fillPanePicker(select);
    select.addEventListener('selectopen', () => fillPanePicker(select));
    select.addEventListener('change', () => {
      if (select.hasAttribute('data-document-first-select')) {
        if (select.value !== current.id) openFirstPane(select.value);
        document.querySelector('[data-document-first-select]')?.focus({preventScroll:true});
      } else {
        setSplit({ ...splitState(), id: select.value }); showPane();
        document.querySelector('[data-document-pane-select]')?.focus({preventScroll:true});
      }
    });
  }
  document.addEventListener('bookmarks-changed', () => {
    for (const select of document.querySelectorAll('[data-document-first-select],[data-document-pane-select]')) fillPanePicker(select);
  });
  let retainedPane = null;
  function openFirstPane(id) {
    const section = document.querySelector('.document-pane'), split = splitState();
    if (!section || !split || id === split.id) return open(id);
    paneEditor?.flush(); editor?.flush(); closePanel();
    paneResize?.(); paneResize = null;
    retainedPane = { section, divider: document.querySelector('.document-split-divider'), editor: paneEditor, renderer: paneRenderer, formatting: paneFormatScroll, id: split.id, project };
    section.remove(); retainedPane.divider?.remove(); paneEditor = paneRenderer = paneFormatScroll = null;
    try { open(id); }
    finally {
      if (retainedPane) { retainedPane.editor?.destroy(); retainedPane.renderer?.destroy(); retainedPane.formatting?.destroy(); retainedPane = null; }
    }
  }
  let paneResize = null;
  let paneScroll = null; // { id, selector, top } for the second pane, kept across rebuilds
  // Rebuilds the second pane from the saved split: its own editor and view, saving to its own document.
  function showPane() {
    closePanel();
    paneResize?.(); paneResize=null;
    paneFormatScroll?.destroy();paneFormatScroll=null;
    paneEditor?.flush(); paneEditor?.destroy(); paneEditor = null;
    paneRenderer?.destroy(); paneRenderer = null;
    const workspace = document.querySelector(".documents-workspace"), split = form && !narrow() && splitState();
    const leftPicker = form?.querySelector('[data-document-first-select]');
    if (!split) leftPicker?.remove();
    else if (!leftPicker) { form.querySelector('.document-heading').insertAdjacentHTML('afterbegin',panePickerHTML(true)); bindPanePicker(form.querySelector('[data-document-first-select]')); }
    else fillPanePicker(leftPicker);
    if (retainedPane && workspace && split?.id === retainedPane.id && project === retainedPane.project) {
      const kept = retainedPane; retainedPane = null;
      workspace.dataset.split = split.direction; workspace.style.setProperty('--document-split-size',`${split.size}%`);
      workspace.append(kept.divider,kept.section); paneEditor = kept.editor; paneRenderer = kept.renderer; paneFormatScroll = kept.formatting;
      fillPanePicker(kept.section.querySelector('[data-document-pane-select]')); installPaneResize(workspace,split);
      paneEditor?.view?.requestMeasure(); syncChanged(); return;
    }
    workspace?.querySelector(".document-pane")?.remove();
    workspace?.querySelector(".document-split-divider")?.remove();
    if (!workspace) return;
    editor?.view?.requestMeasure();
    if (!split) { delete workspace.dataset.split; return; }
    workspace.dataset.split = split.direction;
    workspace.style.setProperty("--document-split-size", `${split.size}%`);
    const doc=all().find(d=>d.id===split.id), isTable=doc.document_type==='table';
    workspace.insertAdjacentHTML("beforeend", `<div class="document-split-divider" role="separator" tabindex="0" aria-label="Resize document panes" aria-orientation="${split.direction==='columns'?'vertical':'horizontal'}" aria-valuemin="25" aria-valuemax="75" aria-valuenow="${split.size}"></div><form class="document-pane" id="document-pane-form" role="region" data-document-type="${isTable?'table':'markdown'}" aria-label="Second document">
      <header class="document-heading">
        ${panePickerHTML()}
        ${isTable?'':`<button type="button" class="icon-button document-tools-button" data-pane-tools aria-label="Second document tools" title="Second document tools">${icon(MODES.find(([key])=>key===split.mode)?.[2]||'more')}</button>`}
        <button type="button" class="icon-button" data-document-action="split-close-first" aria-label="Close first pane" title="Close first pane">${icon("close")}</button>
        <button type="button" class="icon-button" data-document-action="split-swap" aria-label="Swap documents" title="Swap documents">${icon("swap")}</button>
        <button type="button" class="icon-button" data-document-action="split-close" aria-label="Close split" title="Close split">${icon("close")}</button>
      </header>
      <div class="document-formatting task-rich-tools document-pane-formatting" role="toolbar" aria-label="Format second document">${isTable?sheetFormatting(icon):richToolbar(icon,{adapter:"document",alignment:null,modes:false,idPrefix:"document-pane"})}</div>
      <div class="document-save-problem" data-pane-save-problem hidden><span role="status"></span><button type="button" class="button small" data-feature="recovery">Review unsaved edits</button></div>
      <input name="title" type="hidden" value="${esc(doc.title)}"><textarea name="body" hidden>${esc(doc.body||'')}</textarea>
      <div class="document-writing">${isTable?sheetContent(icon):'<div class="document-codemirror"></div><article class="document-reading" tabindex="0" aria-label="Second document reading view" hidden></article>'}</div>
    </form>`);
    const section = workspace.querySelector(".document-pane"), pid = project;
    section.querySelector('[data-document-pane-select]').after(section.querySelector('.document-pane-formatting'));
    section.querySelector('[data-pane-tools]')?.addEventListener('click',event=>{const button=event.currentTarget;showPanel(button,'Second document tools',MODES.map(([key,label,glyph])=>`<button type="button" class="document-panel-item" data-document-pane-mode="${key}" aria-pressed="${splitState()?.mode===key}">${icon(glyph)}${label}</button>`).join(''),220,{menu:true});});
    // What the pane's editor showed before an edit, as for the first pane (`seen`): its text, or its workbook.
    const url=endpoint(pid,doc.id);let shown=doc.body||"";
    paneRenderer = rendererFor(doc.id);
    paneEditor = isTable ? createDocumentSheet({
      form:section,record:doc,icon,esc,colorPicker:ctx.colorPicker,panels,storage,toast,
      // The page's record gets the workbook that the pane shows, as in the first pane: a merge then goes cell by cell.
      async load(){const latest=doc.table?doc:await api(url),pending=sync.entries.get(url)?.local,table=pending?.table||latest.table;if(state.project?.id===pid)state.documents=all().map(d=>d.id===doc.id?{...latest,...pending,table}:d);return shown=table;},
      onChange(table){const base=all().find(d=>d.id===doc.id);if(!base||state.project?.id!==pid)return;state.documents=all().map(d=>d.id===doc.id?{...base,table}:d);void sync.enqueue(url,...tableEdit(base,table,shown));shown=table;}
    }) : markdownDocumentEditor({
      tableLayouts: { save: saveTableLayout }, icon, panel: showPanel, toast, colorPicker: ctx.colorPicker, parent: section.querySelector(".document-codemirror"), text: all().find(d => d.id === split.id).body || "",
      mode: split.mode || "live", renderer: paneRenderer, documents: all, hidden: ["attach", "card", "comment", "sketch"],
      cards: () => (state.tasks || []).filter(t => !t.archived), taskQueries: renderTaskQueries,
      onChange(body) {
        const base = all().find(d => d.id === split.id), before = shown;
        shown = body;
        if (!base || state.project?.id !== pid || (base.body === body && !sync.entries.has(url))) return;
        state.documents = all().map(d => d.id === base.id ? { ...base, body } : d);
        void sync.enqueue(endpoint(pid, base.id), base, { body }, {delay:250, shown: { body: before }});
      },
      onError: message => toast(message, true), onLink: followLink,
      onInsert: command => { if (command === "embed") embedPanel(section.querySelector("[data-pane-tools]"), paneEditor); if (command === "table") insertTablePanel(section.querySelector("[data-pane-tools]"), paneEditor); },
    });
    section.addEventListener('submit',event=>{event.preventDefault();paneEditor?.flush();});
    if(!isTable)paneFormatScroll=installToolbarScroll(section.querySelector('.rich-toolbar-shell'));
    installPaneResize(workspace,split);
    bindPanePicker(section.querySelector('[data-document-pane-select]'));
    section.addEventListener("keydown", event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "s") { event.preventDefault(); paneEditor.flush(); }
      if (key === "e" && !isTable) { event.preventDefault(); setPaneMode(splitState()?.mode === "source" ? "live" : "source"); }
    });
    // Files attach to the main document; a drop here must not open the file in place of the app.
    section.addEventListener("dragover", event => { if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault(); });
    section.addEventListener("drop", event => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      toast("Drop files on the main document to attach them.", true);
    });
    setPaneMode(split.mode);
    section.addEventListener("scroll", event => {
      const selector = [".cm-scroller", ".document-reading"].find(s => event.target.matches?.(s));
      if (selector) paneScroll = { id: split.id, selector, top: event.target.scrollTop };
    }, true);
    if (paneScroll?.id === split.id) {
      const { selector, top } = paneScroll, restore = () => { const el = section.querySelector(selector); if (el) el.scrollTop = top; };
      restore();
      requestAnimationFrame(restore);
    }
    syncChanged();
  }
  function installPaneResize(workspace,split){
    const divider=workspace.querySelector('.document-split-divider'),life=new AbortController();paneResize=()=>life.abort();
    const change=value=>{const size=Math.max(25,Math.min(75,value));workspace.style.setProperty('--document-split-size',`${size}%`);divider.setAttribute('aria-valuenow',String(Math.round(size)));setSplit({...splitState(),size});};
    divider.addEventListener('keydown',event=>{const previous=+divider.getAttribute('aria-valuenow'),delta=['ArrowLeft','ArrowUp'].includes(event.key)?-5:['ArrowRight','ArrowDown'].includes(event.key)?5:0;if(delta){event.preventDefault();change(previous+delta);}if(event.key==='Home'){event.preventDefault();change(50);}},{signal:life.signal});
    divider.addEventListener('pointerdown',event=>{if(event.button)return;event.preventDefault();divider.setPointerCapture(event.pointerId);const box=workspace.getBoundingClientRect(),columns=split.direction==='columns';const move=e=>change((columns?(e.clientX-box.left)/box.width:(e.clientY-box.top)/box.height)*100),drag=new AbortController();life.signal.addEventListener('abort',()=>drag.abort(),{once:true});divider.addEventListener('pointermove',move,{signal:drag.signal});for(const type of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(type,()=>drag.abort(),{once:true,signal:drag.signal});},{signal:life.signal});
  }
  // A spreadsheet's Document tools: splitting the page, and its own window in the desktop app (F0.23-60).
  function splitToolsHTML(){const items=(narrow()?'':`<button type="button" class="document-panel-item" data-document-action="split-columns">${icon('split-columns')}Split side by side</button><button type="button" class="document-panel-item" data-document-action="split-rows">${icon('split-rows')}Split top and bottom</button>`)+windowItemHTML();return items?`<section class="document-tool-group">${items}</section>`:'';}
  const windowItemHTML=()=>canOpenWindows()?`<button type="button" class="document-panel-item" data-document-action="new-window">${icon('new-window')}Open in new window</button>`:'';
  function setPaneMode(next) {
    const split = splitState(), section = document.querySelector(".document-pane");
    if (!split || !section || !paneEditor) return;
    setSplit({ ...split, mode: next });
    const tools=section.querySelector("[data-pane-tools]");if(tools){tools.innerHTML=icon(MODES.find(([key])=>key===next)?.[2]||"more");tools.title=`Second document tools — ${MODES.find(([key])=>key===next)?.[1]||next}`;}
    for (const button of section.querySelectorAll("[data-document-pane-mode]")) button.setAttribute("aria-pressed", String(button.dataset.documentPaneMode === next));
    if(section.dataset.documentType==='table')return;
    section.querySelector(".document-pane-formatting").hidden=next==='reading';
    const reading = section.querySelector(".document-reading");
    section.querySelector(".document-codemirror").hidden = next === "reading";
    reading.hidden = next !== "reading";
    if (next === "reading") {
      reading.innerHTML = `<div class="document-page document-prose">${paneRenderer.render(paneEditor.value())}</div>`;
      paneEditor.hydrate(reading);
    } else paneEditor.setMode(next);
  }
  // Phones and touch screens: tapping the open Documents tab again shows a tray above the bottom
  // bar with the document list and the document's views.
  function syncTray() {
    if (!selected()) return removeLayoutTray();
    const tray = document.createElement("template");
    tray.innerHTML = `<div class="view-layout-switcher" role="group" aria-label="Document view"><button type="button" data-list-toggle aria-label="Documents" title="Documents">${icon("folder")}<span>Documents</span></button><span class="tray-divider" role="separator"></span>${MODES.map(([key, label, glyph]) => `<button type="button" data-document-mode="${key}" aria-label="${label}" aria-pressed="${mode === key}" title="${label}">${icon(glyph)}<span>${label}</span></button>`).join("")}</div>`;
    mountLayoutTray(tray.content.firstElementChild, state.layoutTray === state.view);
  }
  // Re-sync after project-layout.js's toolbar reset, which removes any tray. Media query lists
  // report changes oldest first and this module loads later, so the width list made here fires
  // after project-layout.js's own; on tabBar, listeners run in the order they were added.
  // Desktop and iPad: the open documents' tabs take the title's place in the top bar, also after the
  // window grows from a phone's size or a short height.
  function placeTabs() {
    document.querySelector(".topbar .document-tabs")?.remove();
    if (current && state.view === "documents" && !narrow()) document.querySelector(".topbar .breadcrumb strong")?.insertAdjacentHTML("afterend", tabsHTML());
  }
  matchMedia("(max-width: 600px), (max-height: 500px)").addEventListener("change", ()=>{placeTabs();if(form?.isConnected)showPane();});
  const resyncTray = () => { if (state.view === "documents") syncTray(); };
  tabBar.addEventListener("change", resyncTray);
  matchMedia("(max-width: 600px)").addEventListener("change", resyncTray);
  function render() {
    // A refresh of the same open document (for example after a save's change
    // notice rebuilds the app) keeps its scroll position instead of jumping
    // to the top. Positions are recorded while scrolling, because a full
    // refresh has already replaced the old editor by the time this runs.
    const keep = scrolled?.id === state.selectedDocument ? scrolled : null;
    reset();
    const content = document.querySelector("#view-content");
    if (!state.selectedDocument) {
      const remembered = storage.get(listKey(), null);
      state.selectedDocument = all().find(d => d.id === remembered)?.id || all()[0]?.id || null;
    }
    const doc = selected();
    if (doc && !narrow() && !openTabs().includes(doc.id)) storage.set(tabsKey(), [...openTabs(), doc.id]);
    if (doc && storage.get(splitKey(), null)?.id === doc.id) setSplit(null);
    content.className = "content documents-content";
    if (!folders().some(f => f.id === explorer.active)) explorer.active = null;
    // The document list has a page of its own (list-panel.js); the workspace holds the editor only.
    const host = document.querySelector("#list-panel");
    if (host) {
      host.innerHTML = explorer.html({
        actions: `<button type="button" class="icon-button" data-document-action="create" aria-label="New document" title="New document">${icon("plus")}</button><button type="button" class="icon-button" data-document-action="new-folder" aria-label="New folder" title="New folder">${icon("folder")}</button><button type="button" class="icon-button" data-document-action="import" aria-label="Import Markdown" title="Import Markdown">${icon("upload")}</button><input type="file" id="document-import" accept=".md,.markdown,text/markdown,text/plain" multiple hidden>`,
      });
      host.setAttribute("aria-label", "Documents");
      host.dataset.kind = "documents";
    }
    syncTray();
    content.innerHTML = `<div class="documents-workspace" data-has-document="${!!doc}">
      <section class="document-editor" aria-label="Document content">${doc ? `
        <form id="document-form" data-document-width="${documentWidth}" data-document-type="${doc.document_type === "table" ? "table" : "markdown"}">
          <!-- One bar: formatting on the left, the document's own controls on the right. The name
               shows in the top bar; double-click its tab or use Document tools → Rename. -->
          <header class="document-heading">
            <div id="document-formatting" class="document-formatting task-rich-tools" role="toolbar" aria-label="Format document">${doc.document_type === "table" ? sheetFormatting(icon) : richToolbar(icon, { adapter: "document", alignment: null, modes: false, idPrefix: "document", extra: `<div class="selection-group" role="group" aria-label="Insert more"><button type="button" class="selection-action" data-document-action="insert" aria-label="Insert" title="Insert a table, code, callout or more">${icon("plus")}<span class="selection-action-label">Insert</span></button></div>` })}</div>
            <a class="document-obsidian-link" href="#" data-document-action="obsidian" hidden>Open in Obsidian</a>
            ${ctx.bookmarks.button("doc", state.project.id, doc.id)}
            <button type="button" class="icon-button" data-document-action="properties" aria-label="Properties" title="Properties" aria-haspopup="dialog" aria-expanded="false">${icon("settings")}</button>
            <button type="button" class="icon-button" data-document-action="focus" aria-label="Focus mode" title="Focus mode" aria-pressed="false" aria-controls="document-form">${icon("fullscreen")}</button>
            <button type="button" class="icon-button document-tools-button" data-document-action="tools" ${doc.document_type === "table" ? 'data-sheet-action="tools"' : ""} aria-label="Document tools" title="Document tools"><span class="document-mode-indicator" aria-hidden="true"></span><span class="document-tools-more" aria-hidden="true">${icon("more")}</span></button>
          </header>
          ${(() => { const cards = (state.tasks || []).filter((t) => (t.documents || []).includes(doc.id)); return cards.length ? `<div class="document-linked-cards"><span class="caption">Linked cards</span>${cards.map((t) => `<button type="button" class="button soft" data-action="task-open" data-id="${esc(t.id)}" title="Open ${esc(t.title)}">${typeIcon(icon, state.config, t.type)}<span class="task-relationship-key">${esc(t.key || t.id)}</span><span class="task-relationship-title">${esc(t.title)}</span></button>`).join("")}</div>` : ""; })()}
          <input type="hidden" name="title" value="${esc(doc.title)}">
          <div class="document-save-problem" data-document-save-problem hidden><span data-document-save role="status" aria-live="polite"></span><button type="button" class="button small" data-feature="recovery" data-document-recovery hidden>Review unsaved edits</button></div>
          <div class="document-writing">${doc.document_type === "table" ? sheetContent(icon) : '<div class="document-codemirror"></div><article class="document-reading" tabindex="0" aria-label="Document reading view" hidden></article>'}<textarea name="body" hidden>${esc(doc.body || "")}</textarea></div>
          <input type="file" id="document-attachment" accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.md,.csv,.zip" multiple hidden>
          <footer class="document-save"><span data-document-stats></span></footer>
        </form>` : `<div class="empty document-empty">${icon("file")}<h2>${state.selectedDocument ? "Document not available" : "A home for your project notes"}</h2><p>${state.selectedDocument ? "Choose another document from the explorer." : "Write briefs, meeting notes and reference documents."}</p><button type="button" class="button soft" data-document-action="create">${icon("plus")}New document</button><button type="button" class="button document-empty-browse" data-list-toggle>${icon("documents")}Browse documents</button></div>`}
      </section></div>`;
    document.querySelector(".topbar .document-tabs")?.remove();
    if (!doc) { focusProject = null; return; }
    current = doc;
    placeTabs();
    project = state.project.id;
    seen = doc.body || "";
    form = document.querySelector("#document-form");
    syncFocus();
    renderer = rendererFor(doc.id);
    const tableURL = endpoint(project, doc.id), tableProject = project;
    let workbook = null; // The workbook that the grid showed before an edit.
    editor = doc.document_type === "table" ? createDocumentSheet({
      form, record: doc, icon, esc, colorPicker: ctx.colorPicker, panels, storage, toast, toolsExtras:splitToolsHTML, toolsViews: viewsGroup,
      async load() {
        const latest = doc.table ? doc : await api(tableURL);
        const pending = sync.entries.get(tableURL)?.local;
        const table = pending?.table || latest.table;
        if (current?.id === doc.id && project === tableProject) {
          current = { ...latest, ...pending, table };
          state.documents = all().map(record => record.id === doc.id ? current : record);
        }
        return workbook = table;
      },
      onChange(table) {
        const base = all().find(record => record.id === doc.id) || current;
        current = { ...base, table };
        state.documents = all().map(record => record.id === doc.id ? current : record);
        void sync.enqueue(tableURL, ...tableEdit(base, table, workbook));
        workbook = table;
        syncChanged();
      },
    }) : markdownDocumentEditor({
      tableLayouts: { save: saveTableLayout }, icon, panel: showPanel, toast, colorPicker: ctx.colorPicker,
      parent: form.querySelector(".document-codemirror"), text: doc.body || "",
      mode, renderer, documents: all, hidden: state.project.personal ? ["card"] : [], cards: () => (state.tasks || []).filter((t) => !t.archived), taskQueries: renderTaskQueries,
      onChange(value, changes) {
        form.elements.body.value = value;
        updateStats(changes);
        form.elements.body.dispatchEvent(new Event("input", { bubbles: true }));
      },
      onError: message => toast(message, true), onLink: followLink, onComment: id => openThread(id), onSketch: file => sketch(file),
      onInsert(command) {
        if (command === "table") insertTablePanel(form.querySelector('[data-document-action="insert"]'));
        if (command === "embed") embedPanel(form.querySelector('[data-document-action="insert"]'));
        if (command === "attach") form.querySelector("#document-attachment").click();
        if (command === "card") makeCard().catch((error) => toast(error.message, true));
        if (command === "comment") commentOnText();
        if (command === "sketch") sketch();
      },
    });
    if (pendingCaret?.id === doc.id) { editor.jump(pendingCaret.at); pendingCaret = null; }
    refreshComments();
    if (state.project.personal) loadEverywhere().catch(error => toast(error.message, true));
    readingSearch = doc.document_type !== "table" ? documentReadingSearch({ form, content: form.querySelector(".document-reading"), icon }) : null;
    if (doc.document_type === "table") {
      form.addEventListener("submit", event => { event.preventDefault(); editor.flush(); });
      form.addEventListener("input", changed);
      // Ctrl/⌘ E switches Source and Live preview, as in a document.
      form.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "e") { e.preventDefault(); setMode(mode === "source" ? "live" : "source"); } });
      setMode(mode, false); updateObsidianLink(); syncChanged(); syncTopbarTitle(state); showPane(); return;
    }
    formatScroll=installToolbarScroll(form.querySelector(".document-formatting .rich-toolbar-shell"));
    form.addEventListener("input", changed);
    form.addEventListener("submit", e => { e.preventDefault(); editor.flush(); });
    // Escape closes an open formatting menu first, back on its button.
    const closeFormatMenu = () => {
      const menu = form.querySelector(".document-formatting details[open]");
      if (!menu) return false;
      menu.open = false; floatMenuPanel(menu);
      menu.querySelector(":scope > summary").focus({ preventScroll: true });
      return true;
    };
    form.addEventListener("keydown", e => {
      if (mode === "reading" && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault(); e.stopPropagation(); closePanel(); readingSearch.open(); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault(); editor.flush();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e") {
        e.preventDefault(); setMode(mode === "source" ? "live" : "source");
      }
      if (e.key === "Escape" && (closeFormatMenu() || readingSearch.close(true) || editor.escape())) {
        e.preventDefault(); e.stopPropagation();
      }
    });
    form.addEventListener("dragover", event => {
      if ([...(event.dataTransfer?.types || [])].includes("Files")) { event.preventDefault(); form.classList.add("document-drag-over"); }
    });
    form.addEventListener("dragleave", event => { if (!form.contains(event.relatedTarget)) form.classList.remove("document-drag-over"); });
    form.addEventListener("drop", event => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault(); event.stopPropagation(); form.classList.remove("document-drag-over");
      void attachFiles([...event.dataTransfer.files]);
    });
    setMode(mode, false); updateStats(); updateObsidianLink(); syncTopbarTitle(state); showPane();
    if (keep?.id === doc.id) {
      const restore = () => { for (const [selector, top] of Object.entries(keep.scroll)) { const el = form?.querySelector(selector); if (el && top) el.scrollTop = top; } };
      restore();
      requestAnimationFrame(restore);
    } else scrolled = { id: doc.id, scroll: {} };
    form.addEventListener("scroll", event => {
      const selector = [".cm-scroller", ".document-reading"].find(s => event.target.matches?.(s));
      if (!selector) return;
      if (scrolled?.id !== doc.id) scrolled = { id: doc.id, scroll: {} };
      scrolled.scroll[selector] = event.target.scrollTop;
    }, true);
    syncChanged();
  }
  // Open from another view (a linked card): remember the choice, then switch views.
  function openDocument(id) {
    if (state.view === "documents" && document.querySelector(".documents-workspace")) return open(id);
    swapPane(id);
    storage.set(listKey(), id);
    state.selectedDocument = id;
    state.documentExplorerOpen = false;
    ctx.openView("documents");
  }
  function open(id) {
    swapPane(id);
    reset();
    state.selectedDocument = id;
    explorer.active = all().find(d => d.id === id)?.folder || null;
    state.documentExplorerOpen = false;
    storage.set(listKey(), id);
    renderView();
  }
  // `caret` places the caret in the new document (a template's {{cursor}}) instead of asking for a name.
  async function create(title = "Untitled document", body = "", { folder = explorer.active, caret, type = "markdown" } = {}) {
    const pid = state.project.id;
    const record = await api(endpoint(pid), { method: "POST", body: { title, body, folder, document_type: type } });
    if (state.project?.id !== pid) return;
    state.documents = [...all(), record];
    state.documentSearch = "";
    if (caret !== undefined) pendingCaret = { id: record.id, at: caret ?? body.length };
    if (caret === undefined) {
      openDocument(record.id);
      if (state.view === "documents") renamePanel(form.querySelector('[data-document-action="tools"]'), current, true);
    } else if (state.view === "documents" && document.querySelector(".documents-workspace")) open(record.id);
    else {
      storage.set(listKey(), record.id);
      state.selectedDocument = record.id;
    }
    return record;
  }
  document.addEventListener("click", async event => {
    const branch = event.target.closest("[data-outline-toggle]");
    if (branch && panels.element?.contains(branch)) {
      const children = panels.element.querySelector(`#${CSS.escape(branch.getAttribute("aria-controls"))}`);
      children.hidden = !children.hidden;
      branch.setAttribute("aria-expanded", String(!children.hidden));
      return;
    }
    const item = event.target.closest("[data-document-open]");
    // Works from any view (the phone drawer lists documents everywhere).
    if (item) { openDocument(item.dataset.documentOpen); return; }
    const tab = event.target.closest("[data-document-tab]");
    // The first click may have opened an inactive file and replaced its tab. The native click
    // count still reaches two, even when that replacement prevents a dblclick on the old button.
    if (tab) { if (event.detail === 2) renameTab(tab); else openTab(tab.dataset.documentTab); return; }
    const paneMode = event.target.closest("[data-document-pane-mode]");
    if (paneMode) { closePanel();setPaneMode(paneMode.dataset.documentPaneMode); return; }
    const viewButton = event.target.closest("button[data-document-mode]");
    if (viewButton && form) { closePanel(); setMode(viewButton.dataset.documentMode); return; }
    for (const menu of document.querySelectorAll(".document-formatting details[open]"))
      if (!menu.contains(event.target)) { menu.open = false; floatMenuPanel(menu); }
    const formatButton = event.target.closest("[data-document-format]");
    if (formatButton && editor) {
      closePanel();
      const second=formatButton.closest('.document-pane');
      if(second){if(splitState()?.mode==='reading')setPaneMode('live');paneEditor?.format(formatButton.dataset.documentFormat);}
      else{if (mode === "reading") setMode("live", false);editor.format(formatButton.dataset.documentFormat);}
      const menu = formatButton.closest("details.selection-menu");
      if (menu) { menu.open = false; floatMenuPanel(menu); }
      return;
    }
    const jump = event.target.closest("[data-document-jump]");
    if (jump && editor) { closePanel(); setMode("live", false); editor.jump(Number(jump.dataset.documentJump)); return; }
    const drawing = event.target.closest("#document-form .document-reading img[data-document-sketch]");
    if (drawing && editor) { sketch(drawing.dataset.documentSketch); return; }
    const link = event.target.closest(".document-reading [data-document-ref]");
    if (link && editor) { event.preventDefault(); followLink(link.dataset.documentRef); return; }
    const anchor = event.target.closest('.document-reading a[href^="#"]');
    if (anchor && anchor.hash) {
      event.preventDefault();
      const id = decodeURIComponent(anchor.hash.slice(1));
      const root = anchor.closest(".document-reading");
      const target = root.querySelector(`[id="${CSS.escape(id)}"]`) || [...root.querySelectorAll(".document-reading h1,.document-reading h2,.document-reading h3,.document-reading h4,.document-reading h5,.document-reading h6")].find(h => h.textContent.toLocaleLowerCase() === id.replaceAll("-", " ").toLocaleLowerCase());
      target?.scrollIntoView({ block: "start" }); return;
    }
    const button = event.target.closest("[data-document-action]");
    if (!button) return;
    const action = button.dataset.documentAction;
    event.preventDefault();
    try {
      if (action === "new-folder") explorer.panel(button);
      // Phones open these from Document tools (F0.21-87): Properties then opens beside its ⋯.
      else if (action === "properties") propertiesPanel(button.matches(".document-panel-item") ? form.querySelector('[data-document-action="tools"]') : button);
      else if (action === "focus") setFocus(!inFocus());
      else if (action === "new-window") { closePanel(); openItemWindow("document", state.project.id, state.selectedDocument); }
      else if (action === "width") setDocumentWidth(documentWidth === "full" ? "page" : "full");
      else if (action === "move") movePanel(button);
      else if (action === "versions") await versionsPanel(form.querySelector('[data-document-action="tools"]'));
      else if (action === "obsidian") {
        // The hidden link in the bar holds the document's Obsidian address (updateObsidianLink).
        const link = form.querySelector('.document-heading [data-document-action="obsidian"]');
        if (link.dataset.configured !== "true") { obsidianSettings(button); return; }
        editor.flush();
        const pid = project, id = current.id, url = endpoint(pid, id);
        const entry = sync.entries.get(url);
        if (entry) await sync.run(entry);
        if (sync.entries.has(url)) throw Error("This document is not saved yet. Save it before you open it in Obsidian.");
        if (project === pid && current?.id === id) window.location.href = link.href;
      } else if (action === "obsidian-settings") obsidianSettings(button);
      else if (action === "find") {
        closePanel();
        if (mode === "reading") readingSearch.open();
        else editor.find();
      }
      else if (action === "outline") {
        const headings = documentOutline(editor.value());
        const tree = (items) => `<ul>${items.map(h => `<li><div class="document-outline-row">${h.children.length ? `<button type="button" class="icon-button" data-outline-toggle aria-label="Show or hide ${esc(h.title)} headings" aria-expanded="true" aria-controls="document-outline-${h.from}">${icon("chevron")}</button>` : '<span class="document-outline-spacer" aria-hidden="true"></span>'}<button type="button" class="document-panel-item" data-document-jump="${h.from}">${esc(h.title)}</button></div>${h.children.length ? `<div id="document-outline-${h.from}">${tree(h.children)}</div>` : ""}</li>`).join("")}</ul>`;
        showPanel(button, "Outline", `<nav class="document-outline" aria-label="Document headings">${headings.length ? tree(headings) : "<p>Add headings to navigate this document.</p>"}</nav>`, 400);
      } else if (action === "tools") {
        const group = (name, items) => `<section class="document-tool-group" aria-label="${name}">${items}</section>`;
        const item = (name, glyph, label, extra = "") => `<button type="button" class="document-panel-item" data-document-action="${name}" ${extra}>${icon(glyph)}${label}</button>`;
        showPanel(button, "Document tools", [
          viewsGroup(),
          group("Layout", `${narrow() ? item("focus", "fullscreen", "Focus mode") : item("split-columns", "split-columns", "Split side by side", `aria-pressed="${splitState()?.direction === "columns"}"`) + item("split-rows", "split-rows", "Split top and bottom", `aria-pressed="${splitState()?.direction === "rows"}"`)}${item("width", "width-full", documentWidth === "full" ? "Use page width" : "Use full width", `aria-pressed="${documentWidth === "full"}"`)}${item("outline", "tree", "Document outline")}${windowItemHTML()}`),
          group("Edit", `<button type="button" class="document-panel-item" data-document-format="undo">${icon("undo")}Undo</button><button type="button" class="document-panel-item" data-document-format="redo">${icon("redo")}Redo</button>${item("find", "search", "Find in document")}`),
          group("Document", (narrow() ? item("properties", "settings", "Properties") : "") + item("rename", "pencil", "Rename") + item("move", "folder", "Move to folder")),
          group("History and links", item("versions", "clock", "Page versions") + item("links", "link", "Backlinks and mentions") + item("comments", "comment", "Comments")),
          group("Files", item("export", "download", "Export Markdown") + item("obsidian", "external", "Open in Obsidian") + item("obsidian-settings", "settings", "Obsidian settings")),
          group("Delete", `<button type="button" class="document-panel-item danger" data-document-action="confirm-delete">${icon("trash")}Delete document</button>`),
          // Phones and iPad show the word count here instead of the chip over the text.
          `<p class="document-tool-stats">${esc(form.querySelector("[data-document-stats]").textContent)}</p>`,
        ].join(""), 280, { menu: true });
      } else if (action === "links") {
        const unlinked = unlinkedMentions(all(), current.title, current.id);
        const backlinks = all().filter(d => d.id !== current.id && [...(d.body || "").matchAll(/\[\[([^\]\n]+)\]\]|\[[^\]]*\]\(([^)\s]+)\)/g)].some(m => resolveDocument(m[1] || linkPath(m[2]), all(), state.tasks)?.id === current.id));
        showPanel(button, "Backlinks and mentions", `<h3>Backlinks (${backlinks.length})</h3>${backlinks.map(d => `<button type="button" class="document-panel-item" data-document-open="${esc(d.id)}">${icon("file")}${esc(d.title)}</button>`).join("") || "<p>No documents link here yet.</p>"}<h3>Unlinked mentions (${unlinked.length})</h3>${unlinked.map(({ document: d, mentions }) => `<div class="document-mention-row"><button type="button" class="document-panel-item" data-document-open="${esc(d.id)}" title="${mentions.length} mention${mentions.length === 1 ? "" : "s"}">${icon("file")}<span>${esc(d.title)}<span class="field-hint document-mention-context">${esc(mentionContext(d.body || "", mentions[0]))}</span></span></button><button type="button" class="button small" data-document-action="link-mentions" data-document-id="${esc(d.id)}" aria-label="Link mentions in ${esc(d.title)}">Link</button></div>`).join("") || "<p>No other document names this one without a link.</p>"}`);
      } else if (action === "comments") {
        const threads = threadsNow();
        showPanel(button, "Comments", threads.map(t => `<button type="button" class="document-panel-item" data-document-action="comment-open" data-comment-id="${esc(t.id)}">${icon("comment")}<span>${esc(t.root.anchor.quote.slice(0, 80))}<span class="field-hint document-mention-context">${t.range ? "" : "Detached · "}${t.comments.length} comment${t.comments.length === 1 ? "" : "s"}</span></span></button>`).join("") || "<p>No comments yet. Select text, then Insert → Comment on text.</p>");
      } else if (action === "close-tab") closeTab(button.dataset.documentId);
      else if (action === "split-columns" || action === "split-rows") {
        closePanel();
        const id = splitState()?.id || openTabs().filter(t => t !== current.id).at(-1) || all().find(d => d.id !== current.id)?.id;
        if (!id) toast("Create another document to show it beside this one.", true);
        else {
          setSplit({ id, mode: splitState()?.mode || "live", direction: action === "split-rows" ? "rows" : "columns" });
          showPane();
          document.querySelector("[data-document-pane-select]")?.focus({ preventScroll: true });
        }
      } else if (action === "split-swap") {
        const id = splitState()?.id;
        if (id) { open(id); document.querySelector('[data-document-action="split-swap"]')?.focus(); }
      } else if (action === "split-close-first") {
        const id=splitState()?.id;setSplit(null);if(id)open(id);
      } else if (action === "split-close") {
        setSplit(null); showPane();
        form.querySelector('[data-document-action="tools"]').focus();
      } else if (action === "rename") {
        renamePanel(form.querySelector('[data-document-action="tools"]'));
      } else if (action === "confirm-delete") {
        showPanel(button, "Delete document", '<p>Move this document to Trash? It stays there for 30 days.</p><button type="button" class="button danger" data-document-action="delete">Move to Trash</button>');
      } else if (action === "insert") {
        const categories = panelCategories(state.project.personal ? ["card"] : []);
        showPanel(button, "Insert", `<div class="document-insert-options">${categories.map(([title, items]) => `<section aria-label="${title}">${items.map(([key,label,glyph]) => `<button type="button" class="document-panel-item" ${["attach", "card", "comment", "sketch", "embed"].includes(key) ? `data-document-action="${key}"` : `data-document-format="${key}"`}>${icon(glyph)}${label}</button>`).join("")}</section>`).join("")}</div>`, 280, { menu: true });

      } else if (action === "embed") { embedPanel(button); }
      else if (action === "attach") { closePanel(); form.querySelector("#document-attachment").click(); }
      else if (action === "card") { closePanel(); await makeCard(); }
      else if (action === "comment") { closePanel(); commentOnText(); }
      else if (action === "sketch") { closePanel(); sketch(); }
      else if (action === "comment-open") { closePanel(); openThread(button.dataset.commentId); }
      else if (action === "link-mentions") {
        // Turns every plain mention of this document in the other one into a link, saved
        // against that document's latest version.
        const id = button.dataset.documentId, pid = project, self = current;
        if (id && id !== self.id) {
          await flushDocument(id);
          const url = endpoint(pid, id), latest = await api(url);
          const body = linkMentions(latest.body || "", plainMentions(latest.body || "", self.title), documentReference(self));
          const record = await api(url, { method: "PATCH", body: { revision: latest.revision, body } });
          if (state.project?.id === pid) {
            state.documents = all().map(d => d.id === id ? record : d);
            // The second pane shows the links at once: its old text would send the next key to review.
            // Not while a save of that pane waits: its text stays, and the queue joins or asks.
            if (splitState()?.id === id && !sync.entries.has(url)) showPane();
          }
          closePanel(true);
          toast(`Linked the mentions in ${record.title}.`);
        }
      }
      else if (action === "create") {
        button.disabled = true;
        await create();
      } else if (action === "import") document.querySelector("#document-import").click();
      else if (action === "export") {
        editor?.flush();
        if (selected()) download(selected());
      } else if (action === "delete") {
        editor?.flush();
        // From a list row's menu, the document may not be the open one.
        const record = button.dataset.documentId ? all().find(d => d.id === button.dataset.documentId) : selected(), pid = state.project.id;
        if (!record) throw new Error("This document is no longer in the project.");
        const url = endpoint(pid, record.id), entry = sync.entries.get(url);
        button.disabled = true;
        if (entry) await sync.run(entry);
        if (sync.entries.has(url)) throw new Error("This document is not saved yet. Save it before you move it to Trash.");
        const revision = all().find(d => d.id === record.id)?.revision;
        await api(url, { method: "DELETE", body: { revision } });
        if (state.project?.id !== pid) return;
        if (record.id !== state.selectedDocument) {
          state.documents = all().filter(d => d.id !== record.id);
          closePanel(); updateExplorer(); updateTabs(); showPane();
          toast("Document moved to Trash.");
          return;
        }
        reset();
        state.documents = all().filter(d => d.id !== record.id);
        state.selectedDocument = null;
        storage.set(listKey(), null);
        renderView();
        toast("Document moved to Trash.");
      }
    } catch (error) { toast(error.message, true); }
    finally { if (button.isConnected) button.disabled = false; }
  });
  // The style menu lives inside the scrolling toolbar; open it in the top layer.
  document.addEventListener("toggle", (event) => {
    const menu = event.target;
    if (menu instanceof HTMLDetailsElement && menu.closest(".document-formatting")) floatMenuPanel(menu, { width: 200, maxHeight: 320 });
  }, true);
  document.addEventListener("change", async event => {
    if (event.target.matches("[data-document-format-select]")) {
      if (event.target.value) (event.target.closest(".document-pane")?paneEditor:editor)?.format(event.target.value);
      event.target.value = ""; return;
    }
    if (event.target.id === "document-attachment") {
      const files = [...event.target.files]; event.target.value = "";
      await attachFiles(files); return;
    }
    if (event.target.id !== "document-import") return;
    const files = [...event.target.files], pid = state.project.id;
    try {
      for (const file of files) {
        if (state.project?.id !== pid) break;
        if (!/\.(md|markdown)$/i.test(file.name) || file.size > DOCUMENT_CHARACTERS * 4)
          throw new Error(`Choose Markdown files up to ${DOCUMENT_CHARACTERS.toLocaleString('en-GB')} characters.`);
        const text = await file.text();
        if (text.length > DOCUMENT_CHARACTERS) throw new Error(`${file.name} is longer than ${DOCUMENT_CHARACTERS.toLocaleString('en-GB')} characters.`);
        await create(file.name.replace(/\.(md|markdown)$/i, "").slice(0, 300) || "Imported document", text);
      }
    } catch (error) { toast(error.message, true); }
    finally { event.target.value = ""; }
  });
  async function attachFiles(files) {
    const host = form, pid = project, docEditor = editor;
    try {
      for (const file of files) {
        if (form !== host || project !== pid) break;
        if (!/\.(png|jpe?g|gif|webp|pdf|txt|md|csv|zip)$/i.test(file.name) || file.size > 10000000)
          throw Error("Choose an image, PDF, text, Markdown, CSV or ZIP file under 10 MB.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let n = 0; n < bytes.length; n += 8192) binary += String.fromCharCode(...bytes.subarray(n, n + 8192));
        const result = await api(`/projects/${pid}/attachments`, { method: "POST", body: { name: file.name, data: btoa(binary) } });
        if (form !== host || project !== pid) break;
        const label = file.name.replace(/[\r\n]/g, " ").replace(/[\\[\]]/g, "\\$&");
        const prefix = /\.(png|jpe?g|gif|webp)$/i.test(file.name) ? "!" : "";
        if (mode === "reading") setMode("live", false);
        docEditor.insert(`${prefix}[${label}](../${result.path})\n`);
      }
    } catch (error) { toast(error.message, true); }
  }
  window.addEventListener("beforeunload", event => {
    editor?.flush();paneEditor?.flush();
    if (form && sync.storageError && sync.entries.size) {
      event.preventDefault(); event.returnValue = "";
    }
  });
  // An iPhone does not always give `beforeunload` to a page that goes away.
  window.addEventListener("pagehide", () => { editor?.flush(); paneEditor?.flush(); });
  // Search's Alt+Enter: text at the open document's caret; false when no document is open.
  function insertText(text) {
    if (!editor || !form?.isConnected) return false;
    return editor.insert(text) !== false; // a spreadsheet in Reading refuses
  }
  return { render, reset, syncChanged, create, openDocument, templatePanel, today, insertText };
}
