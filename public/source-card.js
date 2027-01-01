// The details of a thing that Pencils shows and nobody can change here: an event of a calendar (F0.24-61), or an issue of
// Jira (F0.24-63). It is no note, so it has no editor: its panel gives a link to the program that it comes from.
import { anchoredPanel } from "./anchored-panel.js";
import { readOnlyCard } from "./source-model.js";

export const detailsHTML = ({ esc, icon }, lines, text, url, name) => `<div class="source-details">${lines.filter(Boolean).map((line) => `<p>${esc(line)}</p>`).join("")}${text ? `<p class="source-text">${esc(text)}</p>` : ""}${/^https?:/i.test(url || "") ? `<a class="button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon("external")}${name}</a>` : ""}</div>`;
// True if the card has no editor: the panel with its details is then open.
export function sourceCard(ctx) {
  const { state, label } = ctx, panel = anchoredPanel(ctx);
  return (card) => {
    if (!readOnlyCard(card)) return false;
    const { key, status, url } = card.source, day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const well = state.wells?.find((one) => one.id === card.project)?.title || "";
    const opener = [document.activeElement, ...document.querySelectorAll('[data-action="task-open"]')].find((el) => el?.dataset.id === card.id && el.getClientRects().length);
    panel.show(opener || document.querySelector("#view-toolbar"), card.title, detailsHTML(ctx, [
      `${key} · ${status}`, `${label(card.type)}${card.priority === "none" ? "" : ` · ${label(card.priority)} priority`}`, card.assignee || "Unassigned",
      card.due && `Due ${day(card.due)}`, card.tags.map((tag) => `#${tag}`).join(" "), `${well} (Jira, read-only)`], card.body, url, "Open in Jira"));
    return true;
  };
}
