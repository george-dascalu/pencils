// The details of a thing that comes from another program: an event of a calendar (F0.24-61), an issue of Jira (F0.24-63) or a
// note of Obsidian (F0.24-64). It has no editor: its panel gives a link to that program. An issue that a person can change
// has a choice of the next steps of its workflow (F0.24-65).
import { anchoredPanel } from "./anchored-panel.js";
import { readOnlyCard } from "./source-model.js";

export const detailsHTML = ({ esc, icon }, lines, text, url, name, more = "") => `<div class="source-details">${lines.filter(Boolean).map((line) => `<p>${esc(line)}</p>`).join("")}${more}${text ? `<p class="source-text">${esc(text)}</p>` : ""}${/^(https?|obsidian):/i.test(url || "") ? `<a class="button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon("external")}${name}</a>` : ""}</div>`;
// True if the card has no editor: the panel with its details is then open. In Obsidian, a note opens as itself.
export function sourceCard(ctx) {
  const { state, label } = ctx, panel = anchoredPanel(ctx);
  async function steps(card) {
    const box = document.querySelector("[data-source-steps]"), url = ctx.route("tasks", card.id);
    try {
      const { steps: next, revision } = await ctx.api(url);
      if (!box.isConnected) return;
      box.innerHTML = next.length ? `<label class="field">New status<select><option value="">${ctx.esc(card.source.status)}</option>${next.map(({ id, name }) => `<option value="${ctx.esc(id)}">${ctx.esc(name)}</option>`).join("")}</select></label>` : "<p>Jira has no next step for you.</p>";
      box.querySelector("select")?.addEventListener("change", async ({ target }) => {
        if (!target.value) return;
        target.disabled = true;
        try {
          const saved = await ctx.api(url, { method: "PATCH", body: { step: target.value, revision } });
          panel.close(true);
          ctx.toast(`${card.key} has the status ${saved.source.status} now.`);
        } catch (error) { ctx.toast(error.message, true); panel.close(true); }
        await ctx.refresh();
      });
    } catch (error) { if (box.isConnected) box.innerHTML = `<p>${ctx.esc(error.message)}</p>`; }
  }
  return (card) => {
    const note = card?.source?.provider === "note";
    if (!readOnlyCard(card) || (note && window.pencilsHost)) return false;
    const { key, status, url, fields: can = [] } = card.source, day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const dataSource = state.data_sources?.find((one) => one.id === card.project)?.title || "";
    const opener = [document.activeElement, ...document.querySelectorAll('[data-action="task-open"]')].find((el) => el?.dataset.id === card.id && el.getClientRects().length);
    panel.show(opener || document.querySelector("#view-toolbar"), card.title, detailsHTML(ctx, [
      [key, status].filter(Boolean).join(" · "), [!note && label(card.type), card.priority !== "none" && `${label(card.priority)} priority`].filter(Boolean).join(" · "), card.assignee || (!note && "Unassigned"),
      card.start && `Starts ${day(card.start)}`, card.due && `Due ${day(card.due)}`, "due" in card.source && `These dates are your plan. Jira has ${card.source.due ? `the due date ${day(card.source.due)}` : "no due date"}.`, card.tags.map((tag) => `#${tag}`).join(" "), `${dataSource} (${note ? "Obsidian" : "Jira"}${can.includes("status") ? "" : ", read-only"})`], card.body, url, note ? "Open in Obsidian" : "Open in Jira", !note && can.includes("status") ? '<div data-source-steps><p>Pencils asks Jira for the next steps…</p></div>' : ""));
    if (document.querySelector("[data-source-steps]")) void steps(card);
    return true;
  };
}
