import { MOTION } from "./motion.js";
// The cards, lanes and rows a drag's landing place pushes slide to their new places instead of
// jumping (F0.22-9): measure them, change the page, then slide each by what it moved, less what the
// nearest moving element around it moved (a lane slides as a whole, its cards by what they moved
// within it).
export function slideMoves(elements, change) {
  const tops = new Map(elements.map((el) => [el, el.getBoundingClientRect().top]));
  change();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const moved = new Map(elements.map((el) => [el, tops.get(el) - el.getBoundingClientRect().top]));
  for (const [el, delta] of moved) {
    let around = el.parentElement;
    while (around && !moved.has(around)) around = around.parentElement;
    const own = delta - (moved.get(around) || 0);
    // Only what is on screen needs to slide; added to a slide still running, so nothing jumps. Under
    // half a pixel is rounding left by moving with its lane (F0.22-19), not a move of its own.
    if (Math.abs(own) >= 0.5 && tops.get(el) < innerHeight && tops.get(el) > -el.offsetHeight)
      el.animate([{ transform: `translateY(${own}px)` }, { transform: "translateY(0)" }], { duration: MOTION.menu, easing: MOTION.easeMove, composite: "add" });
  }
}
