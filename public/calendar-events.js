// The events of the calendars of a Leaf (F0.24-61). They show only in the Calendar, because an event is not a card: it has
// no status, nobody can move it here, and a press on it shows its details.
import { anchoredPanel } from "./anchored-panel.js";
import { calendarRange } from "./calendar-model.js";
import { timedCard } from "./calendar-time.js";
import { shiftDate } from "./timeline-dates.js";

const MINUTE = 60_000, FRESH = 15 * MINUTE, MARGIN = 31;
export function calendarEvents(ctx) {
  const { state, api, esc, icon, safeColor, renderView } = ctx, panel = anchoredPanel(ctx);
  let held = null, asked = "";
  const calendars = () => (state.outside || []).filter((well) => well.kind === "calendar");
  const keyNow = () => JSON.stringify([state.project?.id, calendars().map((well) => well.id)]);
  // The Calendar draws itself again, but not under a finger.
  function draw() {
    if (held?.key !== keyNow() || state.view !== "calendar") return;
    if (state.toolDragging) setTimeout(draw, 1000); else renderView(true);
  }
  async function load(key, from, to) {
    const span = { from: shiftDate(from, -MARGIN), to: shiftDate(to, MARGIN) }, name = `${key} ${span.from} ${span.to}`;
    if (asked === name) return;
    asked = name;
    const old = held?.key === key ? held.events : [];
    let now;
    try {
      const answer = await api(`/projects/${state.project.id}/events?${new URLSearchParams({ ...span, zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`);
      now = { ...answer, at: answer.wells.some((well) => well.reading) ? Date.now() - FRESH + 5000 : Date.now() };
    } catch (error) { now = { events: old, wells: [{ title: "Calendars", error: error.message }], at: Date.now() - FRESH + MINUTE }; }
    if (asked !== name) return; // the person went to other days or to another Leaf
    asked = "";
    held = { key, ...span, ...now };
    draw();
  }
  // The events of these days whose title or place has the words of Search. The other filters are about the fields of cards.
  function between(from, to) {
    if (!calendars().length) return [];
    const key = keyNow(), mine = held?.key === key;
    if (!mine || held.from > from || held.to < to || Date.now() - held.at > FRESH) void load(key, from, to);
    const words = state.search?.trim().toLowerCase() || "";
    return mine ? held.events.filter((event) => event.start <= to && event.due >= from && `${event.title} ${event.place}`.toLowerCase().includes(words)) : [];
  }
  const well = (event) => state.outside.find((one) => one.id === event.well) || { title: "", color: "" };
  const hours = (event) => (timedCard(event) ? `${event.start_time} – ${event.due_time}` : "");
  // `time`: the hours go before the title, where the place of the tile does not say them.
  function tile(event, { className = "", style = "", time = false } = {}) {
    const when = hours(event);
    return `<div class="calendar-event ${className}" style="--event-color:${safeColor(well(event).color)};${style}"><button type="button" class="calendar-card-title" data-calendar-event="${esc(event.id)}" aria-haspopup="dialog" title="${esc([when, event.title, well(event).title].filter(Boolean).join(" · "))}"><strong>${time && when ? `<span class="calendar-event-time">${when}</span> ` : ""}${esc(event.title)}</strong>${time || !when ? "" : `<span class="calendar-event-time">${when}</span>`}</button></div>`;
  }
  // What a person must know about a calendar that does not answer.
  const notes = () => (held?.key === keyNow() ? held.wells : []).flatMap(({ title, error, unread }) => [error && `${title}: ${error}`, unread && `${title}: ${unread} ${unread === 1 ? "event has" : "events have"} a date or a repeat that Pencils cannot read.`]).filter(Boolean)
    .map((text) => `<p class="field-hint calendar-note" role="status">${esc(text)}</p>`).join("");
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-calendar-event]"), event = button && held?.events.find((one) => one.id === button.dataset.calendarEvent);
    if (!event) return;
    const { start, end } = calendarRange(event), day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const lines = [[start === end ? day(start) : `${day(start)} – ${day(end)}`, hours(event)].filter(Boolean).join(" · "), event.place, `${well(event).title} (calendar, read-only)`].filter(Boolean);
    panel.show(button, event.title, `<div class="calendar-event-details">${lines.map((line) => `<p>${esc(line)}</p>`).join("")}${event.text ? `<p class="calendar-event-text">${esc(event.text)}</p>` : ""}${event.url ? `<a class="button" href="${esc(event.url)}" target="_blank" rel="noopener noreferrer">${icon("external")}Open the link of the event</a>` : ""}</div>`);
  });
  return { between, tile, notes, close: () => panel.close() };
}
