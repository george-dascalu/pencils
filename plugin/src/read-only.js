// Phase 1 only reads. This file is all that a tab needs for it, and phase 2 removes it. The store refuses each change
// anyway: here the controls that only edit go, a field opens its card, and nothing moves.
export const READ_ONLY_STYLE = `
html[data-tab] :is(.task-reorder-handle, .table-column-grip, .calendar-resize, .date-picker-trigger, .timeline-date-action, #selection-tools, #grid-bulk, details:has(> #grid-bulk)) { display: none !important; }
html[data-tab] :is([data-action="task-new"], [data-action="settings"], [data-action="organisation-settings"], [data-calendar-unscheduled], [data-port], [data-pro="comments"], [data-pro="task-collapse"]) { display: none !important; }
html[data-tab] .board-tool-group:is([aria-label="Tasks"], [aria-label="Create"], [aria-label="Arrange"], [aria-label="History"]) { display: none !important; }
/* A phone takes the tools out of their groups. */
html[data-tab] :is(.board-toolbar, [data-phone-category="add"], #phone-board-add, [data-feature="draw-tool"], [data-action="board-task"]) { display: none !important; }
html[data-tab] :is(.card-menu-fields, [data-card-action]:not([data-card-action="open"], [data-card-action="copy-id"])) { display: none !important; }
html[data-tab] :is([data-row-field], [data-row-dates], [data-task-field], [data-canvas-task-field], [data-canvas-status], [data-canvas-task-date]) { cursor: pointer; }
`;

// The text of this function runs in the frame, before the page. It uses nothing from outside its own body.
export function readOnly() {
  const fields = ".row-fields, .phone-field, [data-row-field], [data-row-dates], [data-task-field], [data-canvas-task-field], [data-canvas-status], [data-canvas-task-date]";
  const cards = ".kanban-card, [data-calendar-card], .capacity-task, .timeline-row, [data-schedule-target], [data-node], [data-edge], [data-edge-end], [data-cell]";
  const hand = '[data-action="board-tool"][data-tool="hand"]', opener = '[data-action="task-open"], [data-pro="task-details"]';
  const near = (event, places) => (event.target.nodeType === 1 ? event.target : event.target.parentElement)?.closest(places);
  const text = (event) => near(event, 'input[type="search"], #search, .canvas-find input'), stop = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  const on = (names, run) => { for (const name of names) addEventListener(name, run, true); };
  let held = false; // a press on a card or an object: the page does not see it move
  on(["pointerdown", "mousedown"], (event) => {
    if (near(event, fields)) return stop(event); // no list of choices opens
    if (event.type === "pointerdown") held = Boolean(near(event, cards)) && !document.querySelector(`${hand}.active`);
  });
  on(["pointermove"], (event) => { if (held) event.stopImmediatePropagation(); });
  on(["pointerup", "pointercancel"], () => { held = false; });
  on(["click"], (event) => {
    if (near(event, "[data-schedule-target]") && !near(event, "button")) return stop(event);
    const field = near(event, fields);
    if (!field) return;
    stop(event);
    for (let one = field.parentElement; one; one = one.parentElement) if (one.querySelector(opener)) return one.querySelector(opener).click();
  });
  on(["dragstart", "drop"], stop);
  on(["paste", "cut", "beforeinput"], (event) => { if (!text(event)) stop(event); });
  on(["dblclick"], (event) => { if (near(event, cards)) stop(event); });
  on(["contextmenu"], (event) => { if (near(event, "#canvas")) stop(event); });
  on(["keydown"], (event) => {
    const { key, ctrlKey, metaKey } = event, keep = ["Tab", "Escape", "Shift", "Control", "Meta", "Alt"].includes(key);
    if (keep || text(event) || !(document.querySelector("#canvas") || near(event, `${fields}, ${cards}`))) return;
    if ((ctrlKey || metaKey) ? /^[acf]$/i.test(key) : /^[ hv+=-]$/i.test(key) || (key === "Enter" && near(event, "button, summary") && !near(event, fields))) return;
    stop(event);
  });
  // A board opens with the hand, so a drag moves the view.
  const watch = new MutationObserver(() => { const one = document.querySelector(hand); if (one) { watch.disconnect(); one.click(); } });
  watch.observe(document, { childList: true, subtree: true });
}
