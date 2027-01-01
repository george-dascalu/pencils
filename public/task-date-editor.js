import { readOnlyCard, sourceReadOnly } from "./source-model.js";
import { taskDateRangeHTML, installTaskTimes, readRepeat } from "./task-time-fields.js";
import { positionPopover } from "./popover-position.js";
import { focusOnOpen } from "./open-focus.js";
import { closePopup, finishPopupExits } from "./popup-motion.js";

// Compact task scheduling uses the same date fields/calendar as every task form.
export function taskDateEditor(ctx) {
  const { state, task, esc, icon, patchTask } = ctx;
  let active = null,
    frame;
  function close(focus = false) {
    if (!active) return;
    const current = active;
    // Capture a typed date before removing the focused input (and its blur event).
    void current.save();
    active = null;
    cancelAnimationFrame(frame);
    const trigger = current.anchor();
    trigger?.setAttribute("aria-expanded", "false");
    trigger?.removeAttribute("aria-controls");
    closePopup(current.panel, () => current.panel.remove());
    if (focus) trigger?.focus({ preventScroll: true });
  }
  function position() {
    if (!active) return;
    const trigger = active.anchor();
    if (
      state.project?.id !== active.project ||
      !task(active.id) ||
      !trigger?.isConnected
    ) {
      close();
      return;
    }
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", active.panel.id);
    // It follows its card as the page scrolls, but stays where it opened when an edit redraws the card
    // somewhere else, as Timed and All day move a Week card between the hours and the all-day row (F0.23-50);
    // from then on it follows the redrawn card as that moves.
    const rect = trigger.getBoundingClientRect(), last = active.rect;
    active.at = !active.at ? rect : trigger === active.el ? new DOMRect(active.at.x + rect.x - last.x, active.at.y + rect.y - last.y, active.at.width, active.at.height) : active.at;
    active.el = trigger; active.rect = rect;
    // Its fields don't change size, so it opens below whenever they fit there, like the menus.
    const { scrollHeight, offsetHeight, clientHeight } = active.panel;
    positionPopover(active.panel, active.at, {
      width: 320,
      maxHeight: Math.min(420, scrollHeight + offsetHeight - clientHeight || 420),
      gap: 6,
    });
    frame = requestAnimationFrame(position);
  }
  function open(id, anchor, { chooseOnTimeline } = {}) {
    // The dates button closes its own editor when pressed again (owner request T26).
    if (active && active.id === id && active.anchor() && active.anchor() === anchor()) return close(true);
    close();
    finishPopupExits();
    const value = task(id);
    if (!value) return;
    const outside = readOnlyCard(value), sourceDue = sourceReadOnly(value, "due"); // outside: it cannot repeat, and a note has no time
    if (outside && sourceDue) return ctx.taskDialog(id); // its details
    const panel = document.createElement("div");
    panel.id = "task-dates-popover";
    panel.className = "selection-popover task-dates-popover";
    panel.setAttribute("popover", "manual");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-label", `Dates for ${value.key || ""} ${value.title}`.trim());
    panel.innerHTML = `<form id="task-dates-form" novalidate>
      <header class="task-dates-actions">${sourceDue ? "" : '<button type="button" class="text-link" data-task-dates-clear>Clear dates</button>'}<button type="button" class="icon-button" data-task-dates-close aria-label="Close date editor">${icon("close")}</button></header>
      ${taskDateRangeHTML(value, esc, icon, { showAllDayTimes: true, sourceDue, noTimes: outside && sourceReadOnly(value, "start_time") })}
      ${sourceDue ? '<p id="task-dates-source" class="field-hint">The due date is managed by the connected source.</p>' : ""}
      ${chooseOnTimeline && !sourceDue ? '<button type="button" class="text-link" data-task-dates-pick>Choose on timeline</button>' : ""}
      <p class="form-error" role="alert" hidden></p>
    </form>`;
    document.body.append(panel);
    const current = (active = {
      panel,
      anchor,
      project: state.project.id,
      id,
      pending: 0,
      generation: 0,
    });
    anchor()?.setAttribute("aria-expanded", "true");
    anchor()?.setAttribute("aria-controls", panel.id);
    panel.showPopover();
    const form = panel.querySelector("form");
    const allDay = form.querySelector('[data-task-allday]');
    if (allDay) {
      allDay.id='task-dates-all-day';
      const label=document.createElement('label');label.htmlFor=allDay.id;label.className='task-dates-all-day-label';label.dataset.taskTimeMode='';label.setAttribute('aria-live','polite');
      form.querySelector('header').prepend(allDay,label);
    }
    installTaskTimes(form);
    if (outside) form.querySelector("[data-task-repeat]").hidden = true;
    const start = form.elements.start,
      due = form.elements.due;
    const error = panel.querySelector(".form-error");
    const url = ctx.route?.("tasks", id);
    const values = () => ({
      start: start.value || null,
      ...(!sourceDue && { due: due.value || null }),
      ...(allDay ? { start_time: allDay.getAttribute('aria-pressed') === 'true' ? null : form.elements.start_time.value || null, due_time: allDay.getAttribute('aria-pressed') === 'true' ? null : form.elements.due_time.value || null } : {}),
    });
    let lastValues = JSON.stringify(values()), lastRepeat = JSON.stringify(readRepeat(form));
    function limits() {
      start.max = due.value || "9999-12-31";
      due.min = start.value;
      error.hidden = true;
    }
    form.addEventListener("input", (event) => {
      if (event.target === start || event.target === due) limits();
    });
    form.addEventListener("change", (event) => {
      limits();
      void current.save();
    });
    current.save = async () => {
      if (active !== current || state.project?.id !== current.project) return;
      if (start.value && due.value && start.value > due.value) {
        error.textContent = "Due date must be on or after the start date.";
        error.hidden = false;
        return;
      }
      if (!form.checkValidity()) {
        error.textContent = form.elements.repeat_interval.validity.valid ? "Check the dates and times. The end must be after the start." : "Repeat every 1 to 365 days, weeks or months.";
        error.hidden = false;
        return;
      }
      const changes = values(), signature = JSON.stringify(changes), repeat = readRepeat(form), rule = JSON.stringify(repeat);
      if (signature === lastValues && rule === lastRepeat) return;
      // An untouched rule stays out, so one set elsewhere meanwhile is kept.
      if (rule !== lastRepeat) changes.recurrence = repeat;
      // The form sends all its dates. Where a merged save gave the card another writer's date or rule, the
      // form still shows the old one: the edit starts from that.
      const before = { ...JSON.parse(lastValues), ...(changes.recurrence !== undefined && lastRepeat && { recurrence: JSON.parse(lastRepeat) }) }, held = task(id);
      const shown = Object.fromEntries(Object.entries(before).filter(([key, value]) => JSON.stringify(held?.[key] ?? null) !== JSON.stringify(value)));
      lastValues = signature; lastRepeat = rule;
      const generation = ++current.generation;
      current.pending++;
      form.setAttribute("aria-busy", "true");
      error.hidden = true;
      try {
        // The shared durable queue merges edits made while a request is in flight.
        await patchTask(id, changes, true, shown);
        const pending = ctx.sync?.entries.get(url);
        if (pending?.blocked || pending?.conflict)
          throw new Error(
            pending.error || "The date changes need review in Recovery.",
          );
      } catch (failure) {
        if (generation !== current.generation) return;
        lastValues = lastRepeat = null;
        if (active === current) {
          error.textContent = failure.message;
          error.hidden = false;
        } else ctx.toast?.(failure.message, true);
      } finally {
        if (!--current.pending) form.removeAttribute("aria-busy");
      }
    };
    limits();
    position();
    // Avoid summoning a keyboard just to inspect dates on touch devices.
    (matchMedia("(pointer: coarse)").matches
      ? panel.querySelector("[data-task-dates-close]")
      : start
    ).focus({ preventScroll: true });
    panel
      .querySelector("[data-task-dates-close]")
      .addEventListener("click", () => close(true));
    panel
      .querySelector("[data-task-dates-clear]")
      ?.addEventListener("click", () => {
        start.value = due.value = "";
        start.dispatchEvent(new Event("change", { bubbles: true }));
        limits();
        void current.save();
        focusOnOpen(start, panel.querySelector("[data-task-dates-clear]"));
      });
    panel.querySelector("[data-task-dates-pick]")?.addEventListener("click", () => {
      close();
      chooseOnTimeline();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void current.save();
    });
  }
  document.addEventListener(
    "pointerdown",
    (event) => {
      // A press on the editor's own button leaves it to the click, which toggles the editor (T26).
      if (active && !active.panel.contains(event.target) && !active.anchor()?.contains(event.target)) close();
    },
    true,
  );
  // One picker at a time: a field menu opening closes the editor (an open menu closes when focus
  // moves into the editor); Repeat's own menu opens inside it.
  document.addEventListener("picker-open", (event) => {
    if (active && !active.panel.contains(event.detail)) close();
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (!active || !active.panel.contains(event.target)) return;
      // Calendars and select menus handle their keys first; board shortcuts must not run here.
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
    },
    true,
  );
  return { open, close };
}
