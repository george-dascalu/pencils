import { localDate } from './task-visibility.js';
import { minuteTime, timeMinutes } from './calendar-time.js';
import { repeatText, validRepeat } from './recurrence-model.js';
import { formatDay } from './format-date.js';

// One date range for the card editor and the List row's date popover (F0.23-11): each time beside its
// date, the due pair under the start pair, the fields as wide as their values and their names
// for screen readers. A due date a source manages has no times.
// Four-digit years, as the calendar offers: without a max, a date input leaves room for six (F0.23-50).
// Alt+Down opens the calendar, which a click on a date opens too: the range has no button (F0.23-57).
const DATE = 'max="9999-12-31" aria-keyshortcuts="Alt+ArrowDown"';
export function taskDateRangeHTML(task, esc, icon, { showAllDayTimes = false, sourceDue = false, noTimes = sourceDue } = {}) {
  const timed = !!(task.start_time || task.due_time);
  const field = (type, name, label, extra = '') => `<input type="${type}" name="${name}" aria-label="${label}" title="${label}" value="${esc(task[name] || '')}" ${extra}>`;
  const time = (name, label) => noTimes ? '' : field('time', name, label, timed || showAllDayTimes ? '' : 'hidden');
  const toggle = noTimes ? '' : `<button type="button" class="icon-button task-allday-toggle" data-task-allday aria-label="All day" title="${timed ? 'Timed — switch to all day' : 'All day — switch to timed'}" aria-pressed="${!timed}"><span data-task-time-icon="all-day" aria-hidden="true">${icon('sun')}</span><span data-task-time-icon="timed" aria-hidden="true">${icon('clock')}</span></button>`;
  return `<div class="task-date-range" data-date-range role="group" aria-label="Start and due dates" ${showAllDayTimes ? 'data-all-day-hours' : ''}><span class="task-date-time">${field('date', 'start', 'Start date', DATE)}${time('start_time', 'Start time')}</span><span aria-hidden="true">→</span><span class="task-date-time">${field('date', 'due', 'Due date', `${DATE}${sourceDue ? ' disabled aria-describedby="task-dates-source"' : ''}`)}${time('due_time', 'End time')}</span>${toggle}</div>${repeatHTML(task, esc, icon)}`;
}
// Repeat, under the dates: the select names the whole rule ("Every 2 weeks") and the number beside it
// sets how many. A rule needs a date to repeat from, so without one the row is off and keeps its rule.
function repeatHTML(task, esc, icon) {
  const { unit = '', interval = 1 } = validRepeat(task.recurrence) ? task.recurrence : {};
  return `<div class="task-repeat" data-task-repeat>${icon('repeat')}<select name="repeat_unit" aria-label="Repeat">${['', 'day', 'week', 'month'].map(value => `<option value="${value}" ${value === unit ? 'selected' : ''}>${value ? esc(repeatText({ unit: value, interval })) : 'Does not repeat'}</option>`).join('')}</select><input type="number" name="repeat_interval" aria-label="Repeat interval" title="How many days, weeks or months apart" min="1" max="365" step="1" required value="${interval}"></div>`;
}
export function readRepeat(form) {
  const { repeat_unit: unit, repeat_interval: every } = form.elements;
  return unit.value ? { unit: unit.value, interval: Math.min(365, Math.max(1, Math.trunc(every.value) || 1)) } : null;
}
function installRepeat(form) {
  const { start, due, repeat_unit: unit, repeat_interval: every } = form.elements;
  const row = form.querySelector('[data-task-repeat]');
  const sync = () => {
    const dated = !!(start.value || due.value), reason = dated ? '' : 'Set a start or due date to repeat this card';
    const interval = readRepeat(form)?.interval || 1;
    for (const option of unit.options) if (option.value) { const text = repeatText({ unit: option.value, interval }); option.text = text[0].toUpperCase() + text.slice(1); }
    unit.disabled = !dated;
    every.hidden = every.disabled = !dated || !unit.value;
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
  return start === due ? at(formatDay(start), from && to && `${from} – ${to}`) : `${at(formatDay(start), from)} – ${at(formatDay(due), to)}`;
}
// In a panel, the All day button leads the header, with its state in words beside it.
export function allDayInHeader(panel, id) {
  const allDay = panel.querySelector('[data-task-allday]');
  if (!allDay) return;
  const label = document.createElement('label');
  allDay.id = label.htmlFor = id;
  label.className = 'task-dates-all-day-label';
  label.dataset.taskTimeMode = '';
  label.setAttribute('aria-live', 'polite');
  panel.querySelector('header').prepend(allDay, label);
}
export const repeatLabel = task => (task.start || task.due) && validRepeat(task.recurrence) ? `Repeats ${repeatText(task.recurrence)}` : '';

export function installTaskTimes(form) {
  const { start, due, start_time: from, due_time: to } = form.elements;
  const empty = () => { for (const date of [start, due]) date.toggleAttribute('data-empty', !date.value); };
  for (const type of ['input', 'change']) form.addEventListener(type, empty);
  empty();
  const allDay = form.querySelector('[data-task-allday]');
  if (!allDay) return installRepeat(form);
  const preview = !!form.querySelector('[data-all-day-hours]');
  let remembered = allDay.getAttribute('aria-pressed') !== 'true' ? { from: from.value, to: to.value } : {};
  const sync = () => {
    const timed = allDay.getAttribute('aria-pressed') !== 'true';
    allDay.title = timed ? 'Timed — switch to all day' : 'All day — switch to timed';
    const mode = form.querySelector('[data-task-time-mode]');
    if (mode) mode.textContent = timed ? 'Timed' : 'All day';
    from.hidden = to.hidden = !timed && !preview;
    if (preview) {
      from.disabled = to.disabled = !timed;
      if (timed) remembered = { from: from.value, to: to.value };
      else { from.value = '00:00'; to.value = '23:59'; }
    }
    from.required = to.required = timed;
    const invalid = timed && (!start.value || !due.value || `${start.value}T${from.value}` >= `${due.value}T${to.value}`);
    to.setCustomValidity(invalid ? 'Set dates and an end time after the start time.' : '');
  };
  allDay.addEventListener('click', () => {
    allDay.setAttribute('aria-pressed', String(allDay.getAttribute('aria-pressed') !== 'true'));
    allDay.dispatchEvent(new Event('change', { bubbles: true }));
  });
  form.addEventListener('change', event => {
    if (event.target === allDay) {
      if (allDay.getAttribute('aria-pressed') === 'true') {
        if (preview) remembered = { from: from.value, to: to.value };
        from.value = to.value = '';
      }
      else {
        start.value ||= due.value || localDate(); due.value ||= start.value;
        if (preview) { from.value = remembered.from || ''; to.value = remembered.to || ''; }
        from.value ||= '09:00'; to.value ||= minuteTime(Math.min(1439, timeMinutes(from.value) + 60));
      }
    } else if ([start, due].includes(event.target) && (!start.value || !due.value)) {
      from.value = to.value = ''; allDay.setAttribute('aria-pressed', 'true');
    }
    sync();
  }, true);
  form.addEventListener('input', sync);
  sync();
  // After the times: switching to timed can set the dates the rule needs.
  installRepeat(form);
}
