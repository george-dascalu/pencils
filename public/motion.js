// The app's motion (F0.24-30): three times and three curves, those of controls.css (test/motion.test.js
// compares them). A thing leaves one step faster than it came, and with reduced motion nothing moves.
export const MOTION = {
  quick: 100, menu: 160, panel: 240,
  easeEnter: "cubic-bezier(0, 0, 0.2, 1)", easeLeave: "cubic-bezier(0.4, 0, 1, 1)", easeMove: "cubic-bezier(0.4, 0, 0.2, 1)",
};
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const strikes = new Set();
let last, circle, struck;

export function installMotion() {
  document.addEventListener("click", (event) => {
    // From the keyboard a press has no place of its own: it is the middle of its control.
    const r = !event.detail && event.target.getBoundingClientRect?.();
    last = { x: r ? r.left + r.width / 2 : event.clientX, y: r ? r.top + r.height / 2 : event.clientY, at: performance.now() };
  }, true);
  document.addEventListener("pointerdown", pressCircle, { capture: true, passive: true });
  // A scroll that starts on a control is no press.
  document.addEventListener("pointercancel", () => circle?.cancel(), true);
}

// A circle grows from the finger over the control under it. It is painted as the control's own
// background, so it keeps to the control's shape and adds nothing to the page.
function pressCircle(event) {
  const el = event.button === 0 && event.target.closest?.("button, summary, .button, [role=option]");
  if (!el || el.matches(":disabled, [aria-disabled=true], .calendar-hour-slot") // there the new event itself opens
     || still() || getComputedStyle(el).backgroundImage !== "none") return;
  // In the control's own pixels: a zoomed board shows its controls smaller or larger.
  const r = el.getBoundingClientRect(), own = el.offsetWidth / r.width || 1;
  const x = (event.clientX - r.left) * own, y = (event.clientY - r.top) * own;
  const reach = `${Math.hypot(Math.max(x, el.offsetWidth - x), Math.max(y, el.offsetHeight - y))}px`;
  // Not in the keyframes: WebKit does not read an animated length there.
  el.style.backgroundImage = `radial-gradient(circle at ${x}px ${y}px, color-mix(in srgb, currentColor var(--press-ink), transparent) var(--press), transparent var(--press))`;
  circle = el.animate([
    { "--press": "0px", "--press-ink": "14%" },
    { "--press": reach, "--press-ink": "14%", offset: 0.7 },
    { "--press": reach, "--press-ink": "0%" },
  ], { id: "press", duration: MOTION.panel, easing: MOTION.easeEnter });
  const clear = () => {
    el.style.backgroundImage = "";
    if (!el.getAttribute("style")) el.removeAttribute("style");
  };
  circle.finished.then(clear, clear);
}

// What a press opens grows from the place of that press, and goes back there (select-menu.css).
export function growFromPress(panel) {
  if (last && performance.now() - last.at < 1000) panel.style.transformOrigin = `${last.x - panel.offsetLeft}px ${last.y - panel.offsetTop}px`;
}

// The next days come in from the right, the days before from the left.
export function stepIn(el, direction) {
  if (el && !still()) el.animate([{ opacity: 0, translate: `${24 * direction}px` }, { opacity: 1, translate: "0px" }], { id: "step", duration: MOTION.menu, easing: MOTION.easeEnter });
}

// A new event opens downwards from the line where it starts: `shown` of its `height` are there already, and then
// its `parts` come in. Clipped and not scaled, so its text keeps its shape.
export function unroll(el, height, shown = 0, parts = []) {
  if (still()) return;
  const edge = (bottom) => ({ clipPath: `inset(-999px -999px ${bottom}px -999px)` }), own = el.offsetHeight;
  if (height - shown > 1) el.animate([edge(own - shown), edge(own - height - 2)], { id: "unroll", duration: MOTION.panel, easing: MOTION.easeEnter });
  for (const part of parts) part.animate([{ opacity: 0 }, { opacity: 1 }], { id: "unroll", duration: MOTION.menu, easing: MOTION.easeEnter });
}

// The line through a title draws in as its card is marked done, in the view that shows it next. A
// rule and not an animation of the element, as the view draws its cards again after the change.
export function strikeTitle(id) {
  if (!struck) document.adoptedStyleSheets = [...document.adoptedStyleSheets, struck = new CSSStyleSheet()];
  const draw = () => struck.replaceSync(strikes.size ? `@media (prefers-reduced-motion: no-preference) { :is(${[...strikes].map((card) => `[data-card="${CSS.escape(card)}"]`)}) :is(.task-title, .calendar-card-title, .week-board-title, strong, span) { animation: title-strike var(--motion-menu) var(--ease-move); } }` : "");
  strikes.add(id);
  draw();
  setTimeout(() => { strikes.delete(id); draw(); }, 500);
}
