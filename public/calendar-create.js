import { keepsWork } from "./unsent-work.js";
import { weekBoardCellDefaults } from './calendar-create-model.js';
import { focusOnOpen, liveMatch } from './open-focus.js';
import { randomUUID } from './uuid.js';
import { initialStatus } from './workflow-model.js';
import { taskFieldColor } from './task-colors.js';
import { bottomBarTop } from './popover-position.js';
import { newCardProject, NO_NEW_CARDS } from './source-join.js';
import { hoursTop } from './calendar-hours.js';
import { unroll } from './motion.js';

// The block always marks the chosen range, and the form covers it. A narrow column or a short event can
// borrow room for the controls, including at the last hour and the right edge. Of an event that is partly
// out of view, the name and the controls stand in the part that shows.
function fitWeekDraft() {
  const block = document.querySelector('.calendar-week-draft');
  if (!block) return;
  const form = block.querySelector('form'), week = block.closest('.calendar-scroll');
  const strip = block.closest('.calendar-all-day-scroll'), scroll = strip || block.closest('.calendar-hours-scroll');
  const box = block.getBoundingClientRect(), area = scroll.getBoundingClientRect(), frame = week.getBoundingClientRect();
  const left = week.querySelector('.calendar-hour-labels').getBoundingClientRect().right, right = Math.min(area.left + scroll.clientWidth, frame.right);
  form.style.left = `${Math.max(left - box.left, Math.min(0, right - box.left - form.offsetWidth))}px`;
  if (strip) {
    // Keep the weekday buttons sticky above the new all-day lane.
    const header = strip.querySelector('.calendar-day button').offsetHeight;
    if (box.bottom > area.bottom) strip.scrollTop += box.bottom - area.bottom;
    else if (box.top < area.top + header) strip.scrollTop += box.top - area.top - header;
  } else {
    const bottom = Math.min(area.bottom, bottomBarTop(), (window.visualViewport?.height ?? innerHeight) + (window.visualViewport?.offsetTop ?? 0));
    form.style.setProperty('--draft-foot', `${Math.max(0, area.bottom - bottom)}px`);
    form.style.top = form.style.paddingTop = '';
    const actions = form.querySelector('.week-board-create-actions'), time = form.querySelector('.calendar-event-time');
    const controls = time.offsetTop + Math.max(time.offsetHeight, actions.offsetHeight);
    const top = Math.max(hoursTop(scroll) - box.top, Math.min(0, bottom - box.top - controls));
    if (top < 0) form.style.top = `${top}px`;
    else form.style.paddingTop = `${top}px`;
  }
}

// Planner and Week share a local draft, explicit submit and an idempotent retry.
// Only the layout sees Week's placeholder. It never enters the project's tasks.
// `showDay` brings a day into view before its form opens, and `showType` shows the type of the new card.
export function calendarCreate(ctx, showDay, showType) {
  const { state, esc, icon, renderView } = ctx;
  let draft = null;
  keepsWork(() => !!(draft?.busy || draft?.title?.trim()));
  const current = d => d && state.view === 'calendar' && state.project?.id === d.project;
  const host = () => document.querySelector('[data-calendar-create]');
  const observer = new ResizeObserver(fitWeekDraft);
  window.visualViewport?.addEventListener('resize', fitWeekDraft);
  function open(details) {
    if (draft?.busy) return;
    if (state.data_sources && !newCardProject(state, details.defaults)) return ctx.toast(NO_NEW_CARDS, true);
    showDay(details.day);
    // Selecting another slot changes the schedule of this draft until Save or Cancel.
    const moving = details.week && draft?.week && current(draft);
    draft = moving ? { ...draft, ...details } : { project: state.project.id, title: '', request: randomUUID(), ...details };
    renderView(true);
    focusOnOpen(host()?.elements.title, host()?.querySelector('[data-calendar-create-cancel]'));
  }
  function returnFocus(d, created) {
    let selector;
    if (!d.week) selector = `.week-board-cell[data-calendar-date="${CSS.escape(d.day)}"][data-week-board-value="${CSS.escape(d.value)}"] [data-week-board-add]`;
    else if (created) selector = `[data-calendar-card="${CSS.escape(created.id)}"] .calendar-card-title`;
    else if (d.defaults.start_time) selector = `.calendar-hours-day[data-calendar-date="${d.day}"] [data-hour="${parseInt(d.defaults.start_time, 10)}"]`;
    else selector = `[data-feature="date-task"][data-date="${d.day}"]`;
    // The day can be out of view.
    (liveMatch(selector) || document.querySelector('.calendar-scroll'))?.focus({ preventScroll: true });
  }
  function close() {
    const d = draft;
    if (!current(d) || d.busy) return;
    draft = null;
    renderView(true);
    returnFocus(d);
  }
  document.addEventListener('input', e => {
    if (!draft || !e.target.matches('[data-calendar-create] input')) return;
    draft.title = e.target.value;
    if (draft.week) e.target.form.querySelector('[type="submit"]').disabled = !draft.title.trim() || !!draft.busy;
  });
  document.addEventListener('click', e => {
    const button = e.target.closest('[data-week-board-add]');
    if (button && state.view === 'calendar') {
      const cell = button.closest('.week-board-cell'), field = cell.closest('.week-board').dataset.rows;
      const day = cell.dataset.calendarDate, value = cell.dataset.weekBoardValue;
      open({ day, field, value, defaults: weekBoardCellDefaults(state, day, field, value) });
    } else if (e.target.closest('[data-calendar-create-cancel]')) close();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing || !e.target.closest('[data-calendar-create]') || draft?.busy) return;
    e.preventDefault(); e.stopImmediatePropagation(); close();
  }, true);
  document.addEventListener('submit', async e => {
    const form = e.target.closest('[data-calendar-create]');
    if (!form) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const d = draft;
    if (!current(d) || d.busy) return;
    const title = form.elements.title.value.trim();
    if (!title) { focusOnOpen(form.elements.title, form.querySelector('[type="submit"]')); return; }
    d.title = title; d.busy = true; d.error = '';
    const project = state.data_sources ? newCardProject(state, d.defaults) : null;
    const fields = { ...d.defaults, title, creation_request: d.request, ...(project && { project }) };
    const route = ctx.route('tasks');
    renderView(true);
    try {
      if (project === '') throw new Error(NO_NEW_CARDS); // the last data source went off after this form opened
      const created = await ctx.api(route, { method: 'POST', body: fields });
      if (draft === d) draft = null;
      if (current(d)) {
        showType(created.type);
        await ctx.refresh().catch(error => ctx.toast(error.message, true));
        if (!draft && current(d)) returnFocus(d, created);
      }
    } catch (error) {
      d.busy = false; d.error = error.message;
      if (draft === d && current(d)) {
        renderView(true);
        if (d.week || !liveMatch('[data-calendar-create]')) ctx.toast(d.error, true); // the form can be out of view
        focusOnOpen(host()?.elements.title, host()?.querySelector('[type="submit"]'));
      }
    }
  }, true);
  function editor(hours = '') {
    const { week, title, busy, error } = draft;
    const name = week ? 'Event name' : 'Card title', save = week ? 'Save event' : 'Create card', cancel = week ? 'Cancel event' : 'Cancel new card';
    return `<form data-calendar-create ${week ? 'class="calendar-event-create"' : 'class="week-board-create" data-week-board-create'} aria-label="${week ? 'New event on ' + draft.day : 'New card'}" aria-busy="${!!busy}">
      <input id="${week ? 'calendar-event' : 'week-board-create'}-title" name="title" aria-label="${name}" placeholder="${name}…" value="${esc(title)}" maxlength="300" required ${busy ? 'readonly' : ''}>
      <div class="week-board-create-actions">
        <button type="submit" class="icon-button" aria-label="${save}" title="${save}" ${busy || (week && !title.trim()) ? 'disabled' : ''}>${icon('check')}</button>
        <button type="button" class="icon-button" data-calendar-create-cancel aria-label="${cancel}" title="${cancel}" ${busy ? 'disabled' : ''}>${icon('close')}</button>
      </div>
      ${hours ? `<span class="calendar-event-time">${hours}</span>` : ''}
      ${!week && error ? `<p class="field-hint" role="alert">${esc(error)}</p>` : ''}
    </form>`;
  }
  return {
    // `shown`: the height of the pressed range that the new event takes over.
    startWeek(defaults, shown = 0) {
      open({ week: true, day: defaults.start || defaults.due, defaults });
      const form = host(), block = form?.closest('.calendar-week-draft');
      if (block) unroll(block, Math.max(block.offsetHeight, form.offsetHeight), shown, form.querySelectorAll('input, .week-board-create-actions'));
    },
    draftDay: () => draft?.week ? draft.day : '',
    // The new card of the Planner, if its day is one of `view`: its row stays while it is open.
    boardDraft: (view, field) => current(draft) && !draft.week && draft.field === field && view.includes(draft.day) ? [field === 'tags' ? { tags: draft.value ? [draft.value] : [] } : draft.defaults] : [],
    weekDraft(days) {
      observer.disconnect();
      if (!draft?.week) return;
      if (!current(draft) || !days.includes(draft.day)) { draft = null; return; }
      const color = taskFieldColor(state, 'status', initialStatus(state.config));
      return {
        day: draft.day,
        task: { id: draft.request, ...draft.defaults },
        html: (position, hours) => `<div class="calendar-week-draft" style="--task-field-color:${color};${position}">${editor(hours)}</div>`,
      };
    },
    restoreWeek() {
      queueMicrotask(() => {
        const block = document.querySelector('.calendar-week-draft');
        if (!block) return;
        fitWeekDraft();
        observer.observe(block);
        observer.observe(block.closest('.calendar-scroll'));
      });
    },
    html(day, field, value, name) {
      if (!current(draft) || draft.week || draft.day !== day || draft.field !== field || draft.value !== value)
        return `<button type="button" class="icon-button week-board-add" data-week-board-add aria-label="${esc(`Add card on ${day}${name ? `, ${name}` : ''}`)}" title="Add card">${icon('plus')}</button>`;
      return editor();
    },
  };
}
