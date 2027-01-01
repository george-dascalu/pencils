export function calendarZoom({ state, storage, icon }) {
  const saved = storage.get("calendar-hour-height", 64);
  let scale = saved === "fit" ? saved : Number.isFinite(saved) ? Math.max(8, Math.min(256, saved)) : 64;
  let drawn = ""; // the style of the last grid, for the next one to start with
  const scroll = () => document.querySelector(".calendar-hours-scroll");
  const height = el => el.querySelector(".calendar-hours-day").getBoundingClientRect().height / 24;
  // The day names and the all-day strip cover the top of the scroller.
  const head = el => el.querySelector(".calendar-run-head").offsetHeight;
  // The hours fit above the bottom bar's clearance, which pads the scroller's end.
  const fit = el => Math.max(8, Math.min(256, Math.floor((el.clientHeight - head(el) - parseFloat(getComputedStyle(el).paddingBottom || 0)) / 24)));
  const observer = new ResizeObserver(() => {
    const el = scroll();
    if (!el || state.view !== "calendar") return;
    el.style.scrollPaddingTop = `${head(el)}px`;
    apply(el, scale);
  });
  function controls() {
    const button = (direction, step, name) => `<button type="button" class="icon-button" data-calendar-zoom="${step}" aria-label="Zoom ${direction} hours" title="Zoom ${direction} hours (Ctrl / ⌘ + scroll)">${icon(name)}</button>`;
    return `<div class="calendar-zoom" data-phone-options role="group" aria-label="Calendar zoom"><span class="control-label">Zoom</span>${button("out", -1, "minus")}<span data-calendar-zoom-value></span>${button("in", 1, "plus")}</div>`;
  }
  function apply(el, value, offset = (el.clientHeight - head(el)) / 2) {
    const hour = (el.scrollTop + offset) / height(el);
    const size = value === "fit" ? fit(el) : Math.max(fit(el), Math.min(256, value));
    const calendar = el.closest(".calendar-hourly");
    // Written only when it changes: a write here calculates the styles of every hour again.
    drawn = `--hour-height:${size}px`;
    if (calendar.style.getPropertyValue("--hour-height") !== `${size}px`) calendar.style.setProperty("--hour-height", `${size}px`);
    if (calendar.hasAttribute("data-compact-hours") !== size < 24) calendar.toggleAttribute("data-compact-hours");
    // A write, also of the same number, stops a scroll that still runs.
    const top = hour * size - offset;
    if (Math.abs(top - el.scrollTop) > .5) el.scrollTop = top;
    const label = document.querySelector("[data-calendar-zoom-value]");
    if (label) label.textContent = `${Math.round(size / 64 * 100)}%`;
    for (const button of document.querySelectorAll("[data-calendar-zoom]")) {
      button.disabled = Number(button.dataset.calendarZoom) < 0 ? size <= fit(el) : size >= 256;
    }
  }
  function change(el, size, offset) {
    scale = size <= fit(el) ? "fit" : Math.min(256, size);
    apply(el, scale, offset);
    storage.set("calendar-hour-height", scale);
  }
  document.addEventListener("click", e => {
    const button = e.target.closest("[data-calendar-zoom]"), el = scroll();
    if (!button || !el || state.view !== "calendar" || state.toolDragging) return;
    const steps = [fit(el), ...[16, 24, 32, 48, 64, 96, 128, 192, 256].filter(n => n > fit(el))];
    const current = height(el);
    const next = Number(button.dataset.calendarZoom) > 0 ? steps.find(n => n > current + .1) : steps.reverse().find(n => n < current - .1);
    if (next !== undefined) change(el, next);
  });
  document.addEventListener("wheel", e => {
    const el = e.target.closest(".calendar-hours-scroll");
    if (!el || state.view !== "calendar" || state.toolDragging || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
    if (!delta) return;
    e.preventDefault();
    const offset = Math.max(0, Math.min(el.clientHeight, e.clientY - el.getBoundingClientRect().top) - head(el));
    change(el, height(el) * Math.exp(-Math.max(-600, Math.min(600, delta)) / 400), offset);
  }, { passive: false });
  // A card save can replace the whole page before Calendar renders. Keep the top
  // visible hour as we scroll, even across multiple redraws before the next frame.
  let position = null;
  function restore(period) {
    observer.disconnect();
    if (!period) { position = null; return; }
    const project = state.project.id;
    const previous = position?.project === project ? position : null;
    const at = previous?.period === period
      ? { ...previous }
      : { project, period, hour: previous?.hour ?? 7, allDay: 0 };
    position = at;
    // Restore after the new grid is inserted, before an open date editor measures
    // its anchor in the next frame. Only the latest redraw should bind listeners.
    queueMicrotask(() => {
      if (position !== at) return;
      const el = scroll();
      if (!el || state.view !== "calendar") return;
      const strip = el.querySelector(".calendar-all-day-scroll");
      apply(el, scale);
      el.scrollTop = at.hour * height(el);
      strip.scrollTop = at.allDay;
      el.addEventListener("scroll", () => { at.hour = el.scrollTop / height(el); });
      strip.addEventListener("scroll", () => { at.allDay = strip.scrollTop; });
      observer.observe(el); observer.observe(el.querySelector(".calendar-run-head"));
    });
  }
  return { controls, restore, style: () => drawn };
}
