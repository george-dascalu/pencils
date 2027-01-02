import { railEdge } from "./layout-tray.js";
import { containPanelScroll } from "./scroll-gestures.js";
import { readSize, writeSize } from "./task-description-resize.js";
import { contextualPopoverSelector } from "./toolbar-scroll.js";
// One task panel for every project view; the board anchors it beside its tools.
// 30% wider than the first 720px (owner request F0.23-13). This device keeps a width chosen with the grip (F0.25-34).
let panelWidth = 936;
export function boardTaskEditor(
  dialog,
  { $, state, closeDialog },
) {
  panelWidth = readSize("card-panel-width") || panelWidth; // at each card: another tab can have a new one
  dialog.classList.add("board-task-editor");
  const onBoard = ["board", "drawing"].includes(state.view);
  const existing = !!dialog.querySelector("#task-form")?.dataset.id;
  const docked = !onBoard && existing;
  dialog.classList.toggle("project-task-editor", docked);
  const draft = dialog.querySelector("#task-form")?.dataset.draftNode;
  dialog.setAttribute(
    "aria-label",
    draft ? "Draft card" : existing ? "Edit project card" : "New project card",
  );
  dialog.setAttribute("aria-modal", "false");
  const close = dialog.querySelector('[data-action="dialog-close"]');
  close.setAttribute("aria-label", existing ? "Close card" : "Close new card");
  const heading = document.createElement("header");
  heading.className = "board-task-editor-heading dialog-head task-editor-head";
  const oldHead = dialog.querySelector(".task-editor-head");
  while (oldHead.firstChild) heading.append(oldHead.firstChild);
  const actions = heading.querySelector('.task-editor-actions');
  dialog.querySelector("#task-form").prepend(heading);
  oldHead.remove();
  dialog.querySelector(".form-status")?.remove();
  const panes = document.createElement("div");
  panes.className = "task-pane-switcher";
  panes.setAttribute("role", "group");
  panes.setAttribute("aria-label", "Card panel");
  // Board, Versions and Comments are one group of icon buttons at every width (F0.23-62); a pressed one
  // pressed again returns to the details.
  if (existing) {
    for (const pane of ["board", "history", "comments"]) {
      const button = actions.querySelector(`[data-feature="task-${pane}"]`);
      button.dataset.editorPane = pane;
      panes.append(button);
    }
    actions.prepend(panes);
  }
  // Beside the details, the open pane's name heads its column on the title's line (F0.23-12); the pane's
  // own heading stays for screen readers.
  const paneTitle = existing ? document.createElement("span") : null;
  if (paneTitle) {
    paneTitle.className = "task-pane-title";
    paneTitle.setAttribute("aria-hidden", "true");
    heading.querySelector(".task-title-row")?.prepend(paneTitle);
  }
  // Duplicate, archive and delete form one group before the close button.
  const more = document.createElement("div");
  more.className = "task-secondary-actions";
  more.setAttribute("role", "group");
  more.setAttribute("aria-label", "Manage card");
  if (existing) {
    more.append(actions.querySelector('[data-feature="task-duplicate"]'), actions.querySelector('[data-feature="task-archive"]'), actions.querySelector('[data-action="task-delete"]'));
    actions.append(more);
  }
  const phone = () => innerWidth <= 600;
  // The card's board (F0.21-76) is its details over the whole app, so it is a page like the phone's.
  const paged = () => phone() || dialog.classList.contains("card-board");
  const activePane = () => dialog.classList.contains('with-task-comments') ? 'comments' : dialog.classList.contains('with-task-history') ? 'history' : dialog.classList.contains('card-board') ? 'board' : 'details';
  const releaseScroll = containPanelScroll(dialog, target => {
    if (phone()) return dialog.querySelector("#task-form");
    const own = target?.closest('.task-comments-panel, .task-history-panel');
    if (own) return own;
    const pane = dialog.dataset.paneLayout === 'compact' && !['details', 'board'].includes(activePane()) ? activePane() === 'comments' ? '.task-comments-panel' : '.task-history-panel' : '.task-editor-content > .dialog-body';
    return dialog.querySelector(pane);
  });
  let releasePage = null;
  function updatePageMode() {
    dialog.classList.toggle("task-editor-page", phone());
    if (paged() === !!releasePage) return;
    dialog.setAttribute("aria-modal", String(paged()));
    if (!paged()) {
      releasePage();
      releasePage = null;
      dialog.querySelector("#task-form").scrollTop = 0;
      return;
    }
    // Keep the underlying workspace mounted, but freeze it while the phone
    // task page owns navigation and scrolling. Fixed body also stops iOS bounce.
    const app = document.querySelector("#app");
    const inert = app.inert;
    const x = scrollX, y = scrollY;
    const root = document.documentElement;
    root.style.setProperty("--task-page-offset", `${-y}px`);
    root.classList.add("task-page-open");
    app.inert = true;
    releasePage = () => {
      app.inert = inert;
      root.classList.remove("task-page-open");
      root.style.removeProperty("--task-page-offset");
      window.scrollTo(x, y);
    };
  }
  function updatePanes(split) {
    const pane = activePane();
    const auxiliary = !split && !['details', 'board'].includes(pane);
    dialog.querySelector(".task-editor-content > .dialog-body").hidden = auxiliary;
    for (const button of panes.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.editorPane === pane));
    if (paneTitle) paneTitle.textContent = split && pane === 'comments' ? 'Comments' : split && pane === 'history' ? 'Versions' : '';
  }
  const touch = matchMedia("(pointer: coarse)");
  // The width of the comments or versions beside the details.
  const beside = () => dialog.dataset.paneLayout === 'split' && activePane() !== 'details' ? 280 : 0;
  // The narrowest details. The 44px buttons of a touch screen need more room to keep the header on one line, so nothing
  // in the card moves (F0.24-74).
  function least() {
    if (beside()) return 620;
    if (!touch.matches) return 360;
    const row = heading.querySelector(".task-editor-header-row"), style = getComputedStyle(row);
    const parts = [...row.children].filter((el) => el !== close).flatMap((el) => el === actions ? [...el.children] : el);
    return Math.max(360, Math.ceil(parts.reduce((sum, el) => sum + el.getBoundingClientRect().width + parseFloat(style.columnGap), parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2)));
  }
  // The widest docked card. On a touch screen the handle has 32px of the page (task-tools.css), also beside that card.
  const most = () => innerWidth - Math.max(0, $(".main")?.getBoundingClientRect().left || 0) - (touch.matches ? 44 : 24);
  function position() {
    if (!dialog.isConnected) return;
    updatePageMode();
    const surface = onBoard ? $("#canvas") : $("#view-content") || $(".help-page");
    const r = surface?.getBoundingClientRect();
    const besideTools = onBoard && r?.width > 600;
    const inset = besideTools ? railEdge(surface) || 76 : 12;
    const available = docked
      ? most()
      : Math.min(innerWidth - 24, (r?.width || innerWidth) - (besideTools ? inset + 14 : 24));
    const split = existing && !phone() && available >= 904;
    if (dialog.dataset.paneLayout !== (split ? 'split' : 'compact')) dialog.dataset.paneLayout = split ? 'split' : 'compact';
    updatePanes(split);
    const auxiliary = beside();
    if (paged()) {
      // iOS keeps the layout viewport tall when the software keyboard opens.
      // Fit both existing and new task panels to the part that is visible.
      const viewport = window.visualViewport;
      Object.assign(dialog.style, {
        left: `${viewport?.offsetLeft || 0}px`,
        top: `${viewport?.offsetTop || 0}px`,
        width: `${viewport?.width || innerWidth}px`,
        height: `${viewport?.height || innerHeight}px`,
      });
      return;
    }
    if (docked) {
      const viewport = window.visualViewport;
      const visibleTop = viewport?.offsetTop || 0;
      const visibleHeight = viewport?.height || innerHeight;
      const minimum = least();
      const width = Math.min(
        Math.max(panelWidth, minimum) + auxiliary,
        available,
      );
      // The handle reports the width shown, which the window may hold below the one chosen.
      dialog.querySelector('.task-panel-resizer')?.setAttribute('aria-valuemin', String(Math.min(minimum, Math.round(width - auxiliary))));
      dialog.querySelector('.task-panel-resizer')?.setAttribute('aria-valuenow', String(Math.round(width - auxiliary)));
      Object.assign(dialog.style, {
        left: `${innerWidth - width - (innerWidth <= 600 ? 0 : 12)}px`,
        top: `${visibleTop + 12}px`,
        width: `${width}px`,
        height: `${Math.max(1, visibleHeight - 24)}px`,
      });
      return;
    }
    // Creation shares the compact board panel in every project view.
    if (!surface) return;
    const width = Math.min(
      680 + auxiliary,
      available,
    );
    const left = Math.max(
      12,
      Math.min(r.left + inset, innerWidth - width - 12),
    );
    const viewport = window.visualViewport;
    const visibleTop = viewport?.offsetTop || 0;
    const visibleBottom = visibleTop + (viewport?.height || innerHeight);
    const top = Math.max(visibleTop + 8, Math.min(r.top + 18, visibleBottom - 240));
    Object.assign(dialog.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${Math.max(1, Math.min(760, visibleBottom - top - 16, r.bottom - top - 16))}px`,
    });
  }
  // Freeze the workspace before the browser focuses the dialog's first control.
  updatePageMode();
  // Nothing focused as it opens, so WebKit's dialog.close() hands focus to nothing: Escape and Close
  // give it back to the card's opener (closeDialog), and a press outside leaves it there (F0.23-20).
  if (!dialog.open) document.activeElement?.blur();
  dialog.show();
  position();
  if (docked) {
    const grip = document.createElement("div");
    grip.className = "task-panel-resizer";
    grip.tabIndex = 0;
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-label", "Resize card panel");
    grip.setAttribute("aria-orientation", "vertical");
    const resize = (width) => {
      const next = Math.max(least(), Math.min(1170, width));
      // A small window gives no choice, or not a wider one. The width chosen before stays then.
      if (least() >= most() || Math.round(Math.min(next, most() - beside())) === shown()) return;
      panelWidth = next;
      position();
    };
    const shown = () => Number(grip.getAttribute("aria-valuenow"));
    grip.setAttribute("aria-valuemax", "1170");
    let drag = null;
    grip.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      if (drag || event.button) return;
      grip.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, width: shown(), on: event.pointerType !== "touch" };
    });
    grip.addEventListener("pointermove", (event) => {
      if (drag?.id !== event.pointerId) return;
      if (!drag.on) { // the first 8px of a finger choose: a swipe up or down is not a resize
        const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
        if (Math.max(dx, dy) < 8 || drag.off) return;
        if (dy > dx) return void (drag.off = true);
        drag.on = true;
        drag.x = event.clientX;
      }
      resize(drag.width + drag.x - event.clientX);
    });
    grip.addEventListener("lostpointercapture", (event) => {
      if (drag?.id !== event.pointerId) return;
      if (shown() !== drag.width) writeSize("card-panel-width", panelWidth);
      drag = null;
    });
    grip.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const before = shown();
      resize(before + (event.key === "ArrowLeft" ? 20 : -20));
      if (shown() !== before) writeSize("card-panel-width", panelWidth);
    });
    dialog.prepend(grip);
    position();
  }
  const observer = new ResizeObserver(position);
  observer.observe(document.querySelector(".main"));
  const classes = new MutationObserver(position);
  classes.observe(dialog, { attributes: true, attributeFilter: ["class"] });
  let viewportFrame;
  const viewportResized = () => {
    position();
    cancelAnimationFrame(viewportFrame);
    viewportFrame = requestAnimationFrame(() => {
      const active = document.activeElement;
      const body = dialog.querySelector(phone() ? "#task-form" : ".task-editor-content > .dialog-body");
      if (!body?.contains(active) || !active.matches('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]') || active.closest(":popover-open")) return;
      const selection = window.getSelection();
      const range = active.isContentEditable && selection?.rangeCount && active.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
      if (range) range.collapse(false);
      let caret = range?.getBoundingClientRect();
      if (caret?.height) { // the text scrolls in its own place
        const text = active.getBoundingClientRect();
        active.scrollTop += Math.max(0, caret.bottom + 8 - text.bottom) || Math.min(0, caret.top - 8 - text.top);
        caret = range.getBoundingClientRect();
      }
      const rect = caret?.height ? caret : active.getBoundingClientRect();
      const visible = body.getBoundingClientRect();
      const visibleTop = phone() && !heading.contains(active) ? Math.max(visible.top, heading.getBoundingClientRect().bottom) : visible.top;
      // Scroll only the task's content, without moving the page or refocusing.
      if (rect.top < visibleTop + 8) body.scrollTop += rect.top - visibleTop - 8;
      else if (rect.bottom > visible.bottom - 8) body.scrollTop += Math.min(rect.bottom - visible.bottom + 8, rect.top - visibleTop - 8);
    });
  };
  window.addEventListener("resize", position);
  window.visualViewport?.addEventListener("resize", viewportResized);
  window.visualViewport?.addEventListener("scroll", position);
  // The phone page scrolls natively. Repositioning the entire editor on each
  // content scroll fights Safari's viewport/keyboard scrolling.
  const scrolled = () => { if (!phone()) position(); };
  document.addEventListener("scroll", scrolled, true);
  const keydown = (event) => {
    if (event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      dialog.querySelector("form").requestSubmit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeDialog(false, { confirmDirty: false });
    }
    event.stopPropagation();
  };
  dialog.addEventListener("keydown", keydown);
  // A press on the page outside the panel closes it as Escape does (owner request, F0.23-20), if it
  // starts there and doesn't drag or open a context menu. It waits for the press's own click, which
  // may open another card here; while a menu or picker from the panel is open the press only closes
  // that. Focus stays where the press put it: handing it back to the card's opener would close what
  // the press opened, such as the date picker a tap opens without focusing its field.
  let press = null, pressTimer = 0;
  const overlay = `${contextualPopoverSelector}:not([data-popup-closing]), .confirm-popover:not([data-popup-closing])`;
  const pressDown = (event) => {
    press = event.isPrimary && event.button === 0 && event.target.closest?.("#app") && !dialog.querySelector(overlay) ? { x: event.clientX, y: event.clientY } : null;
  };
  const pressUp = (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6)
      pressTimer = setTimeout(() => closeDialog(false, { confirmDirty: false, restoreFocus: false }));
    press = null;
  };
  const pressCancel = () => { press = null; };
  addEventListener("pointerdown", pressDown, true);
  addEventListener("pointerup", pressUp, true);
  addEventListener("pointercancel", pressCancel, true);
  addEventListener("contextmenu", pressCancel, true);
  return {
    position,
    destroy() {
      releaseScroll();
      observer.disconnect();
      classes.disconnect();
      dialog.removeEventListener("keydown", keydown);
      removeEventListener("pointerdown", pressDown, true);
      removeEventListener("pointerup", pressUp, true);
      removeEventListener("pointercancel", pressCancel, true);
      removeEventListener("contextmenu", pressCancel, true);
      clearTimeout(pressTimer);
      window.removeEventListener("resize", position);
      cancelAnimationFrame(viewportFrame);
      window.visualViewport?.removeEventListener("resize", viewportResized);
      window.visualViewport?.removeEventListener("scroll", position);
      document.removeEventListener("scroll", scrolled, true);
      releasePage?.();
    },
  };
}
