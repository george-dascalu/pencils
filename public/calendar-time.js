import { shiftDate, stamp, DAY } from './timeline-dates.js';

export const timeMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const minuteTime = minutes => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const timedCard = task => !!(task.start && task.due && task.start_time && task.due_time);

// A card with one time starts and ends at that minute (F0.25-20).
export const oneTime = task => timedCard(task) && task.start === task.due && task.start_time === task.due_time;
// A card's hours as text, on one day: "15:45 – 16:45", or only "15:45".
export const hoursText = task => !timedCard(task) ? '' : oneTime(task) ? task.start_time : `${task.start_time} – ${task.due_time}`;
const ONE_TIME = 30; // the minutes that a card with one time takes in the day, so a person can read and press it

// Keep each snap at least eight screen pixels apart when the day is zoomed out.
export const calendarTimeStep = hourHeight => [15, 30, 60].find(step => step / 60 * hourHeight >= 8) || 60;

export function calendarTimeResize(task, day, minutes, end, step) {
  const origin = stamp(day) / DAY * 1440;
  const start = stamp(task.start) / DAY * 1440 + timeMinutes(task.start_time);
  const finish = stamp(task.due) / DAY * 1440 + timeMinutes(task.due_time);
  const snapped = origin + Math.max(0, Math.min(1440, Math.round(minutes / step) * step));
  // Clamp against the other endpoint's full date and time, even on another day. A card that is shorter stays as it is.
  const value = end === 'start' ? Math.min(snapped, Math.max(finish - 15, start)) : Math.max(snapped, Math.min(start + 15, finish));
  const offset = value - origin;
  return { [end]: shiftDate(day, Math.floor(offset / 1440)), [`${end}_time`]: minuteTime((value % 1440 + 1440) % 1440) };
}

// The grab offset includes earlier segments of an overnight card. `days`: how many days after its start a person holds it.
export function calendarTimeMove(task, day, minutes, offset, step, days = 0) {
  // Less than half a step from the hour it has, the card keeps its exact minutes (F0.25-29).
  const own = timeMinutes(task.start_time), here = own - days * 1440;
  const start = Math.abs(minutes - offset - here) < step / 2 ? here : Math.round((minutes - offset) / step) * step;
  const duration = (stamp(task.due) - stamp(task.start)) / DAY * 1440 + timeMinutes(task.due_time) - timeMinutes(task.start_time);
  const end = start + duration;
  return { start: shiftDate(day, Math.floor(start / 1440)), due: shiftDate(day, Math.floor(end / 1440)),
    start_time: minuteTime((start % 1440 + 1440) % 1440), due_time: minuteTime((end % 1440 + 1440) % 1440) };
}

// A person moves a card with times by the part of it on the day `held`, and that part goes to `day` (F0.25-29). The start
// stays in its day: no place is before 00:00, and none is after the last step or the start that the card has.
export function calendarTimeCarry(task, held, day, minutes, offset, step) {
  const days = (stamp(held) - stamp(task.start)) / DAY, last = Math.max(1440 - step, timeMinutes(task.start_time));
  return calendarTimeMove(task, day, Math.min(Math.max(minutes - offset, -days * 1440), last) + offset, offset, step, days);
}

// A card with times goes to the all-day row (F0.25-29): `day` is under the day of it that a person holds, and a night is
// one day.
export function calendarAllDay(task, held, day) {
  const minutes = (stamp(task.due) - stamp(task.start)) / DAY * 1440 + timeMinutes(task.due_time) - timeMinutes(task.start_time);
  const more = Math.max(0, Math.ceil(minutes / 1440) - 1), start = shiftDate(day, -Math.min(more, (stamp(held) - stamp(task.start)) / DAY));
  return { start, due: shiftDate(start, more), start_time: null, due_time: null };
}

// A new card starts at the top of the step under the pointer, so it holds the pointer rather than
// starting below it, and a drag covers every step it passes (F0.23-49). A click gives an hour.
export function calendarTimeSelection(day, from, to, step = 15) {
  const cell = value => Math.floor(Math.max(0, Math.min(1439, value)) / step);
  const first = Math.min(cell(from), cell(to)), last = Math.max(cell(from), cell(to));
  const start = first * step, end = Math.min(1440, first === last ? start + 60 : (last + 1) * step);
  return { start: day, due: end === 1440 ? shiftDate(day, 1) : day, start_time: minuteTime(start), due_time: minuteTime(end) };
}

// Wall-clock minutes keep a day's slots stable across daylight-saving changes.
export function hourlySegments(tasks, days) {
  return days.flatMap(day => {
    const segments = tasks.filter(t => timedCard(t) && t.start <= day && t.due >= day).map(task => {
      if (oneTime(task)) {
        const start = Math.min(timeMinutes(task.start_time), 1440 - ONE_TIME);
        return { task, day, start, end: start + ONE_TIME, hours: hoursText(task) };
      }
      const start = task.start === day ? timeMinutes(task.start_time) : 0, end = task.due === day ? timeMinutes(task.due_time) : 1440;
      return { task, day, start, end, hours: `${minuteTime(start)} – ${end === 1440 ? '24:00' : minuteTime(end)}` };
    }).filter(s => s.end > s.start).sort((a,b) => a.start - b.start || b.end - a.end || a.task.id.localeCompare(b.task.id));
    let group = [], ends = [], until = 0;
    const finish = () => { for (const s of group) s.columns = ends.length; group = []; ends = []; };
    for (const s of segments) {
      if (s.start >= until) finish();
      let lane = ends.findIndex(end => end <= s.start);
      if (lane < 0) lane = ends.length;
      ends[lane] = s.end; s.lane = lane; group.push(s);
      until = Math.max(until, s.end);
    }
    finish();
    return segments;
  });
}

// The Week board can group cards by the part of the day they start in (F0.22-48): Morning before
// 12:00, Afternoon until 17:00, then Evening; a card without times is in none (""). Each part's
// hour is where a card moved into it starts.
export const DAYPARTS = [['morning', 'Morning', 540], ['afternoon', 'Afternoon', 780], ['evening', 'Evening', 1080]];
export function daypart(task) {
  if (!timedCard(task)) return '';
  const start = timeMinutes(task.start_time);
  return start < 720 ? 'morning' : start < 1020 ? 'afternoon' : 'evening';
}
// A card moved into a part of the day starts at its hour and keeps its length (a card without times
// gets an hour on its last day); no part ("") takes the times away.
export function daypartChange(task, part) {
  if (!part) return task.start_time || task.due_time ? { start_time: null, due_time: null } : {};
  const at = DAYPARTS.find(([key]) => key === part)?.[2];
  if (at === undefined) throw new Error('Choose a part of the day.');
  const start = task.start || task.due, days = (stamp(task.due || start) - stamp(start)) / DAY * 1440;
  const end = at + days + (timedCard(task) ? timeMinutes(task.due_time) - timeMinutes(task.start_time) : 60);
  return { start, due: shiftDate(start, Math.floor(end / 1440)), start_time: minuteTime(at), due_time: minuteTime(end % 1440) };
}
