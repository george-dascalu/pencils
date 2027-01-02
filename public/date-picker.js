import { positionPopover } from "./popover-position.js";
import { inRange, readTime, timeSteps } from "./date-range.js";
// One Monday-first calendar for all date fields; retain native ISO values and validation. In the dates panel of a
// card it opens below its line, and so does the list of times of a time field (F0.25-15).
const key = (d) =>
  `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const [y, m, d] = value.split("-").map(Number),
    date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(y, m - 1, d);
  return key(date) === value ? date : null;
};
export function installDatePickers({ icon, esc }) {
  let popup, input, trigger, page, month, focused, typed; // page: where it opened; typed: a person writes a time
  const isTime = (el) => !!el?.matches?.("[data-time-field]");
  const allowed = (value) => (!input.min || value >= input.min) && (!input.max || value <= input.max);
  // The nearest day the field accepts, so focus lands on an enabled one.
  const clamp = (date) => (input.min && key(date) < input.min && parse(input.min)) || (input.max && key(date) > input.max && parse(input.max)) || date;
  function close(focus = false) {
    if (!popup) return;
    const button = trigger, field = input;
    popup.remove();
    popup = null;
    (button || field).setAttribute("aria-expanded", "false");
    field.removeAttribute("aria-activedescendant");
    // In the dates panel the field is the control (F0.23-57). On touch it takes no focus, because that
    // opens the platform's picker or the keyboard.
    const back = button?.getClientRects().length ? button : matchMedia("(pointer: coarse)").matches ? null : field;
    if (focus && back?.isConnected) back.focus({ preventScroll: true });
  }
  // The Calendar draws its period again after a save or a change on another device: the open calendar goes on with the new field.
  function connected() {
    if (input.isConnected) return true;
    const next = input.matches(".period-date") && document.querySelector(".period-date");
    if (!next || next.value !== input.value || page !== location.hash) return false;
    input = next;
    trigger = next.parentElement.querySelector("[data-date-picker]");
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", popup.id);
    return true;
  }
  function position() {
    if (!popup) return;
    if (!connected()) return close();
    if (popup.hasAttribute("data-inline")) return;
    const r = input.closest(".date-field").getBoundingClientRect();
    positionPopover(popup, r, { width: popup.getBoundingClientRect().width || 320, maxHeight: innerHeight - 16, gap: 6 });
  }
  function paint(focus = true) {
    const start = new Date(month);
    start.setDate(1 - ((start.getDay() + 6) % 7));
    const today = key(new Date());
    const range = input.closest("[data-date-range]"), [from, to] = ["start", "due"].map((name) => range?.querySelector(`[name="${name}"]`)?.value);
    const picked = (value) => (range ? value === from || value === to : input.value === value);
    popup.innerHTML = `<div class="date-picker-head"><button type="button" class="icon-button" data-date-month="-1" aria-label="Previous month" title="Previous month"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button><label class="sr-only" for="date-picker-month">Calendar month</label><select id="date-picker-month" form="">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${i === month.getMonth() ? "selected" : ""}>${new Date(2026, i, 1).toLocaleDateString(undefined, { month: "long" })}</option>`).join("")}</select><input form="" aria-label="Calendar year" type="number" min="1" max="9999" value="${month.getFullYear()}"><button type="button" class="icon-button" data-date-month="1" aria-label="Next month" title="Next month"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg></button></div><table role="grid" aria-label="${esc(month.toLocaleDateString(undefined, { month: "long", year: "numeric" }))}"><thead><tr>${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => `<th scope="col" class="${i > 4 ? "weekend" : ""}">${d}</th>`).join("")}</tr></thead><tbody>${Array.from(
      { length: 6 },
      (_, row) =>
        `<tr>${Array.from({ length: 7 }, (_, col) => {
          const d = new Date(start);
          d.setDate(d.getDate() + row * 7 + col);
          const value = key(d);
          return `<td class="${col > 4 ? "weekend" : ""} ${d.getMonth() !== month.getMonth() ? "outside-month" : ""} ${range && inRange(value, from, to) ? "in-range" : ""}" aria-selected="${picked(value)}"><button type="button" data-date-value="${value}" ${allowed(value) && d.getFullYear() > 0 && d.getFullYear() <= 9999 ? "" : "disabled"} tabindex="${value === focused ? 0 : -1}" ${today === value ? 'aria-current="date"' : ""} aria-label="${esc(d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}">${d.getDate()}</button></td>`;
        }).join("")}</tr>`,
    ).join(
      "",
    )}</tbody></table><div class="date-picker-foot"><button type="button" data-date-clear ${input.required ? "disabled" : ""}>Clear</button><button type="button" data-date-value="${today}" ${allowed(today) ? "" : "disabled"}>Today</button></div>`;
    position();
    if (focus)
      popup
        .querySelector(`table [data-date-value="${focused}"]:not(:disabled)`)
        ?.focus({ preventScroll: true });
  }
  function moveMonth(delta) {
    const next = new Date(month);
    next.setMonth(next.getMonth() + delta);
    if (next.getFullYear() < 1 || next.getFullYear() > 9999) return;
    month = next;
    focused = key(month);
    paint();
  }
  function choose(value) {
    if (value && !isTime(input) && !allowed(value)) return;
    const target = input;
    close(true);
    if (target.value === value) return;
    target.value = value;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // The list of times of a time field. The focus stays in the field, where a person can type the time.
  function paintTimes() {
    const value = (name) => input.closest("[data-date-range]").querySelector(`[name="${name}"]`).value;
    const range = Object.fromEntries(["start", "due", "start_time", "due_time"].map((name) => [name, value(name)]));
    range[input.name] = readTime(input.value) ?? input.value; // a person can type before the list opens
    popup.innerHTML = timeSteps(range, input.name).map(({ time, length }) => `<div role="option" id="time-${time.replace(":", "")}" data-time="${time}" aria-selected="${time === range[input.name]}"><span>${time}</span>${length && `<span>${length}</span>`}</div>`).join("");
    mark(popup.querySelector('[aria-selected="true"]') || popup.firstElementChild);
  }
  function mark(option) {
    popup.querySelector("[data-active]")?.removeAttribute("data-active");
    option.setAttribute("data-active", "");
    input.setAttribute("aria-activedescendant", option.id);
    popup.scrollTop = option.offsetTop - (popup.clientHeight - option.offsetHeight) / 2;
  }
  // A pointer opens the calendar without taking focus: a mouse leaves it in the field to type.
  function open(target, focus = true) {
    if (target.disabled || target.readOnly) return;
    if (popup && input === target) return close(true);
    close();
    const writes = document.activeElement;
    if (writes !== target && isTime(writes)) writes.blur(); // on touch it keeps the focus, and its time is not a change yet
    input = target;
    page = location.hash;
    typed = false;
    const time = isTime(target), line = target.closest("[data-date-range] > .task-date-time");
    trigger = time ? null : input.parentElement.querySelector("[data-date-picker]");
    popup = document.createElement("div");
    popup.className = time ? "time-list" : "date-picker-popover";
    popup.id = time ? "shared-time-list" : "shared-date-picker";
    popup.setAttribute("role", time ? "listbox" : "dialog");
    popup.setAttribute("aria-label", time ? "Times" : "Choose date");
    if (line) {
      popup.setAttribute("data-inline", "");
      const length = line.nextElementSibling;
      (length.matches("[data-date-length]") ? length : line).after(popup);
    } else {
      popup.setAttribute("popover", "manual");
      (input.closest("dialog,[popover]") || document.body).append(popup);
      popup.showPopover();
    }
    (trigger || input).setAttribute("aria-expanded", "true");
    (trigger || input).setAttribute("aria-controls", popup.id);
    if (time) paintTimes();
    else {
      const other = line && [...line.parentElement.querySelectorAll('input[type="date"]')].find((date) => date !== input);
      const date = clamp(parse(input.value) || parse(other?.value) || new Date());
      focused = key(date);
      month = new Date(date);
      month.setDate(1);
      paint(focus);
    }
    popup.addEventListener("mousedown", (e) => { if (e.target.closest("[data-time]")) e.preventDefault(); });
    popup.addEventListener("click", (e) => {
      const b = e.target.closest("button, [data-time]");
      if (!b) return;
      if (b.hasAttribute("data-date-clear")) choose("");
      else if (b.dataset.time || b.dataset.dateValue) choose(b.dataset.time || b.dataset.dateValue);
      else if (b.dataset.dateMonth) moveMonth(+b.dataset.dateMonth);
    });
    // The calendar can be inside the form of its dates, as in the card editor. Its month and its year are no
    // fields of that form: form="" keeps them out of its check and its Enter, and their events stay here.
    popup.addEventListener("input", (e) => e.stopPropagation());
    popup.addEventListener("change", (e) => {
      e.stopPropagation();
      if (e.target.id === "date-picker-month") month.setMonth(+e.target.value);
      else if (e.target.matches('[aria-label="Calendar year"]')) {
        if (!e.target.checkValidity()) return;
        month.setFullYear(+e.target.value);
      } else return;
      focused = key(month);
      paint();
    });
  }
  function enhance(root = document) {
    for (const date of [
      ...(root.matches?.('input[type="date"]') ? [root] : []),
      ...root.querySelectorAll('input[type="date"]'),
    ]) {
      if (date.parentElement.classList.contains("date-field")) continue;
      const wrap = document.createElement("span");
      wrap.className = "date-field";
      // Moving the field drops its focus; an editor that just focused it keeps it.
      const focused = document.activeElement === date;
      date.before(wrap);
      wrap.append(date);
      if (focused) date.focus({ preventScroll: true });
      // The dates panel hides this button: a click on the date opens the calendar (task-dates.css).
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.datePicker = "";
      b.className = "date-picker-trigger";
      b.setAttribute(
        "aria-label",
        `Choose ${date.getAttribute("aria-label") || date.closest("label")?.textContent.trim() || "date"}`,
      );
      b.setAttribute("aria-haspopup", "dialog");
      b.setAttribute("aria-expanded", "false");
      b.innerHTML = icon("calendar");
      wrap.append(b);
    }
  }
  document.addEventListener(
    "click",
    (e) => {
      const b = e.target.closest("[data-date-picker]");
      if (b) {
        e.preventDefault();
        e.stopPropagation();
        open(b.parentElement.querySelector("input"));
      }
    },
    true,
  );
  // A press in the dates panel closes what is open there after its click (below): before it, the lines under the
  // calendar would move away from the pointer.
  const near = (target) => popup.contains(target) || !!target.closest(".date-field, [data-time-field]") || (popup.hasAttribute("data-inline") && !!popup.parentElement.closest("[popover]")?.contains(target));
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (popup && !near(e.target)) close();
    },
    true,
  );
  // A tap or click on the field, or its label's text, opens this calendar, never the platform's
  // picker (iOS wheels, Firefox's popup), as select-menu.js does for selects. A mouse still
  // focuses the field, so the keyboard types a date; a tap or pen leaves it unfocused, as iOS
  // opens its wheels on focus. A time opens its list in the same way, and a second tap on it opens the keyboard.
  const field = (target) => {
    if (!(target instanceof Element)) return null;
    if (isTime(target)) return target;
    const date = target.matches('input[type="date"]') ? target : target.closest("input, button, select, textarea, a") ? null : target.closest("label")?.control;
    return date?.matches('.date-field > input[type="date"]') && !date.disabled && !date.readOnly ? date : null;
  };
  let tap = null, tapped = null, entered = null; // entered: a press gave this time field the focus
  for (const type of ["pointerdown", "mousedown"])
    document.addEventListener(
      type,
      (e) => {
        const date = field(e.target);
        if (!date || (e.button != null && e.button !== 0)) return;
        if (type === "pointerdown") entered = isTime(date) && document.activeElement !== date ? date : null;
        const mouse = !e.pointerType || e.pointerType === "mouse", opened = tapped?.date === date && performance.now() < tapped.until;
        if (isTime(date) && !opened && (mouse || (popup && input === date))) return; // the browser puts the cursor in it
        e.preventDefault();
        if (type !== "pointerdown") return;
        tap = mouse ? null : { date, x: e.clientX, y: e.clientY, id: e.pointerId };
        if (mouse) date.focus({ preventScroll: true });
      },
      true,
    );
  document.addEventListener("pointercancel", () => (tap = null), true);
  // WebKit may omit the click after a cancelled pointerdown: open on a completed tap instead.
  document.addEventListener(
    "pointerup",
    (e) => {
      const start = tap;
      tap = null;
      if (!start || start.id !== e.pointerId || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) return;
      tapped = { date: start.date, until: performance.now() + 700 };
      open(start.date, false);
    },
    true,
  );
  document.addEventListener(
    "touchend",
    (e) => {
      if (tapped && field(e.target) === tapped.date && performance.now() < tapped.until && e.cancelable) e.preventDefault();
    },
    { capture: true, passive: false },
  );
  document.addEventListener(
    "click",
    (e) => {
      const date = field(e.target);
      if (!date) {
        if (popup?.hasAttribute("data-inline") && !popup.contains(e.target) && !e.target.closest(".select-menu")) close();
        return;
      }
      if (!isTime(date)) e.preventDefault();
      // A double click's second click leaves the calendar open.
      if (e.detail > 1) return;
      if (tapped?.date === date && performance.now() < tapped.until) return void (tapped = null);
      const opens = !isTime(date) || !popup || input !== date;
      if (opens) open(date, false);
      if (isTime(date) && (opens || entered === date) && document.activeElement === date) date.select(); // what a person types takes its place
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        e.target.matches('input[type="date"]') &&
        e.altKey &&
        e.key === "ArrowDown"
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        open(e.target);
        return;
      }
      const step = isTime(e.target) && { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" }[e.key];
      if (step || (isTime(e.target) && e.key === "Enter" && !e.isComposing)) {
        const active = popup && input === e.target && popup.querySelector("[data-active]");
        if (e.ctrlKey || e.metaKey) return void e.target.dispatchEvent(new Event("change", { bubbles: true })); // the form reads a complete time
        e.preventDefault();
        e.stopImmediatePropagation();
        if (step && !active) open(e.target);
        else if (step) {
          typed = false;
          if (active[step]) mark(active[step]);
        } else if (active && !typed) choose(active.dataset.time);
        else {
          close(true);
          e.target.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return;
      }
      if (!popup) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        close(true);
        return;
      }
      if (
        !e.target.matches("table [data-date-value]") ||
        !popup.contains(e.target)
      )
        return;
      const d = parse(e.target.dataset.dateValue),
        day = (d.getDay() + 6) % 7;
      const delta = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
        Home: -day,
        End: 6 - day,
      }[e.key];
      if (delta !== undefined) {
        e.preventDefault();
        e.stopImmediatePropagation();
        d.setDate(d.getDate() + delta);
        if (!allowed(key(d)) || d.getFullYear() < 1 || d.getFullYear() > 9999)
          return;
        focused = key(d);
        month = new Date(d);
        month.setDate(1);
        paint();
      } else if (["PageUp", "PageDown"].includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        moveMonth((e.key === "PageUp" ? -1 : 1) * (e.shiftKey ? 12 : 1));
      }
    },
    true,
  );
  document.addEventListener("focusin", (e) => {
    if (popup && !e.target.contains(popup) && !(document.documentElement.dataset.input === "keyboard" ? popup.contains(e.target) || e.target === input || e.target.closest(".select-menu") : near(e.target))) close();
  });
  // The list follows the time that a person types.
  document.addEventListener("input", (e) => {
    if (!popup || e.target !== input || !isTime(input)) return;
    const time = readTime(input.value);
    typed = true;
    if (time) mark([...popup.children].findLast((option) => option.dataset.time <= time) || popup.firstElementChild);
  }, true);
  // Another menu opens in the panel, or the panel closes.
  document.addEventListener("picker-open", (e) => { if (popup?.hasAttribute("data-inline") && !popup.querySelector('[aria-expanded="true"]')) close(); }); // not its own month menu
  document.addEventListener("toggle", (e) => { if (e.newState === "closed" && popup && e.target.contains(popup)) close(); }, true);
  window.addEventListener("resize", position);
  document.addEventListener("scroll", position, true);
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node.nodeType === 1) enhance(node);
    if (popup && !connected()) close();
  }).observe(document.body, { childList: true, subtree: true });
  enhance();
}
