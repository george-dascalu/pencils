// The pictures of a tracker. Each place is a percent of the width, so a picture fits its box without code that measures it.
import { addDays, periodStart, shownNumber, shownTrend } from "./tracker-model.js";
import { formatDay } from "./format-date.js";
import { esc } from "./escape.js";

const pc = (part) => `${Number((part * 100).toFixed(2))}%`, px = (value) => Number(value.toFixed(1));
const MOST = 240; // more marks than this lie on each other
/** Round steps for the lines behind a chart, at most five. */
export function ticks(low, high) {
  const span = high - low || Math.abs(high) || 1, power = 10 ** Math.floor(Math.log10(span / 3)), step = [1, 2, 5, 10].map((one) => one * power).find((one) => span / one <= 4);
  const first = Math.floor(low / step + 1e-9), last = Math.max(Math.ceil(high / step - 1e-9), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}
// Each day below a chart has the same form, with the year only where the chart is longer than one.
const axisDays = (days) => days.map((day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", ...(Date.parse(days.at(-1)) - Date.parse(days[0]) > 366 * 86_400_000 ? { year: "numeric" } : { day: "numeric" }) }));
const svg = (height, name, marks) => `<svg class="tracker-svg" width="100%" height="${height}" role="img" aria-label="${esc(name)}">${marks}</svg>`;
const goalLine = (y) => `<line class="tracker-goal" x1="0" x2="100%" y1="${px(y)}" y2="${px(y)}"/>`;
// The numbers at the left, the picture, and three days below it.
const framed = (height, scale, y, picture, days, right = "") => `<div class="tracker-plot" style="--tracker-height:${height}px"><div class="tracker-scale" aria-hidden="true">${scale.map((value) => `<span style="top:${px(y(value))}px">${esc(shownNumber(value))}</span>`).join("")}</div>${picture}<div class="tracker-right" aria-hidden="true">${right}</div><div class="tracker-days-below" aria-hidden="true">${axisDays(days).map((day) => `<span>${esc(day)}</span>`).join("")}</div></div>`;
const grid = (scale, y) => scale.map((value) => `<line class="tracker-grid" x1="0" x2="100%" y1="${px(y(value))}" y2="${px(y(value))}"/>`).join("");

/** points: { at, value, trend } from `from` to `to`, both days. */
export function lineChart({ points, from, to, goal = null, unit = "", name, small = false }) {
  const height = small ? 54 : 168, pad = small ? 6 : 8, every = Math.ceil(points.length / MOST), shown = points.filter((_, i) => (points.length - 1 - i) % every === 0);
  const start = Date.parse(from), length = Math.max(1, Date.parse(addDays(to, 1)) - start), x = (at) => (Date.parse(`${at.slice(0, 10)}T${at.slice(11) || "12:00"}:00Z`) - start) / length;
  const values = [...shown.map(({ value }) => value), ...shown.map(({ trend }) => trend), ...(goal == null || small ? [] : [goal])], scale = small ? [Math.min(...values), Math.max(...values)] : ticks(Math.min(...values), Math.max(...values));
  const low = scale[0], high = scale.at(-1) === low ? low + 1 : scale.at(-1), y = (value) => pad + ((high - value) / (high - low)) * (height - 2 * pad);
  const line = shown.slice(1).map((one, i) => `<line class="tracker-line" x1="${pc(x(shown[i].at))}" y1="${px(y(shown[i].trend))}" x2="${pc(x(one.at))}" y2="${px(y(one.trend))}"/>`).join("");
  const dots = small ? "" : shown.map((one) => `<circle class="tracker-dot" cx="${pc(x(one.at))}" cy="${px(y(one.value))}" r="2.5"><title>${esc(`${formatDay(one.at)}: ${shownNumber(one.value)} ${unit}`.trim())}</title></circle>`).join("");
  const last = shown.at(-1), end = last ? `<circle class="tracker-end" cx="${pc(x(last.at))}" cy="${px(y(last.trend))}" r="4"/>` : "";
  const picture = svg(height, name, `${small ? "" : grid(scale, y)}${goal == null || small ? "" : goalLine(y(goal))}${dots}${line}${end}`);
  if (small) return picture;
  const beside = last ? y(last.trend) : 0, far = goal != null && (!last || Math.abs(y(goal) - beside) > 14);
  return framed(height, scale, y, picture, [0, 0.5, 1].map((part) => addDays(from, Math.round((length / 86_400_000 - 1) * part))),
    `${last ? `<span class="tracker-last" style="top:${px(beside)}px">${esc(shownTrend(last.trend))}</span>` : ""}${far ? `<span style="top:${px(y(goal))}px">Goal</span>` : ""}`);
}

/** list: { start, value } of each period, the last one is now. */
export function barChart({ list, goal = null, unit = "", name, small = false }) {
  const height = small ? 54 : 168, pad = small ? 2 : 8, scale = ticks(0, Math.max(goal || 0, ...list.map(({ value }) => value), 0) || 1), high = small ? Math.max(goal || 0, ...list.map(({ value }) => value), 1) : scale.at(-1);
  const y = (value) => pad + (1 - value / high) * (height - 2 * pad), step = 1 / list.length, wide = step * 0.66;
  // shortcut: a total below 0 has no bar, only its number. Give the scale a part below 0 when someone needs it.
  // The bar goes on below the base line, where the picture ends, so only its top is round.
  const bars = list.map(({ start, value }, i) => `<rect class="tracker-bar${i === list.length - 1 ? " now" : ""}" x="${pc(i * step + (step - wide) / 2)}" width="${pc(wide)}" y="${px(y(value))}" height="${px(value > 0 ? height - pad - y(value) + 4 : 0)}" rx="3"><title>${esc(`${formatDay(start)}: ${shownNumber(value)} ${unit}`.trim())}</title></rect>`).join("");
  const picture = `<div class="tracker-clip" style="height:${height - pad}px">${svg(height - pad, name, `${small ? "" : grid(scale, y)}${bars}${goal ? goalLine(y(goal)) : ""}`)}</div>`;
  return small ? picture : framed(height, scale, y, picture, [list[0], list[Math.floor((list.length - 1) / 2)], list.at(-1)].map(({ start }) => start), goal ? `<span style="top:${px(y(goal))}px">Goal</span>` : "");
}

/** days: the days with an entry. A column is a week, from Monday; `small` is the last 7 days in one row. */
export function dayChart({ days, today, weeks = 16, name, small = false }) {
  const first = small ? addDays(today, -6) : addDays(periodStart(today, "week"), -7 * (weeks - 1)), count = small ? 7 : weeks * 7;
  const cells = Array.from({ length: count }, (_, i) => addDays(first, i)).map((day) => `<i class="${days.has(day) ? "on" : ""}${day > today ? " later" : ""}${day === today ? " now" : ""}" title="${esc(`${formatDay(day)}: ${days.has(day) ? "an entry" : "no entry"}`)}"></i>`).join("");
  return `<div class="tracker-dots${small ? " small" : ""}" role="img" aria-label="${esc(name)}">${cells}</div>${small ? "" : `<div class="tracker-days-below" aria-hidden="true"><span>${esc(axisDays([first])[0])}</span><span>Today</span></div>`}`;
}
