import { localDate } from './task-visibility.js';
import { hoursText, minuteTime, timeMinutes } from './calendar-time.js';
import { lengthText, moveEnd, rangeFault, readTime } from './date-range.js';
import { positionPopover } from './popover-position.js';
import { repeatText, validRepeat } from './recurrence-model.js';
import { settingSwitch } from './setting-rows.js';
import { formatDay } from './format-date.js';

// The dates panel (owner choice, F0.25-15), for the card editor, the rows of a list, Timeline and the card menu:
// one line for the start, the end, All day and Repeat. The calendar and the list of times open below their line
// (date-picker.js), so nothing lies over the panel. The native date field is the control, and it covers its text:
// it shows while a person types in it. A due date that a source manages has no times.
// Four-digit years, as the calendar offers: without a max, a date input leaves room for six (F0.23-50).
const LAST = '9999-12-31';
export function taskDateRangeHTML(task, esc, { sourceDue = false, noTimes = sourceDue } = {}) {
  const timed = !!(task.start_time || task.due_time);
  const row = (date, time, name, locked) => `<div class="task-date-time"><span class="task-date-name" aria-hidden="true">${name}</span><input type="date" name="${date}" aria-label="${name} date" value="${esc(task[date] || '')}" max="${LAST}" aria-keyshortcuts="Alt+ArrowDown"${locked ? ' disabled aria-describedby="task-dates-source"' : ''}><span class="task-date-text" data-date-text="${date}" aria-hidden="true"></span>${noTimes ? '' : `<input type="text" name="${time}" data-time-field role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-autocomplete="none" aria-label="${name} time" value="${esc(task[time] || '')}" inputmode="numeric" maxlength="5" autocomplete="off" spellcheck="false"${timed ? '' : ' hidden'}>`}</div>`;
  return `<div class="task-date-range" data-date-range role="group" aria-label="Start and end dates">${row('start', 'start_time', 'Start')}${row('due', 'due_time', 'End', sourceDue)}<p class="task-date-length" data-date-length aria-live="polite" hidden></p>${noTimes ? '' : `<label class="task-all-day"><span>All day</span>${settingSwitch(`data-task-allday ${timed ? '' : 'checked'}`)}</label>`}</div>${repeatHTML(task, esc)}`;
}
export const datesFootHTML = (clear = true) => `<footer class="task-dates-foot">${clear ? '<button type="button" data-task-dates-clear>Clear dates</button>' : ''}<button type="button" data-task-dates-close>Done</button></footer>`;
// The panel opens on the side with room. While a calendar or a list of times is open in it, it keeps that side
// and slides, so its lines do not jump to the other side of their card.
export function placeDates(panel, anchor) {
  const { scrollHeight, offsetHeight, clientHeight } = panel, inside = panel.querySelector('[data-inline]');
  const down = positionPopover(panel, anchor, {
    width: matchMedia('(pointer: coarse)').matches ? 334 : 320, // seven days of 44px
    maxHeight: scrollHeight + offsetHeight - clientHeight || 600,
    gap: 6, over: !!inside, ...(inside && { down: panel.dataset.side !== 'up' }),
  });
  panel.dataset.side = down ? 'down' : 'up';
  // A low screen shows what opens, and not only the lines above it.
  if (inside && !inside.dataset.inline) { inside.dataset.inline = 'shown'; inside.scrollIntoView({ block: 'nearest' }); }
}
// Repeat, under the dates: the select names the whole rule ("Every 2 weeks") and the number beside it
// sets how many. A rule needs a date to repeat from, so without one the row is off and keeps its rule.
function repeatHTML(task, esc) {
  const { unit = '', interval = 1 } = validRepeat(task.recurrence) ? task.recurrence : {};
  return `<div class="task-repeat" data-task-repeat><span class="task-date-name" aria-hidden="true">Repeat</span><select name="repeat_unit" aria-label="Repeat">${['', 'day', 'week', 'month'].map(value => `<option value="${value}" ${value === unit ? 'selected' : ''}>${value ? esc(repeatText({ unit: value, interval })) : 'Does not repeat'}</option>`).join('')}</select><input type="number" name="repeat_interval" aria-label="Repeat interval" title="How many days, weeks or months apart" min="1" max="365" step="1" required value="${interval}"></div><p class="task-date-length" data-repeat-fault data-fault aria-live="polite" hidden></p>`;
}
export function readRepeat(form) {
  const { repeat_unit: unit, repeat_interval: every } = form.elements;
  return unit.value ? { unit: unit.value, interval: Math.min(365, Math.max(1, Math.trunc(every.value) || 1)) } : null;
}
function installRepeat(form) {
  const { start, due, repeat_unit: unit, repeat_interval: every } = form.elements;
  const row = form.querySelector('[data-task-repeat]'), fault = form.querySelector('[data-repeat-fault]');
  const sync = () => {
    const dated = !!(start.value || due.value), reason = dated ? '' : 'Set a start or due date to repeat this card';
    const interval = readRepeat(form)?.interval || 1;
    for (const option of unit.options) if (option.value) { const text = repeatText({ unit: option.value, interval }); option.text = text[0].toUpperCase() + text.slice(1); }
    unit.disabled = !dated;
    every.hidden = every.disabled = !dated || !unit.value;
    every.setCustomValidity('');
    if (!every.validity.valid) every.setCustomValidity('Write a number from 1 to 365 for the repeat.');
    fault.textContent = every.validationMessage;
    fault.hidden = every.validity.valid;
    unit.setAttribute('aria-label', reason ? `Repeat. ${reason}` : 'Repeat');
    row.title = unit.title = reason || 'Make the next card when this one is done';
  };
  // Only the dates and the row's own controls change it: on every keystroke in the editor it made
  // typing a long description slow.
  const own = event => { if (event.target.closest?.('[data-date-range], [data-task-repeat]')) sync(); };
  form.addEventListener('input', own, true);
  form.addEventListener('change', own, true);
  sync();
}
// The rule beside a card's date, on every card and row that shows one.
export function repeatMarkHTML(task, esc, icon) {
  const label = repeatLabel(task);
  return label && `<span class="task-repeat-mark" role="img" aria-label="${esc(label)}" title="${esc(label)}">${icon('repeat')}</span>`;
}
// A card's dates, times included, as one text: "15 Jan, 09:00 – 17:30", or "Due 15 Jan" with one date.
export function dateRangeText({ start, due, start_time: from, due_time: to }) {
  if (!start || !due) return start ? `Start ${formatDay(start)}` : due ? `Due ${formatDay(due)}` : '';
  const at = (...parts) => parts.filter(Boolean).join(', ');
  return start === due ? at(formatDay(start), hoursText({ start, due, start_time: from, due_time: to })) : `${at(formatDay(start), from)} – ${at(formatDay(due), to)}`;
}
export const repeatLabel = task => (task.start || task.due) && validRepeat(task.recurrence) ? `Repeats ${repeatText(task.recurrence)}` : '';

// A date that the project turned off is not in the panel (card-fields.css), but it keeps its value.
const off = (field) => (document.documentElement.dataset.fieldsOff || '').split(' ').includes(field);
const dayText = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const allDayOf = (form) => form.querySelector('[data-task-allday]');

export function installTaskTimes(form) {
  const { start, due, start_time: from, due_time: to } = form.elements, allDay = allDayOf(form);
  const line = form.querySelector('[data-date-length]'), texts = [start, due].map((date) => [date, form.querySelector(`[data-date-text="${date.name}"]`)]);
  const isTimed = () => !!allDay && !allDay.checked;
  const read = () => ({ start: start.value, due: due.value, ...(isTimed() && { start_time: from.value, due_time: to.value }) });
  line.id = `${form.id}-dates-note`;
  // The range before the edit of one field, if a person types a time now, and the times that All day took away.
  let before = read(), writes = false, times = isTimed() ? [from.value, to.value] : [];
  // A person writes this date now: the browser calls "2" a year, and then "20".
  const partOf = (date) => date.validity.badInput || (date.value && date.value < '1000');
  const sync = (typing = false) => {
    const range = read(), part = [start, due].find(partOf);
    const fault = part ? { field: part.name, text: 'Write the whole date.' } : rangeFault(range, due.disabled);
    for (const time of allDay ? [from, to] : []) time.hidden = !isTimed();
    // Only what changed: a new limit makes Chromium forget the first digits of a year that a person types.
    for (const [date, limit, value] of [[due, 'min', start.value], [start, 'max', due.disabled && due.value || LAST]]) if (date[limit] !== value) date[limit] = value;
    for (const field of [start, due, from, to]) if (field) {
      field.setCustomValidity(fault?.field === field.name ? fault.text : '');
      if (fault?.field === field.name) field.setAttribute('aria-describedby', line.id); else if (field.getAttribute('aria-describedby') === line.id) field.removeAttribute('aria-describedby');
    }
    for (const [date, text] of texts) { text.textContent = date.value ? dayText(date.value) : 'Add date'; text.toggleAttribute('data-empty', !date.value); }
    const text = fault?.text || lengthText(range);
    if (!typing && document.activeElement !== part) { // what is not complete yet is no fault to read
      if (line.textContent !== text) line.textContent = text;
      line.hidden = !text;
      line.toggleAttribute('data-fault', !!fault);
    }
    if (!fault && isTimed()) times = [range.start_time, range.due_time];
  };
  const own = (target) => target.closest?.('[data-date-range], [data-task-repeat]');
  form.addEventListener('change', ({ target }) => {
    if (!own(target)) return;
    if (target === allDay) {
      if (allDay.checked) from.value = to.value = '';
      else {
        start.value ||= due.value || localDate(); due.value ||= start.value;
        [from.value, to.value] = times.length ? times : ['09:00', '10:00'];
        if (rangeFault(read())) to.value = minuteTime(Math.min(1439, timeMinutes(from.value) + 60)); // the days changed meanwhile
      }
    } else if ([start, due].includes(target) && !partOf(target) && allDay && (!start.value || !due.value)) {
      from.value = to.value = ''; allDay.checked = true;
    } else if (target.matches('[data-time-field]')) target.value = readTime(target.value) ?? target.value;
    // The end goes with a new start. An end that the project turned off goes only if the start passes it.
    if ([start, from].includes(target) && !partOf(start) && start.value && due.value && !due.disabled && (!isTimed() || readTime(from.value)) && (!off('due') || rangeFault(read()))) {
      const end = moveEnd(before, read());
      due.value = end.due;
      if (isTimed()) to.value = end.due_time;
    }
    sync();
  }, true);
  // An edit ends where its field loses the focus, or at the next press (a tap focuses no date). Not where a field
  // gets the focus: Chromium says that again when a script sets the date.
  for (const type of ['focusout', 'pointerdown']) form.addEventListener(type, ({ target }) => {
    if (!own(target) || (type === 'pointerdown' && writes)) return; // the time that a person wrote is a change only after this press
    before = read(); writes = false;
    if (type === 'focusout' && partOf(target)) setTimeout(sync); // now it is a fault
  });
  form.addEventListener('input', ({ target }) => {
    if (!own(target)) return;
    // A restored draft says so with an event of Repeat: its times tell if the card has the whole day.
    if (target === form.elements.repeat_unit) { if (allDay) allDay.checked = !from.value && !to.value; before = read(); }
    writes = target.matches('[data-time-field]');
    sync(writes);
  }, true);
  sync();
  // After the times: switching to timed can set the dates the rule needs.
  installRepeat(form);
}
