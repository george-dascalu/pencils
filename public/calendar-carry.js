// How a card moves in Week (F0.25-29): the card itself goes from place to place, and an edge moves the days slowly.
import { MOTION } from "./motion.js";

export const HOLD = 250; // milliseconds that a finger holds a card of Week before it lifts
export const SLIP = 10; // a hand that slips less than this opens the card, and does not move it

// The card glides from its last place to this one.
export function glideFrom(cards, from) {
  if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = cards[0].getBoundingClientRect(), x = from.left - to.left, y = from.top - to.top;
  if (x || y) for (const card of cards) card.animate([{ translate: `${x}px ${y}px` }, { translate: "0px" }], { duration: MOTION.quick, easing: MOTION.easeEnter });
}

// At an edge the days or the hours wait, and then go faster little by little. They go by the clock and not by frames, so
// each screen gives the same speed. `edges`: where they are, or false with the pointer outside the week. `day` and `hour`:
// their sizes in pixels.
const ZONE = 40, WAIT = 250, RAMP = 900, DAYS = 1.5, HOURS = 4; // most days and hours for each second
export function edgeScroll(d, sc, edges, { day, hour }, time = performance.now()) {
  const ms = Math.min(40, time - (d.edgeAt ?? time));
  d.edgeAt = time;
  // From 0 to 1, how deep the pointer is at the edge. A card can lie at the edge itself: only a drag towards it counts.
  const deep = (at, from, edge, way) => {
    const left = way * (edge - at);
    return left < ZONE && way * (at - from) > Math.min(24, way * (edge - from) / 2) ? way * Math.min(1, 1 - left / ZONE) : 0;
  };
  const x = edges && (deep(d.x, d.originX, edges.right, 1) || deep(d.x, d.originX, edges.left, -1));
  const y = edges && d.y >= edges.top && (deep(d.y, d.originY, edges.bottom, 1) || deep(d.y, d.originY, edges.top, -1));
  if (!x && !y) { d.edge = null; return; }
  d.edge ??= { since: time, x: 0, y: 0 };
  const pace = Math.max(0, Math.min(1, (time - d.edge.since - WAIT) / RAMP)) * ms / 1000;
  // A scroll keeps only whole pixels on some screens, so the rest waits for the next frame.
  for (const [name, by, place] of [["x", x * pace * DAYS * day, "scrollLeft"], ["y", y * pace * HOURS * hour, "scrollTop"]]) {
    const all = d.edge[name] + by, whole = Math.trunc(all);
    d.edge[name] = all - whole;
    if (whole) sc[place] += whole;
  }
}
