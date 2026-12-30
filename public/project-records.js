// Settings → Trash and Audit log (owner requests T92 and T93, 1 November 2026): the project's
// deleted cards, documents and boards, restored within 30 days, and who created, changed, deleted
// or restored which of them over the last 365 days.
import { formatDay, formatDateTime, formatDayTitle, formatTime } from "./format-date.js";

const glyphs = { card: "task", task: "task", document: "documents", board: "board", link: "calendar" };
const names = { card: "card", task: "card", document: "document", board: "board", link: "link" };
const localDay = (time) => new Date(time).toLocaleDateString("en-CA");

export function projectRecords({ api, esc, icon, state, refresh, toast }) {
  const base = () => `/projects/${state.project.id}`;
  const title = (item, id) => `${item.title ? esc(item.title) : "Untitled"}${id ? ` <span class="task-id">${esc(id)}</span>` : ""}`;
  const kindName = (kind) => names[kind][0].toUpperCase() + names[kind].slice(1);

  async function trash(host, valid) {
    const { items } = await api(`${base()}/trash`);
    if (!valid()) return;
    host.innerHTML = `<div class="settings-page-body">${items.length ? `<ul class="settings-record-list" aria-label="Deleted items">${items.map((item) => `<li class="settings-action-row"><div><h3>${icon(glyphs[item.kind])}${title(item, item.task_key)}</h3><p>${kindName(item.kind)} · deleted ${esc(formatDateTime(item.deleted))} · deleted for good on ${esc(formatDay(localDay(item.expires)))}</p></div><button type="button" class="button small" data-trash-restore="${esc(item.key)}" aria-label="Restore ${esc(item.title || names[item.kind])}">Restore</button></li>`).join("")}</ul>` : "<p>Trash is empty. Deleted cards, documents and boards wait here for 30 days.</p>"}</div>`;
    host.onclick = async (event) => {
      const button = event.target.closest("[data-trash-restore]");
      if (!button) return;
      button.disabled = true;
      try {
        await api(`${base()}/trash`, { method: "POST", body: { key: button.dataset.trashRestore } });
        toast(`${button.getAttribute("aria-label").replace(/^Restore /, "")} restored.`);
        await refresh(false);
        await trash(host, valid);
      } catch (error) {
        button.disabled = false;
        toast(error.message, true);
      }
    };
  }

  // A field name as people say it, for the audit log.
  const field = (name, kind) => ({ body: kind === "card" ? "description" : "text", due: "due date", start: "start date", recurrence: "repeat", fields: "custom fields", title: "name", undo: "undo" })[name] || name;
  const row = (entry) => `<li class="audit-row" data-kind="${esc(entry.kind)}"><time datetime="${esc(new Date(entry.at).toISOString())}">${esc(formatTime(entry.at))}</time>${icon(glyphs[entry.kind])}<span>${esc(entry.user)} ${esc(entry.action)} ${esc(names[entry.kind] || entry.kind)} <strong>${title(entry, entry.key)}</strong>${entry.fields?.length ? ` <small>${esc(entry.fields.map((name) => field(name, entry.kind)).join(", "))}</small>` : ""}</span></li>`;

  async function audit(host, valid) {
    let entries = (await api(`${base()}/audit`)).entries;
    if (!valid()) return;
    host.innerHTML = `<div class="settings-page-body"><div class="settings-record-filters"><input type="search" class="settings-filter" data-audit-search data-settings-staging placeholder="Find an item or a person" aria-label="Find an item or a person" autocomplete="off"><select data-audit-kind data-settings-staging aria-label="Items to show"><option value="">All items</option><option value="card">Cards</option><option value="document">Documents</option><option value="board">Boards</option></select></div><div data-audit-days></div><p class="field-hint" data-audit-empty hidden></p><button type="button" class="button setting-add" data-audit-more hidden>Show older changes</button></div>`;
    const list = host.querySelector("[data-audit-days]"), empty = host.querySelector("[data-audit-empty]"), kind = host.querySelector("[data-audit-kind]"), search = host.querySelector("[data-audit-search]"), more = host.querySelector("[data-audit-more]");
    const show = () => {
      const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = entries.filter((e) => (!kind.value || e.kind === kind.value) && words.every((w) => `${e.user} ${e.title} ${e.key || ""}`.toLowerCase().includes(w)));
      // The entries come newest first, so those of one day are together.
      const days = new Map();
      for (const entry of shown) {
        const day = formatDayTitle(entry.at);
        days.set(day, [...(days.get(day) || []), entry]);
      }
      list.innerHTML = [...days].map(([day, changes]) => `<section class="setting-group"><h3>${esc(day)}</h3><ol class="settings-record-list" aria-label="Changes: ${esc(day)}">${changes.map(row).join("")}</ol></section>`).join("");
      empty.hidden = !!shown.length;
      empty.textContent = !entries.length ? "No changes yet." : words.length ? "No change has this text." : "No changes of this kind.";
    };
    kind.onchange = show;
    search.oninput = show;
    more.hidden = entries.length < 200;
    more.onclick = async () => {
      const older = (await api(`${base()}/audit?before=${entries.at(-1).at}`)).entries;
      entries = [...entries, ...older];
      more.hidden = older.length < 200;
      show();
    };
    show();
  }

  return { trash, audit };
}
