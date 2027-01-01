// The events of the calendars of a project (F0.24-61). They show only in the Calendar, because an event is not a card: it has
// no status, nobody can move it here, and a press on it shows its details.
import { anchoredPanel } from "./anchored-panel.js";
import { calendarRange } from "./calendar-model.js";
import { detailsHTML } from "./source-card.js";
import { timedCard } from "./calendar-time.js";
import { shiftDate } from "./timeline-dates.js";
import { sourceOff } from "./source-join.js";

const MINUTE = 60_000, FRESH = 15 * MINUTE, MARGIN = 31;
let held = null, asked = "", timer = 0;
// After a change of a calendar, the next look at the Calendar asks for its events again.
export const forgetEvents = () => { held = null; asked = ""; };
export function calendarEvents(ctx) {
  const { state, api, esc, safeColor, renderView } = ctx, panel = anchoredPanel(ctx);
  const calendars = () => (state.outside || []).filter((dataSource) => dataSource.kind === "calendar" && !sourceOff(state.project, dataSource.id, "calendar"));
  const keyNow = () => JSON.stringify([state.project?.id, calendars().map((dataSource) => dataSource.id)]);
  // The Calendar draws itself again, but not while the person works in it.
  function draw() {
    if (held?.key !== keyNow() || state.view !== "calendar") return;
    if (ctx.refreshBlocked()) setTimeout(draw, 1000); else renderView(true);
  }
  const shown = () => JSON.stringify([held?.key, held?.events, notes()]);
  async function load(key, from, to) {
    const span = { from: shiftDate(from, -MARGIN), to: shiftDate(to, MARGIN) }, name = `${key} ${span.from} ${span.to}`;
    if (asked === name) return;
    asked = name;
    const old = held?.key === key ? held.events : [];
    let now;
    try {
      const answer = await api(`/projects/${state.project.id}/events?${new URLSearchParams({ ...span, zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`);
      now = { ...answer, at: answer.data_sources.some((dataSource) => dataSource.reading) ? Date.now() - FRESH + 5000 : Date.now() };
    } catch (error) { now = { events: old, data_sources: [{ title: "Calendars", error: error.message }], at: Date.now() - FRESH + MINUTE }; }
    if (asked !== name) return; // the person went to other days or to another project
    asked = "";
    const before = shown();
    held = { key, ...span, ...now };
    if (shown() !== before) draw();
    // An open page asks again when these events are old.
    clearTimeout(timer);
    timer = setTimeout(() => { if (held?.key === keyNow() && state.view === "calendar") void load(key, from, to); }, held.at + FRESH - Date.now());
  }
  // The events of these days whose title or place has the words of Search. The other filters are about the fields of cards.
  function between(from, to) {
    if (!calendars().length) return [];
    const key = keyNow(), mine = held?.key === key;
    if (!mine || held.from > from || held.to < to || Date.now() - held.at > FRESH) void load(key, from, to);
    const words = state.search?.trim().toLowerCase() || "";
    return mine ? held.events.filter((event) => event.start <= to && event.due >= from && `${event.title} ${event.place}`.toLowerCase().includes(words)) : [];
  }
  const dataSource = (event) => state.outside.find((one) => one.id === event.data_source) || { title: "", color: "" };
  const hours = (event) => (timedCard(event) ? `${event.start_time} – ${event.due_time}` : "");
  // `time`: the hours go before the title, where the place of the tile does not say them.
  function tile(event, { className = "", style = "", time = false } = {}) {
    const when = hours(event);
    return `<div class="calendar-event ${className}" style="--event-color:${safeColor(dataSource(event).color)};${style}"><button type="button" class="calendar-card-title" data-calendar-event="${esc(event.id)}" aria-haspopup="dialog" title="${esc([when, event.title, dataSource(event).title].filter(Boolean).join(" · "))}"><strong>${time && when ? `<span class="calendar-event-time">${when}</span> ` : ""}${esc(event.title)}</strong>${time || !when ? "" : `<span class="calendar-event-time">${when}</span>`}</button></div>`;
  }
  // What a person must know about a calendar that does not answer.
  const notes = () => (held?.key === keyNow() ? held.data_sources : []).flatMap(({ title, error, unread }) => [error && `${title}: ${error}`, unread && `${title}: ${unread} ${unread === 1 ? "event has" : "events have"} a date or a repeat that Pencils cannot read.`]).filter(Boolean)
    .map((text) => `<p class="field-hint calendar-note" role="status">${esc(text)}</p>`).join("");
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-calendar-event]"), event = button && held?.events.find((one) => one.id === button.dataset.calendarEvent);
    if (!event) return;
    const { start, end } = calendarRange(event), day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const lines = [[start === end ? day(start) : `${day(start)} – ${day(end)}`, hours(event)].filter(Boolean).join(" · "), event.place, `${dataSource(event).title} (calendar, read-only)`];
    panel.show(button, event.title, detailsHTML(ctx, lines, event.text, event.url, "Open the link of the event"));
  });
  return { between, tile, notes, close: () => panel.close() };
}
