import { positionPopover } from "./popover-position.js";

// One formatting toolbar everywhere. In a document and on a board the groups scroll sideways as a single
// line, snap to whole controls, and show a chevron at an edge with more tools.
export function installToolbarScroll(shell) {
  const scroller = shell?.querySelector(".rich-toolbar");
  if (!scroller) return { update() {}, destroy() {} };
  const edges = {
    start: shell.querySelector('[data-rich-scroll="start"]'),
    end: shell.querySelector('[data-rich-scroll="end"]'),
  };
  function update() {
    const max = scroller.scrollWidth - scroller.clientWidth;
    const start = max > 1 && scroller.scrollLeft > 1;
    const end = max > 1 && scroller.scrollLeft < max - 1;
    shell.classList.toggle("can-scroll-start", start);
    shell.classList.toggle("can-scroll-end", end);
    if (edges.start) edges.start.hidden = !start;
    if (edges.end) edges.end.hidden = !end;
  }
  const step = (direction) =>
    scroller.scrollBy({ left: direction * Math.max(96, scroller.clientWidth * 0.7), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  edges.start?.addEventListener("click", () => step(-1));
  edges.end?.addEventListener("click", () => step(1));
  scroller.addEventListener("scroll", update, { passive: true });
  // Showing a chevron resizes the scroller, so a resize updates on the next frame: within the same
  // one it would loop, which Safari reports as an error.
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  });
  observer.observe(scroller);
  for (const group of scroller.children) observer.observe(group);
  update();
  return {
    update,
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
    },
  };
}

// In a card's text and in comments nothing scrolls (F0.24-98). Each tool is in the row when the row has room for it (F0.25-17): only
// the tools that do not fit go into the "…" menu, in the order of their `data-spill`, and the menu is there only for them.
export function installToolbarFit(shell) {
  const row = shell.querySelector(".rich-toolbar"), groups = row.querySelector(".rich-format-groups");
  const more = row.querySelector(".rich-more-menu"), panel = more.querySelector(".selection-popover");
  const tools = [...row.querySelectorAll("[data-spill]")], order = [...tools].sort((a, b) => a.dataset.spill - b.dataset.spill);
  const places = new Map(); // a tool in the menu → the comment that keeps its place in the row
  const full = () => row.scrollWidth > row.clientWidth;
  function update() {
    const focused = row.contains(document.activeElement) ? document.activeElement : null;
    place();
    if (!focused) return;
    // A button that moves loses the focus. One that is out of sight now gives it to the menu, or to the last tool.
    const next = [focused, more.querySelector("summary"), ...[...tools].reverse()].find((el) => el.getClientRects().length);
    if (next !== document.activeElement) next?.focus({ preventScroll: true });
  }
  function place() {
    for (const [tool, mark] of places) mark.replaceWith(tool);
    places.clear();
    // Measured without the menu, which needs room too. Without the groups (Markdown, Preview) the row has only the buttons of the modes.
    more.parentElement.hidden = true;
    if (groups.classList.contains("hidden") || !full()) {
      more.open = false;
      return floatMenuPanel(more);
    }
    more.parentElement.hidden = false;
    for (const tool of order) {
      if (!full()) break;
      places.set(tool, document.createComment(""));
      tool.replaceWith(places.get(tool));
    }
    panel.append(...tools.filter((tool) => places.has(tool)));
  }
  let frame = 0;
  const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); });
  observer.observe(row);
  update();
  return { update, destroy() { cancelAnimationFrame(frame); observer.disconnect(); } };
}

// Menus inside the scroller open in the top layer so the scroll clip cannot cut them.
export function floatMenuPanel(menu, { width = 200, maxHeight = 320 } = {}) {
  const panel = menu?.querySelector(":scope > .selection-popover");
  if (!panel) return;
  if (!panel.hasAttribute("popover")) panel.setAttribute("popover", "manual");
  if (menu.open) {
    if (!panel.matches(":popover-open")) panel.showPopover();
    positionPopover(panel, menu.getBoundingClientRect(), { width, maxHeight });
  } else if (panel.matches(":popover-open")) panel.hidePopover();
}
