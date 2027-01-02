// The entries of trackers in the Calendar (F0.25-27): one line for each tracker and day, above the hours. An entry is not a
// card, so nobody drags it and it is not in Unscheduled. A press shows the entries of that day (public/tracker.js).
import { dayText, daysOf, isTracker, logTrackers, yearly } from "./tracker-model.js";
import { formatDayTitle } from "./format-date.js";
import { localDate } from "./task-visibility.js";

export function calendarEntries({ state, esc, icon }) {
  // The lines of these days, for the trackers that the filters show. Search finds a tracker by its name, or a day by its words.
  function between(cards, from, to) {
    const today = localDate(), offered = new Set(from <= today && today <= to ? logTrackers(state, today) : []), words = state.search?.trim().toLowerCase() || "";
    return cards.filter(isTracker).flatMap((card) => {
      const { fields, days } = daysOf(card), { name } = yearly(card.title), named = !words || card.title.toLowerCase().includes(words);
      const line = (day, text, log = false) => ({ id: `entry-${card.id}-${day}`, tracker: card.id, start: day, due: day, name, text, log });
      const lines = [...days].filter(([day, entries]) => day >= from && day <= to && (named || entries.some(({ raw }) => raw.toLowerCase().includes(words)))).map(([day, entries]) => line(day, dayText(entries, fields, card.show)));
      // Today asks for the entry that is not there. A plan is written in its own place.
      return offered.has(card) && named && !days.has(today) ? [...lines, line(today, "Log", true)] : lines;
    });
  }
  function tile({ id, tracker, start, name, text, log }, { className = "", style = "" } = {}) {
    const day = formatDayTitle(`${start}T12:00`);
    return `<div class="calendar-entry ${className}${log ? " calendar-entry-log" : ""}" style="${style}"><button type="button" class="calendar-card-title" id="${esc(id)}" data-tracker="${log ? "log" : "day"}" data-tracker-card="${esc(tracker)}" data-day="${start}" aria-haspopup="dialog" aria-label="${esc(`${name} ${text}, ${day}`)}" title="${esc(`${name}: ${text}`)}"><span>${esc(name)}</span><strong>${log ? icon("plus") : ""}${esc(text)}</strong></button></div>`;
  }
  return { between, tile };
}
