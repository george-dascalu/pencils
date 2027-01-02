import { cardTile } from "./card-tile.js";
import { sourceReadOnly } from "./source-model.js";
import { bottomBarTop } from "./popover-position.js";
import { calendarTimeSelection, calendarTimeStep, hourlySegments, minuteTime, oneTime, timeMinutes } from './calendar-time.js';
import { repeatLabel } from './task-time-fields.js';
import { shiftDate, isWeekend } from './timeline-dates.js';
import { cardColor, taskFieldColor, taskColorAttributes } from './task-colors.js';
import { typeWord } from './task-types.js';
import { initialStatus } from './workflow-model.js';
import { unroll } from './motion.js';

// The top edge of the hours in view: the day names and the all-day strip stay above them.
export const hoursTop = scroll => scroll.querySelector('.calendar-run-head').getBoundingClientRect().bottom;

// A column of hours for each day. A day out of `view` takes no focus and no press.
export function calendarDaysHTML(tasks, days, { state, esc, icon, assigneeHTML, priorityHTML, statusNames, leadHTML, titleHTML, draft, eventTile, view }) {
  const segments = hourlySegments(tasks, days);
  const fields = task => `<span class="calendar-event-fields field-box"><span class="calendar-event-assignee" title="${esc(task.assignee || 'Unassigned')}">${assigneeHTML(task)}</span><span class="field-chip field-chip-status" ${taskColorAttributes(state,'status',task.status)} title="${esc(statusNames[task.status] || task.status)}">${esc(statusNames[task.status] || task.status)}</span>${priorityHTML(task)}</span>`;
  const grip = (s, end) => {
    const edge = end === 'start' ? s.task.start === s.day : s.task.due === s.day || (s.task.due_time === '00:00' && s.task.due === shiftDate(s.day, 1));
    return edge && !sourceReadOnly(s.task,"due") ? `<button type="button" class="calendar-time-resize" data-calendar-time-end="${end}" aria-label="Adjust ${end === 'start' ? 'start' : 'end'} time for ${esc(s.task.title)}" title="Drag across days to resize. Up/Down adjusts the time and Left/Right changes the day. Click to edit the dates."></button>` : '';
  };
  const event = s => {
    const position = `top:${s.start/1440*100}%;height:${(s.end-s.start)/1440*100}%;left:${s.lane/s.columns*100}%;width:${100/s.columns}%`;
    const { hours } = s, tile = `calendar-timed-card${oneTime(s.task) ? ' one-time' : ''}`;
    if (s.task === draft?.task) return draft.html(`${position};width:calc(${100/s.columns}% - 4px)`, hours);
    if (s.task.data_source) return eventTile(s.task, { className: tile, style: position });
    const id = esc(s.task.id), title = esc(s.task.title), says = [hours, typeWord(state.config, s.task), repeatLabel(s.task)].filter(Boolean).map(text => `, ${esc(text)}`).join('');
    return cardTile(state.config, s.task, "div", tile, `data-calendar-card="${id}" data-id="${id}" style="${position};--task-field-color:${cardColor(state,s.task)}"`, `<button type="button" data-action="task-open" data-id="${id}" class="calendar-card-title" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" title="${title}${says}" aria-label="Open ${title}${says}"><strong>${leadHTML(s.task)}${titleHTML(s.task)}</strong><span class="calendar-event-time">${hours}</span>${fields(s.task)}</button>${grip(s,'start')}${grip(s,'due')}`);
  };
  return days.map(day=>`<div class="calendar-hours-day${isWeekend(day)?' weekend':''}" data-calendar-date="${day}"${view.includes(day)?'':' inert'}>${Array.from({length:24},(_,hour)=>`<button type="button" class="calendar-hour-slot" data-hour="${hour}" aria-label="New card on ${day} at ${minuteTime(hour*60)}"></button>`).join('')}${segments.filter(s=>s.day===day).map(event).join('')}</div>`);
}
// One scroller for both directions: the hours stay on the left, the day names and the all-day strip on top.
export const calendarHoursHTML = (columns, strip) => `<div class="calendar-hours-scroll"><div class="calendar-run"><div class="calendar-run-head"><div class="calendar-run-corner"></div><div class="calendar-all-day-scroll">${strip}</div></div><div class="calendar-hours"><div class="calendar-hour-labels" aria-hidden="true">${Array.from({length:24},(_,hour)=>`<span>${minuteTime(hour*60)}</span>`).join('')}</div>${columns.join('')}</div></div></div>`;

export function calendarHourSelection(ctx, eventControls, startWeek) {
  let selection = null, suppressUntil = 0;
  const minutes = (day, y) => { const r = day.getBoundingClientRect(); return (y-r.top)/r.height*1440; };
  // A mouse sees a faint line at the quarter of an hour where a click starts a card (F0.24-71).
  const QUARTER = 15, line = document.createElement('div'), label = line.appendChild(document.createElement('span'));
  line.className = 'calendar-quarter-line'; line.setAttribute('aria-hidden', 'true');
  // The line, the pressed range and the new event are one thing to the eye (F0.24-78), so they have its colour.
  const colored = el => { el.style.setProperty('--task-field-color', taskFieldColor(ctx.state, 'status', initialStatus(ctx.state.config))); return el; };
  let mouse = null;
  function mark() {
    const free = mouse && !selection && !ctx.state.toolDragging && ctx.state.view === 'calendar';
    const target = free ? document.elementFromPoint(mouse.clientX, mouse.clientY) : null;
    const day = target?.matches('[data-hour]') && !eventControls.hit({ ...mouse, target }) ? target.closest('.calendar-hours-day') : null;
    if (!day) return line.remove();
    const at = minutes(day, mouse.clientY), time = calendarTimeSelection(day.dataset.calendarDate, at, at, QUARTER).start_time;
    line.style.top = `${timeMinutes(time) / 1440 * 100}%`;
    line.toggleAttribute('data-near-midnight', time >= '23:00');
    label.textContent = time;
    if (line.parentElement !== day) day.append(colored(line));
  }
  document.addEventListener('pointermove', event => {
    mouse = event.pointerType === 'mouse' && !event.buttons ? { clientX: event.clientX, clientY: event.clientY } : null;
    mark();
  });
  document.addEventListener('scroll', () => { if (mouse) mark(); }, true);
  document.addEventListener('pointerout', event => { if (!event.relatedTarget) { mouse = null; mark(); } });
  function paint() {
    const d=selection;
    if(!d?.active) return;
    if(!d.day.isConnected) return finish(true);
    d.value=calendarTimeSelection(d.day.dataset.calendarDate,d.from,d.to,d.step);
    const start=Number(d.value.start_time.slice(0,2))*60+Number(d.value.start_time.slice(3));
    const end=d.value.due!==d.value.start?1440:Number(d.value.due_time.slice(0,2))*60+Number(d.value.due_time.slice(3));
    const opens = !d.preview;
    d.preview ||= d.day.appendChild(colored(Object.assign(document.createElement('div'),{className:'calendar-time-selection'})));
    d.preview.style.top=`${start/1440*100}%`; d.preview.style.height=`${(end-start)/1440*100}%`;
    d.preview.textContent=`${d.value.start_time} – ${end===1440?'24:00':d.value.due_time}`;
    if (opens) unroll(d.preview, d.preview.offsetHeight);
  }
  function autoScroll() {
    const d = selection; if (!d?.active) return;
    if (!d.day.isConnected) return finish(true);
    const scroll = d.day.closest('.calendar-hours-scroll'), r = scroll.getBoundingClientRect(), before = scroll.scrollTop;
    if (d.y < hoursTop(scroll) + 24) scroll.scrollTop -= 8;
    else if (d.y > Math.min(r.bottom, bottomBarTop()) - 24) scroll.scrollTop += 8;
    if (scroll.scrollTop !== before) { d.to = minutes(d.day, d.y); paint(); }
    d.frame = requestAnimationFrame(autoScroll);
  }
  function finish(cancel=false) {
    const d=selection; if(!d)return;
    // A quick click comes up before the range has opened: the new event goes on from the part that shows.
    const shown = d.preview ? d.preview.offsetHeight * (d.preview.getAnimations()[0]?.effect.getComputedTiming().progress ?? 1) : 0;
    selection=null; clearTimeout(d.timer); cancelAnimationFrame(d.frame); d.preview?.remove();
    if(d.slot.hasPointerCapture(d.pointer))d.slot.releasePointerCapture(d.pointer);
    // The touch ends on the old slot after pointerup has replaced it. Stop
    // its synthetic click from hitting a new input or button under the finger.
    if (!cancel && d.touch) d.slot.addEventListener('touchend', e => e.preventDefault(), { once: true, passive: false });
    suppressUntil=performance.now()+500;
    if(!cancel && d.day.isConnected) startWeek(calendarTimeSelection(d.day.dataset.calendarDate,d.from,d.to,d.step), shown);
  }
  document.addEventListener('pointerdown',event=>{
    if(selection && event.pointerId!==selection.pointer)return finish(true);
    if (eventControls.hit(event)) return;
    const slot=event.target.closest('[data-hour]');
    if(!slot || event.button!==0 || ctx.state.view!=='calendar')return;
    const day=slot.closest('.calendar-hours-day'), from=minutes(day,event.clientY);
    // A mouse has the line to aim with, so it goes by quarters at every zoom; a finger or a pen by the step of moves and resizes.
    const touch=event.pointerType!=='mouse', step=touch?calendarTimeStep(day.getBoundingClientRect().height/24):QUARTER;
    const d=selection={slot,day,from,to:from,step,pointer:event.pointerId,x:event.clientX,y:event.clientY,touch,active:!touch};
    line.remove();
    if(d.active){event.preventDefault();slot.setPointerCapture(event.pointerId);paint();autoScroll();}
    else d.timer=setTimeout(()=>{if(selection===d){d.active=true;slot.setPointerCapture(d.pointer);paint();autoScroll();}},350);
  },true);
  document.addEventListener('pointermove',event=>{
    const d=selection;if(!d || d.pointer!==event.pointerId)return;
    if(!d.active && Math.hypot(event.clientX-d.x,event.clientY-d.y)>8)return finish(true);
    if(d.active){event.preventDefault();d.y=event.clientY;d.to=minutes(d.day,event.clientY);paint();}
  },true);
  // Touch scrolling remains native until a held finger starts selecting a range.
  document.addEventListener('touchmove',event=>{if(selection?.active)event.preventDefault();},{passive:false,capture:true});
  document.addEventListener('pointerup',event=>{if(selection?.pointer===event.pointerId)finish();},true);
  document.addEventListener('pointercancel',event=>{if(selection?.pointer===event.pointerId)finish(true);},true);
  document.addEventListener('lostpointercapture',event=>{if(selection?.pointer===event.pointerId && event.target===selection.slot)finish(true);},true);
  document.addEventListener('contextmenu',event=>{if(event.target.closest('.calendar-hours-day') && !event.target.closest('input'))event.preventDefault();});
  document.addEventListener('keydown',event=>{if(selection&&event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(true);}},true);
  window.addEventListener('blur',()=>finish(true));
  document.addEventListener('click',event=>{
    if (eventControls.hit(event)) return;
    const slot=event.target.closest('[data-hour]');if(!slot)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(event.detail && performance.now()<suppressUntil)return;
    startWeek(calendarTimeSelection(slot.closest('[data-calendar-date]').dataset.calendarDate,Number(slot.dataset.hour)*60,Number(slot.dataset.hour)*60));
  },true);
}
