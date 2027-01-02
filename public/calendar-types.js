// The row of card types above the days (owner choice, F0.25-30): the icon and the name of each type, and its cards in the period.
// A press hides a type in each layout, and in the list of cards with no date. The choice is for this visit only, because a card
// that is not there after a reload is a riddle. Trackers and other calendars have the Data sources menu.
import { fieldOn } from "./card-fields.js";
import { typeIcon } from "./task-types.js";
import { isTracker } from "./tracker-model.js";

export function calendarTypes(ctx) {
  const { state, esc, icon, label, renderView } = ctx, off = new Map(); // each hidden type, with the time of the newest card of then
  let project = null, cards = [], names = [];
  const says = (type, count) => `${label(type)}, ${count} ${count === 1 ? "card" : "cards"}`;
  const counter = (inPeriod) => { const shown = inPeriod(cards); return (type) => shown.filter((t) => t.type === type).length; };
  document.addEventListener("click", (e) => {
    const type = e.target.closest("[data-calendar-type]")?.dataset.calendarType;
    if (type === undefined) return;
    if (!off.delete(type)) off.set(type, state.tasks.reduce((last, { created = "" }) => created > last ? created : last, ""));
    renderView(true);
  });
  return {
    // The cards to draw. `here` is true for a card that the Calendar can show. One type alone needs no row, and is never hidden.
    filter(all, here) {
      if (project !== state.project.id) { project = state.project.id; off.clear(); }
      cards = fieldOn(state.config, "type") ? all.filter((t) => !isTracker(t) && here(t)) : [];
      for (const { type, created } of cards) if (created > off.get(type)) off.delete(type); // a new card is never hidden
      const used = new Set(cards.map((t) => t.type));
      names = used.size > 1 ? [...new Set([...state.config.types, ...used])].filter((type) => used.has(type)) : [];
      return names.length ? all.filter((t) => isTracker(t) || !off.has(t.type)) : all;
    },
    html(inPeriod) {
      if (!names.length) return "";
      const count = counter(inPeriod);
      return `<div class="calendar-types" role="group" aria-label="Card types" data-keep-scroll="calendar-types">${names.map((type) => `<button type="button" id="calendar-type-${esc(type)}" role="switch" aria-checked="${!off.has(type)}" data-calendar-type="${esc(type)}" aria-label="${esc(says(type, count(type)))}">${typeIcon(icon, state.config, type)}<span>${esc(label(type))}</span><small>${count(type)}</small></button>`).join("")}</div>`;
    },
    // The numbers alone, while the days move.
    count(inPeriod) {
      const count = counter(inPeriod);
      for (const button of document.querySelectorAll("[data-calendar-type]")) {
        const type = button.dataset.calendarType;
        button.lastElementChild.textContent = count(type);
        button.setAttribute("aria-label", says(type, count(type)));
      }
    },
    note: () => names.some((type) => off.has(type)) ? " A card type is hidden." : "",
  };
}
