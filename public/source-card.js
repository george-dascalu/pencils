// The details of a thing that Pencils shows and nobody can change here: an event of a calendar (F0.24-61), an issue of Jira
// (F0.24-63) or a note of Obsidian (F0.24-64). It has no editor: its panel gives a link to the program that it comes from.
import { anchoredPanel } from "./anchored-panel.js";
import { readOnlyCard } from "./source-model.js";

export const detailsHTML = ({ esc, icon }, lines, text, url, name) => `<div class="source-details">${lines.filter(Boolean).map((line) => `<p>${esc(line)}</p>`).join("")}${text ? `<p class="source-text">${esc(text)}</p>` : ""}${/^(https?|obsidian):/i.test(url || "") ? `<a class="button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon("external")}${name}</a>` : ""}</div>`;
// True if the card has no editor: the panel with its details is then open. In Obsidian, a note opens as itself.
export function sourceCard(ctx) {
  const { state, label } = ctx, panel = anchoredPanel(ctx);
  return (card) => {
    const note = card?.source?.provider === "note";
    if (!readOnlyCard(card) || (note && window.pencilsHost)) return false;
    const { key, status, url } = card.source, day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const well = state.wells?.find((one) => one.id === card.project)?.title || "";
    const opener = [document.activeElement, ...document.querySelectorAll('[data-action="task-open"]')].find((el) => el?.dataset.id === card.id && el.getClientRects().length);
    panel.show(opener || document.querySelector("#view-toolbar"), card.title, detailsHTML(ctx, [
      [key, status].filter(Boolean).join(" · "), [!note && label(card.type), card.priority !== "none" && `${label(card.priority)} priority`].filter(Boolean).join(" · "), card.assignee || (!note && "Unassigned"),
      card.start && `Starts ${day(card.start)}`, card.due && `Due ${day(card.due)}`, card.tags.map((tag) => `#${tag}`).join(" "), `${well} (${note ? "Obsidian" : "Jira"}, read-only)`], card.body, url, note ? "Open in Obsidian" : "Open in Jira"));
    return true;
  };
}
