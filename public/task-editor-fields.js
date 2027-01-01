import { closePopup, finishPopupExits } from "./popup-motion.js";
import { positionPopover } from "./popover-position.js";
import { focusOnOpen } from "./open-focus.js";
import { allDayInHeader, dateRangeText, installTaskTimes, readRepeat, taskDateRangeHTML } from "./task-time-fields.js";
import { repeatText } from "./recurrence-model.js";

// The title of the card editor shows whole: a text area that grows with its text (F0.24-74). A hidden copy
// of the text gives the two their height (.title-grow in task-tools.css). The copy is an element, as
// Safari does not draw `content: attr()` again when the attribute changes.
export const titleHTML = (title, esc) => `<div class="title-grow"><span data-title-copy>${esc(title)}</span><textarea class="title-input" name="title" rows="1" aria-label="Card title" placeholder="Card title" enterkeyhint="done" required maxlength="300" autofocus>${esc(title)}</textarea></div>`;

export function installTitle(form) {
  const title = form.elements.title, copy = title.previousElementSibling, oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, " ");
  // Each input event of the form: a restored draft sets the title without one of its own.
  form.addEventListener("input", () => {
    if (/[\r\n]/.test(title.value)) { // a pasted title stays one line of text
      const at = oneLine(title.value.slice(0, title.selectionEnd)).length;
      title.value = oneLine(title.value);
      title.setSelectionRange(at, at);
    }
    copy.textContent = title.value;
  }, true);
  // Enter does what it does in a one-line field. The dialog has Ctrl or Command with Enter.
  title.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    form.querySelector('.task-editor-foot [type="submit"]')?.click();
  });
}

// The dates of the card editor are one value (F0.24-74). Its button opens the fields, in the panel that a
// List row opens too. The fields stay in the card's form, which saves them with its other fields.
export const datesValueHTML = (icon) => `<button type="button" class="task-dates-value" data-task-dates-open aria-haspopup="dialog" aria-expanded="false" aria-controls="card-dates"><span data-dates-text></span><span class="task-dates-repeat" data-dates-repeat hidden>${icon("repeat")}<span></span></span></button>`;
export const datesPanelHTML = (task, esc, icon) => `<div class="selection-popover task-dates-popover" id="card-dates" popover="manual" role="dialog" aria-modal="false" aria-label="Card dates"><header class="task-dates-actions"><button type="button" class="text-link" data-task-dates-clear>Clear dates</button><button type="button" class="icon-button" data-task-dates-close aria-label="Close date editor">${icon("close")}</button></header>${taskDateRangeHTML(task, esc, icon)}</div>`;

export function installDates(form) {
  const button = form.querySelector("[data-task-dates-open]"), panel = form.querySelector(".task-dates-popover"), { start, due } = form.elements;
  allDayInHeader(panel, "card-dates-all-day");
  installTaskTimes(form);
  const paint = () => {
    const off = (document.documentElement.dataset.fieldsOff || "").split(" "), data = Object.fromEntries(new FormData(form));
    const text = dateRangeText({ ...data, ...(off.includes("start") && { start: "" }), ...(off.includes("due") && { due: "" }) });
    const rule = text && readRepeat(form), repeat = button.querySelector("[data-dates-repeat]");
    button.querySelector("[data-dates-text]").textContent = text || "+ Add";
    button.toggleAttribute("data-empty", !text);
    repeat.hidden = !rule;
    repeat.lastElementChild.textContent = rule ? repeatText(rule).replace(/^every (?=\d)/, "") : "";
    const name = text ? `Dates: ${text}${rule ? `, repeats ${repeatText(rule)}` : ""}` : "No dates. Add dates";
    const fault = panel.querySelector(":invalid")?.validationMessage || "";
    button.toggleAttribute("data-invalid", !!fault);
    button.title = fault;
    button.setAttribute("aria-label", fault ? `${name}. ${fault}` : name);
  };
  const first = () => [start, due].find((date) => date.getClientRects().length); // a project can turn one off
  let open = null; // aborts the listeners and the position of the open panel
  const close = (focus = false) => {
    if (!open) return;
    // A typed date is a change as its field loses the focus.
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    open.abort();
    open = null;
    button.setAttribute("aria-expanded", "false");
    closePopup(panel, () => panel.hidePopover());
    if (focus) button.focus({ preventScroll: true });
  };
  const show = () => {
    if (open) return;
    finishPopupExits();
    open = new AbortController();
    const { signal } = open, options = { capture: true, signal };
    button.setAttribute("aria-expanded", "true");
    panel.showPopover();
    const place = () => {
      if (signal.aborted) return;
      if (!button.getClientRects().length) return close(); // the card closed, or shows another part of itself
      const { scrollHeight, offsetHeight, clientHeight } = panel;
      positionPopover(panel, button.getBoundingClientRect(), { width: 320, maxHeight: Math.min(420, scrollHeight + offsetHeight - clientHeight || 420), gap: 6 });
      requestAnimationFrame(place);
    };
    place();
    focusOnOpen(first(), panel.querySelector("[data-task-dates-close]"));
    const outside = (target) => { if (!panel.contains(target) && !button.contains(target)) close(); };
    document.addEventListener("pointerdown", (event) => outside(event.target), options);
    document.addEventListener("focusin", (event) => outside(event.target), options);
    document.addEventListener("picker-open", (event) => outside(event.detail), options);
    // The calendar and the Repeat menu take their Escape first. This one keeps the card open.
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close(true);
    }, options);
  };
  button.addEventListener("click", () => (open ? close(true) : show()));
  panel.querySelector("[data-task-dates-close]").addEventListener("click", () => close(true));
  panel.querySelector("[data-task-dates-clear]").addEventListener("click", (event) => {
    start.value = due.value = "";
    start.dispatchEvent(new Event("change", { bubbles: true }));
    focusOnOpen(first(), event.currentTarget);
  });
  // After installTaskTimes, whose listeners set the times and the rule.
  for (const type of ["input", "change"]) form.addEventListener(type, (event) => { if (panel.contains(event.target)) paint(); });
  // Create card shows what it cannot accept. An open card saves by itself, so there the value only turns red.
  if (form.querySelector(".task-editor-foot")) form.addEventListener("invalid", (event) => { if (panel.contains(event.target)) show(); }, true);
  paint();
}
