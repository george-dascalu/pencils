import { positionPopover } from "./popover-position.js";
import { phoneBoardTools } from "./phone-board-tools.js";
import { mountLayoutTray, removeLayoutTray, positionLayoutTray, tabBar } from "./layout-tray.js";
import { fieldOn, viewOn } from "./card-fields.js";
// Group the existing controls without replacing their handlers or save state.
export function projectLayout(ctx) {
  const { $, state, icon, label, taskViews, planningViews, openView, openSelectMenu } = ctx;
  const narrow = matchMedia("(max-width: 600px)");
  const phoneBoard = phoneBoardTools({ icon, state });
  let moved = [], compact = null, keep = null;
  // Moving a control takes the keyboard off it: remember it, and its caret, for compactToolbar to put
  // back within this repaint.
  function remember() {
    const active = document.activeElement;
    if (!active || active === document.body || keep) return;
    keep = { active, range: active.matches?.("input") ? [active.selectionStart, active.selectionEnd] : null };
    setTimeout(() => (keep = null));
  }
  function restoreToolbar() {
    if (moved.some(([element]) => element.contains(document.activeElement))) remember();
    if (compact?.isConnected) state.mobileViewOptions = compact.open;
    const tools = $(".topbar-view-tools"), kept = [];
    for (const [element, slot] of moved) {
      // The iPad's top-bar search stays put while it's being typed in, as each key repaints the
      // view: moving it would put the on-screen keyboard away (topBarTools).
      if (tools?.contains(element) && element.matches(".search") && element.contains(document.activeElement) && slot.isConnected) {
        kept.push([element, slot]);
        continue;
      }
      if (element.matches("details[data-expanded]")) {
        element.removeAttribute("data-expanded");
        element.open = false;
      }
      if (slot.isConnected) slot.replaceWith(element);
      else element.remove();
    }
    moved = kept;
    compact?.remove();
    compact = null;
    $("[data-sort-menu]")?.remove();
    removeLayoutTray();
    if (!kept.length) lowerTools();
  }
  // Puts back what the top bar still holds, once it no longer shows a view's tools.
  function lowerTools() {
    for (const [element, slot] of moved) slot.isConnected ? slot.replaceWith(element) : element.remove();
    moved = [];
    $(".topbar-view-tools")?.remove();
    $("#view-toolbar")?.removeAttribute("data-empty");
  }
  const sortIcons = { created: "clock", key: "task", title: "case-sensitive", parent: "tree", assignee: "person", priority: "flag", due: "calendar", status: "status" };
  // Focus (and the caret) go back where they were: on the control itself or, if a repaint replaced
  // it, on its replacement.
  function compactToolbar() {
    remember();
    arrangeToolbar();
    const { active, range } = keep || {};
    keep = null;
    const target = active?.isConnected ? active : active?.id && document.getElementById(active.id);
    if (target && document.activeElement !== target) {
      target.focus({ preventScroll: true });
      if (range?.[0] != null && target.value?.length >= range[1]) target.setSelectionRange(...range);
    }
  }
  function arrangeToolbar() {
    restoreToolbar();
    const ipad = tabBar.matches && !narrow.matches;
    if (!(ipad && taskViews.includes(state.view))) lowerTools();
    phoneBoard.sync();
    boardAppearance();
    if (!narrow.matches || state.view === "documents") starBeforeTitle();
    // Desktop boards use the header's spare right side; touch keeps its existing toolbar.
    if (state.view === "board" && !tabBar.matches && !window.pencilsHost && $("#canvas")) { // a tab of Obsidian has no header of its own
      moveTo($("#view-toolbar > .board-toolbar"), el => $(".topbar .top-actions").append(el));
      $("#view-toolbar")?.setAttribute("data-empty", "");
    }
    const toolbar = $(".toolbar-left") || $(".board-toolbar");
    if (!toolbar) return;
    // Sorting is an icon button that opens the (hidden) select's options: beside the view's
    // other controls, or beside View options on phones.
    const sort = $("#sort"), sortButton = toolbar.classList.contains("toolbar-left") && taskViews.includes(state.view) && sort && !sort.closest("[hidden]") ? document.createElement("button") : null;
    if (sortButton) {
      // The button wears the active sort's icon, with an arrow for its direction, which the menu
      // shows too, as Table's column headers do; Manual order is no sort.
      const active = sort.value !== "order", up = state.sortDir === 1;
      const name = `Sort: ${sort.selectedOptions[0]?.text || ""}${active && !up ? ", reversed" : ""}`;
      for (const option of sort.options) option.label = option.selected && active ? `${option.text} ${up ? "↑" : "↓"}` : option.text;
      sortButton.type = "button";
      sortButton.id = "sort-button"; // keeps focus here when choosing a sort rebuilds the toolbar
      sortButton.className = `icon-button${active ? " sort-active" : ""}`;
      sortButton.setAttribute("data-sort-menu", "");
      sortButton.setAttribute("aria-label", name);
      sortButton.title = name;
      sortButton.setAttribute("aria-haspopup", "listbox");
      sortButton.innerHTML = active
        ? `${icon(sortIcons[sort.value] || "sort")}<span class="sort-direction" aria-hidden="true">${icon(up ? "up" : "down")}</span>`
        : icon("sort");
      sortButton.firstElementChild.insertAdjacentHTML("afterend", '<span class="tool-label" aria-hidden="true">Sort</span>');
      sortButton.addEventListener("click", () => {
        const select = $("#sort");
        if (select && !select.hidden) openSelectMenu?.(select, sortButton);
      });
    }
    // Keep the values visible outside the menu, using the same controls to clear them.
    const activeFilters = showActiveFilters(toolbar);
    // A view's options that narrow its cards (Capacity's Scope and Team) count as filters while set.
    const filtersSummary = toolbar.querySelector(':scope > details.board-menu[data-board-menu="filters"] > summary');
    if (filtersSummary) filtersBadge(filtersSummary, activeFilters);
    if (!narrow.matches) {
      // Sort sits right after Filters, looking like it (F0.21-92): the task views' button, or Table's Sort menu.
      const filtersMenu = toolbar.querySelector(':scope > details.board-menu[data-board-menu="filters"]');
      if (sortButton) (filtersMenu || sort).after(sortButton);
      // Card IDs follows Sort, or Filters where there's no sort (F0.22-61).
      const ids = toolbar.querySelector(":scope > .card-ids-control"), sources = toolbar.querySelector(':scope > [data-board-menu="data-sources"]');
      if (sources && filtersMenu) (sortButton || filtersMenu).after(sources);
      if (ids && (sortButton || filtersMenu)) (sortButton || filtersMenu).after(ids);
      if (filtersMenu && state.view === "table") moveTo($('.table-view-tools > [data-board-menu="table-sorts"]'), (el) => filtersMenu.after(el));
      // A view's less-used options (Capacity's Measure, Scope and Team) wait in Filters, keeping the
      // toolbar to one row; phones list them in View options.
      const filters = toolbar.querySelector(':scope > details.board-menu[data-board-menu="filters"] > .board-menu-panel');
      const footer = filters?.querySelector(":scope > .menu-footer");
      if (filters) for (const option of document.querySelectorAll("#view-toolbar .view-controls [data-filters-option]")) moveTo(option, (el) => (footer ? footer.before(el) : filters.append(el)));
      trayLayouts();
      if (tabBar.matches && taskViews.includes(state.view) && !window.pencilsHost) topBarTools(toolbar, sortButton); // a tab of Obsidian has no top bar
      afterFilters(toolbar);
      return;
    }
    if (toolbar.classList.contains("board-toolbar")) {
      // Board actions already live in Tools; an extra View options would contain only save feedback.
      const tools = toolbar.querySelector('[data-board-menu="tools"] > .board-menu-panel');
      if (tools) for (const el of toolbar.querySelectorAll(':scope > .board-save, :scope > [data-feature=recovery]')) moveTo(el, el => tools.append(el));
      return;
    }
    compact = document.createElement("details");
    compact.className = "mobile-view-options";
    compact.open = !!state.mobileViewOptions;
    // An icon button like sort beside it (task views), counting active filters as the Filters menu does.
    const count = Number(toolbar.querySelector('[data-board-menu="filters"] > summary > .filter-count')?.textContent || 0);
    const name = `View options${count ? ` (${count} ${count === 1 ? "filter" : "filters"} active)` : ""}`;
    compact.innerHTML = `<summary class="icon-button${count ? " filter-active" : ""}" aria-label="${name}" title="${name}">${icon("filter")}${count ? `<span class="filter-count" aria-hidden="true">${count}</span>` : ""}</summary><div class="mobile-view-options-panel" aria-label="View options"><header><strong>View options</strong><button type="button" class="icon-button" aria-label="Close view options">${icon("close")}</button></header></div>`;
    const panel = compact.lastElementChild;
    const selectors = ".toolbar-left > .filter:not(#sort), .toolbar-left > .board-menu, .toolbar-left > .card-ids-control, .toolbar-left > .bookmark-button, .toolbar-right, .table-view-tools, .grid-tools, #view-toolbar [data-phone-options], #view-content [data-phone-options]";
    for (const element of document.querySelectorAll(selectors)) {
      const slot = document.createComment("view control position");
      element.before(slot);
      moved.push([element, slot]);
      panel.append(element);
    }
    trayLayouts();
    // Phones list the filters directly instead of behind a Filters dropdown (PEN-9).
    for (const details of panel.querySelectorAll('details.board-menu:is([data-board-menu="filters"], [data-board-menu="data-sources"])')) {
      details.open = true;
      details.dataset.expanded = "true";
    }
    // People filter more often than they change the data sources.
    const [filters, sources] = ["filters", "data-sources"].map((name) => panel.querySelector(`:scope > [data-board-menu="${name}"]`));
    if (filters && sources) filters.after(sources);
    // Clear filters sits left of Close as an icon (T34); the filters' own footer keeps it on wider screens.
    if (panel.querySelector('[data-action="filters-reset"]'))
      panel.querySelector("header button").insertAdjacentHTML("beforebegin", `<button type="button" class="icon-button" data-action="filters-reset" aria-label="Clear filters" title="Clear filters">${icon("eraser")}</button>`);
    toolbar.append(compact);
    if (sortButton) toolbar.append(sortButton);
    const active = toolbar.querySelector(":scope > .active-filters");
    if (active) toolbar.append(active);
    afterFilters(toolbar);
    compact.addEventListener("toggle", event => {
      if (event.target !== compact) return;
      state.mobileViewOptions = compact?.open;
      positionCompact();
    });
    panel.querySelector('header button[aria-label="Close view options"]').onclick = closeCompact;
    positionCompact();
  }
  function afterFilters(toolbar) {
    const filters = toolbar.querySelector(':scope > .mobile-view-options, :scope > [data-board-menu="filters"]');
    if (filters) for (const control of document.querySelectorAll('.view-controls [data-after-filters]')) moveTo(control, el => filters.after(el));
  }
  // iPad (owner request, 30 Oct 2026): a task view's search, filters and sort sit in the middle of
  // the top bar, which the bottom bar's view tabs leave empty. The toolbar row keeps the view's
  // other controls, or goes when none are left.
  function topBarTools(toolbar, sortButton) {
    const title = $(".topbar .breadcrumb strong");
    if (!title) return;
    let tools = $(".topbar .topbar-view-tools");
    if (!tools) {
      tools = document.createElement("div");
      tools.className = "topbar-view-tools";
      title.closest(".breadcrumb").after(tools);
    }
    moveTo(toolbar.querySelector(":scope > .search"), (el) => tools.append(el));
    moveTo(toolbar.querySelector(':scope > details.board-menu[data-board-menu="filters"]'), (el) => tools.append(el));
    // Sort follows Filters here too, then Card IDs; Table's menu already left its slot, so it just moves along.
    if (sortButton) tools.append(sortButton);
    moveTo(toolbar.querySelector(":scope > .card-ids-control"), (el) => tools.append(el));
    const tableSort = toolbar.querySelector(':scope > [data-board-menu="table-sorts"]');
    if (tableSort) tools.append(tableSort);
    moveTo(toolbar.querySelector(':scope > [data-board-menu="data-sources"]'), (el) => tools.append(el));
    // Tree's one control goes with them: a row for it alone would take its height from the tree.
    moveTo($("#view-toolbar .view-controls > .tree-cycle-control"), (el) => tools.append(el));
    moveTo(toolbar.querySelector(":scope > .active-filters"), (el) => tools.append(el));
    const row = $("#view-toolbar");
    row?.toggleAttribute("data-empty", ![...row.querySelectorAll(".toolbar > * > *")].some((el) => el.getClientRects().length));
  }
  // Every view's bookmark star sits before the title, on desktop and iPad (owner requests, 31 Oct and
  // 1 Nov 2026); phones show a title, with the star before it, only for an open document (F0.21-87).
  function starBeforeTitle() {
    const title = $(".topbar .breadcrumb strong");
    if (title) moveTo($("#view-toolbar .bookmark-button, .board-toolbar > .bookmark-button, .document-heading > .bookmark-button"), (el) => title.before(el));
  }
  // Documents skip the toolbar pass, which would remove their tray, so they place their star here;
  // an earlier document's star goes with its heading.
  function documentStar() {
    lowerTools();
    starBeforeTitle();
  }
  function boardAppearance() {
    const button = $("#expanded-board-settings"), tools = $('.board-toolbar > [data-board-menu="tools"]');
    if (!button) return;
    if (!tabBar.matches && !window.pencilsHost && !$("#canvas.board-expanded") && tools) tools.before(button);
    else if (!button.closest(".phone-board-row")) $(".board-controls")?.append(button);
  }
  // Moves a control, leaving a marker for restoreToolbar to put it back.
  function moveTo(element, place) {
    if (!element) return;
    const slot = document.createComment("view control position");
    element.before(slot);
    moved.push([element, slot]);
    place(element);
  }
  // Tasks and Planning layouts move to a tray above the bottom bar, opened by tapping the open
  // tab again.
  function trayLayouts() {
    const switcher = $(".toolbar-left > .view-layout-switcher");
    if (!switcher || !$(".tabs .tab.active")) return;
    const slot = document.createComment("view control position");
    switcher.before(slot);
    moved.push([switcher, slot]);
    mountLayoutTray(switcher, trayOpen());
  }
  // The tray belongs to the view it was opened on, so leaving that view (or going Back) closes it.
  const trayOpen = () => !!state.layoutTray && state.layoutTray === state.view;
  let trayCloseTimer;
  function setLayoutTray(open) {
    state.layoutTray = open ? state.view : null;
    const tray = $(".layout-tray");
    clearTimeout(trayCloseTimer);
    if (tray) {
      const animate = !open && !tabBar.matches && tray.hasAttribute("data-open") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      tray.toggleAttribute("data-closing", animate);
      tray.toggleAttribute("data-open", open);
      tray.inert = !open;
      // Keep the exit paintable in engines without discrete display transitions.
      if (animate) trayCloseTimer = setTimeout(() => tray.removeAttribute("data-closing"), parseFloat(getComputedStyle(tray).transitionDuration) * 1000 + 20);
    }
    $('.tabs .tab[aria-controls="layout-tray"]')?.setAttribute("aria-expanded", String(open));
    if (open) positionLayoutTray();
  }
  // Tapping the open tab toggles the tray (app.js leaves the open view as it is); choosing from
  // it or tapping anywhere else closes it.
  document.addEventListener("click", (event) => {
    if (event.target.closest('.tabs .tab[aria-controls="layout-tray"]')) setLayoutTray(!trayOpen());
    else if (trayOpen() && (event.target.closest(".layout-tray button") || !event.target.closest(".layout-tray"))) setLayoutTray(false);
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && !tabBar.matches && event.target.matches('.tabs .tab[aria-controls="layout-tray"]')) {
      event.preventDefault();
      setLayoutTray(true);
      $(".layout-tray button")?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== "Escape" || state.dialog || state.menu || !$(".layout-tray[data-open]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setLayoutTray(false);
    $('.tabs .tab[aria-controls="layout-tray"]')?.focus({ preventScroll: true });
  }, true);
  function closeCompact() {
    if (!compact?.open) return;
    compact.open = state.mobileViewOptions = false;
    compact.querySelector("summary").focus({ preventScroll: true });
  }
  function positionCompact() {
    if (compact?.open) positionPopover(compact.lastElementChild, compact.querySelector("summary").getBoundingClientRect(), { width: 360, maxHeight: 600 });
  }
  narrow.addEventListener("change", compactToolbar);
  tabBar.addEventListener("change", compactToolbar);
  window.addEventListener("resize", positionCompact);
  window.addEventListener("resize", positionLayoutTray);
  document.addEventListener("click", event => {
    const inside = event.composedPath().some(el => el.classList?.contains("mobile-view-options"));
    if (compact?.open && !inside && !event.target.closest(".select-menu,.date-picker-popover,.task-dates-popover,.range-popover,#dialogs")) {
      compact.open = state.mobileViewOptions = false;
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && compact?.open && compact.contains(event.target) && !event.defaultPrevented && !event.target.closest(".board-menu[open]:not([data-expanded])")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeCompact();
    }
  }, true);
  function menu(host, key, title) {
    let el = host.querySelector(`[data-board-menu="${key}"]`);
    if (!el) {
      host.insertAdjacentHTML(
        "beforeend",
        `<details class="board-menu" data-board-menu="${key}"><summary id="board-menu-${key}">${title}<svg class="icon menu-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></summary><div class="board-menu-panel"></div></details>`,
      );
      el = host.lastElementChild;
    }
    return el.querySelector(".board-menu-panel");
  }
  // A board menu whose summary is an icon, named for screen readers and in its tooltip.
  function iconMenu(host, key, title, glyph) {
    const panel = menu(host, key, title), summary = panel.parentElement.querySelector("summary");
    if (!summary.classList.contains("icon-summary")) {
      summary.className = "icon-summary";
      summary.setAttribute("aria-label", title);
      summary.title = title;
      summary.innerHTML = icon(glyph);
    }
    host.append(panel.parentElement);
    return panel;
  }
  function move(panel, selector) {
    const el = $(selector);
    if (el) panel.append(el);
  }
  function projectHeader() {
    restoreToolbar();
    if (!state.project || !$(".tabs")) return;
    const queryHost = $(".toolbar-left");
    $(".toolbar-left > .view-layout-switcher")?.remove();
    const taskLayout = taskViews.includes(state.view);
    const layouts = (taskLayout ? taskViews : planningViews.includes(state.view) ? planningViews : []).filter((view) => viewOn(state.config, view));
    if (queryHost && layouts.length > 1)
      queryHost.insertAdjacentHTML("afterbegin", `<div class="view-layout-switcher ${taskLayout ? "task" : "planning"}-view-switcher" role="group" aria-label="${taskLayout ? "Tasks" : "Planning"} layout">${layouts.map((view) => `<button type="button" data-action="view" data-view="${view}" aria-label="${label(view)}" aria-pressed="${state.view === view}" title="${label(view)} layout">${icon(view)}<span>${label(view)}</span></button>`).join("")}</div>`);
    const toolbar = $(".toolbar-left");
    const advanced = $(".advanced-filters");
    if (toolbar && advanced) {
      const panel = menu(toolbar, "filters", "");
      const primaryFilters = ["filter-type", "filter-status"].map(id => document.getElementById(id)).filter(Boolean);
      panel.replaceChildren(...advanced.children);
      advanced.remove();
      // Shared filters keep the same location in Tasks and Planning layouts.
      for (const control of primaryFilters) {
        const field = document.createElement("label");
        field.className = "field";
        field.textContent = control.id === "filter-status" ? "Status" : "Type";
        field.append(control);
        panel.prepend(field);
      }
      const summary = panel.parentElement.querySelector("summary");
      summary.className = "icon-summary";
    }
    restoreMenus();
    compactToolbar();
  }
  // Grouping, sort and Measure change presentation, so they are not filter chips.
  function showActiveFilters(toolbar) {
    toolbar.querySelector(":scope > .active-filters")?.remove();
    if (!toolbar.querySelector('[data-board-menu="filters"]')) return [];
    const fields = [
      ["filter-status", "Status", "all", "status"], ["filter-type", "Type", "all", "type"],
      ["filter-project", "Data source", ""], ["filter-assignee", "Assignee", "", "assignee"], ["filter-priority", "Priority", "", "priority"], ["filter-tag", "Tags", "", "tags"],
      ["filter-due", "Deadline", "", "due"], ["filter-completion", "Completion", "", "status"],
      ["filter-blocked", "Blocked", false], ["filter-archived", "Include archived", false],
      ["capacity-scope", "Scope", "project"], ["capacity-team", "Team", ""],
      ...(state.config.fields || []).map(field=>[`filter-custom-${field.id}`,field.name,'',null,true]),
    ];
    const active = fields.flatMap(([id, name, reset, field, showName]) => {
      const control = document.getElementById(id);
      if (!control || (field && !fieldOn(state.config, field))) return [];
      const checkbox = control.type === "checkbox", selectedOptions = control.multiple ? [...control.selectedOptions] : null;
      const value = selectedOptions ? selectedOptions.map(option=>option.value).join(', ') : checkbox ? control.checked : control.value;
      if (value === reset) return [];
      const selected = selectedOptions ? selectedOptions.map(option=>option.text).join(', ') : control.selectedOptions?.[0]?.text;
      const description = checkbox ? name : `${name}: ${selected || value}`;
      // Known choices read clearly by themselves; free text keeps its field name.
      return [{ id, reset, text: showName || selectedOptions ? description : selected || description, description }];
    });
    if (!active.length) return active;
    const group = document.createElement("div");
    group.className = "active-filters";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Active filters");
    for (const { id, text, description } of active) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button active-filter";
      button.dataset.activeFilter = id;
      button.setAttribute("aria-label", `Remove ${description} filter`);
      button.title = `Remove ${description} filter`;
      const name = document.createElement("span");
      name.textContent = text;
      button.append(name);
      button.insertAdjacentHTML("beforeend", icon("close"));
      group.append(button);
    }
    group.addEventListener("click", event => {
      const button = event.target.closest("[data-active-filter]");
      const index = active.findIndex(item => item.id === button?.dataset.activeFilter);
      if (index < 0) return;
      const { id, reset } = active[index], control = document.getElementById(id);
      if (!control) return;
      if (control.multiple) for (const option of control.options) option.selected = false;
      else if (control.type === "checkbox") control.checked = reset;
      else control.value = reset;
      control.dispatchEvent(new Event("change", { bubbles: true }));
      const remaining = [...document.querySelectorAll(".active-filters > button")];
      (remaining[Math.min(index, remaining.length - 1)] || $(".mobile-view-options > summary") || $('[data-board-menu="filters"] > summary'))?.focus({ preventScroll: true });
    });
    toolbar.querySelector('[data-board-menu="filters"]').after(group);
    return active;
  }
  // Filters retains its count, with the named filters in its hover details too.
  function filtersBadge(summary, active) {
    const count = active.length;
    const name = `Filters${count ? ` (${count} active)` : ""}`;
    summary.setAttribute("aria-label", name);
    summary.title = active.length ? `${name}: ${active.map(item => item.description).join("; ")}` : name;
    summary.innerHTML = `${icon("filter")}<span class="tool-label" aria-hidden="true">Filters</span>${count ? `<span class="filter-count" aria-hidden="true">${count}</span>` : ""}`;
  }
  function render() {
    restoreToolbar();
    const toolbar = $(".board-toolbar");
    if (!$("#canvas") || !toolbar) return;
    // Boards are chosen and created in the sidebar (board-explorer.js), so the bar starts with the save state.
    if ($("#board-save")) toolbar.append($("#board-save"));
    if ($("#canvas-presence")) toolbar.append($("#canvas-presence"));
    // The right side matches the document bar: the star and Board tools (⋯), which leads with
    // Present and Board session, then Activity, History and Local checkpoints (T28).
    const star = toolbar.querySelector(":scope > .bookmark-button");
    if (star) toolbar.append(star);
    const tools = iconMenu(toolbar, "tools", "Board tools", "more");
    move(tools, '[data-action="board-rename"]');
    // Dynamic tools are recreated on each board render; remove their old copies.
    for (const el of [...tools.children]) if (!el.dataset.action && !el.dataset.boardPersistent) el.remove();
    const extras = $("#canvas-extras");
    if (extras) {
      const group = (home) => [...extras.children].filter((el) => el.dataset.menuHome === home);
      const divider = () => { const el = document.createElement("span"); el.className = "board-menu-divider"; el.setAttribute("role", "separator"); return el; };
      tools.prepend(...group("session"), divider(), ...group("history"), divider());
      for (const el of [...extras.children]) tools.append(el);
    }
    extras?.remove();
    // Items kept across renders (data-board-persistent) stay at the end of the menu.
    tools.append(...tools.querySelectorAll(":scope > [data-board-persistent]"));
    const recovery = toolbar.querySelector('[data-feature="recovery"]');
    if (recovery) toolbar.append(recovery);
    restoreMenus();
    compactToolbar();
  }
  function positionMenus() {
    for (const details of document.querySelectorAll(".board-menu[open]:not([data-expanded])")) {
      const panel = details.querySelector(".board-menu-panel");
      panel.style.position = "fixed";
      const anchor = details.querySelector("summary").getBoundingClientRect(),
        toolbar = details
          .closest(".table-view-tools,.toolbar-left,.board-toolbar")
          ?.getBoundingClientRect();
      // The tool bar's Insert menu opens beside the bar, level with its button where it fits.
      const bar = details.closest(".board-tools")?.getBoundingClientRect();
      if (bar) positionPopover(panel, { left: bar.right + 8, top: anchor.top, bottom: anchor.top }, { width: 240, maxHeight: 240, gap: 0 });
      else positionPopover(
        panel,
        {
          left: anchor.left,
          top: toolbar ? Math.min(anchor.top, toolbar.top) : anchor.top,
          bottom: toolbar
            ? Math.max(anchor.bottom, toolbar.bottom)
            : anchor.bottom,
        },
        { width: details.classList.contains("table-header-menu") ? 240 : 320, maxHeight: 640 },
      );
    }
  }
  document.addEventListener(
    "toggle",
    (e) => {
      if (e.target.matches(".board-menu")) positionMenus();
    },
    true,
  );
  // Placed as soon as a menu opens, before it is drawn: the toggle event comes a task later, after a
  // frame may already show the menu where it would overflow the page.
  new MutationObserver((records) => {
    if (records.some((r) => r.target.matches(".board-menu[open]"))) positionMenus();
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open"] });
  window.addEventListener("resize", positionMenus);
  window.addEventListener("scroll", positionMenus, true);
  window.visualViewport?.addEventListener("resize", positionMenus);
  function restoreMenus() {
    document.querySelectorAll(".board-menu").forEach((el) => {
      el.open = el.dataset.boardMenu === state.headerMenu;
    });
    requestAnimationFrame(positionMenus);
  }
  document.addEventListener("change", (event) => {
    if (event.target.id === "project-view-switcher") {
      openView(event.target.value);
      const switcher = $("#project-view-switcher");
      switcher.value = taskViews.includes(state.view) ? "tasks" : planningViews.includes(state.view) ? "planning" : state.view;
      switcher.focus({ preventScroll: true });
    }
  });
  // A disclosure opened by hand fades in (project-layout.css); one a re-render recreates open does not.
  document.addEventListener("click", (event) => {
    const menu = event.target.closest("summary")?.parentElement;
    if (menu?.matches(".board-menu, .mobile-view-options, .selection-menu, .comment-emoji-menu, .document-search-options")) menu.setAttribute("data-user-open", "");
  }, true);
  // Native disclosures support keyboard activation and keep controls reachable.
  document.addEventListener(
    "click",
    (event) => {
      const el = event.target.closest(".board-menu");
      if (el && event.target.closest("summary")) {
        state.headerMenu = el.open ? null : el.dataset.boardMenu || null;
        document.querySelectorAll(".board-menu[open]:not([data-expanded])").forEach((other) => {
          if (other !== el) other.open = false;
        });
        // Position after the native disclosure toggles, before its first paint.
        requestAnimationFrame(() => {
          positionMenus();
          // In View options on a phone the menu opens in the list, often below its visible end.
          if (el.open && el.closest(".mobile-view-options-panel")) el.scrollIntoView({ block: "nearest" });
        });
      }
      if (!el) {
        // A date picker opened from a field inside an open menu belongs to that menu.
        const picker = event.target.closest(".date-picker-popover");
        if (picker && document.querySelector(`[aria-controls="${CSS.escape(picker.id)}"][aria-expanded="true"]`)?.closest(".board-menu[open]")) return;
        state.headerMenu = null;
        document
          .querySelectorAll(".board-menu[open]:not([data-expanded])")
          .forEach((menu) => (menu.open = false));
      } else if (
        event.target.closest("button") &&
        !event.target.closest("form, [data-menu-keep-open]")
      ) {
        state.headerMenu = null;
        el.open = false;
        el.querySelector("summary").focus({ preventScroll: true });
      }
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (state.dialog) return;
      const menu = event.target.closest(".board-menu:not([data-expanded])");
      if (event.key === "Tab" && menu?.open) {
        requestAnimationFrame(() => {
          if (menu.contains(document.activeElement)) return;
          menu.open = false;
          if (state.headerMenu === menu.dataset.boardMenu) state.headerMenu = null;
        });
      }
      const summary = event.target.matches(".board-menu > summary");
      const actions = menu ? [...menu.querySelectorAll(":scope > .board-menu-panel > :is(button, a):not(:disabled), :scope > .board-menu-panel > .menu-footer > button:not(:disabled)")].filter((el) => !el.hidden && el.getClientRects().length) : [];
      // Arrow keys navigate action rows, while form fields keep their native keys.
      if (menu && (summary || actions.includes(event.target)) &&
          ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        const buttons = menu.querySelectorAll(":scope > .board-menu-panel > :is(button, a):not(:disabled):not([hidden]), :scope > .board-menu-panel > .menu-footer > button:not(:disabled):not([hidden])");
        if (buttons.length && (menu.open || ["ArrowDown", "ArrowUp"].includes(event.key))) {
          event.preventDefault();
          event.stopImmediatePropagation();
          for (const other of document.querySelectorAll(".board-menu[open]:not([data-expanded])"))
            if (other !== menu) other.open = false;
          menu.setAttribute("data-user-open", "");
          menu.open = true;
          state.headerMenu = menu.dataset.boardMenu || null;
          positionMenus();
          const items = [...buttons].filter((el) => el.getClientRects().length);
          const current = items.indexOf(event.target);
          const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : current < 0 ? (event.key === "ArrowUp" ? items.length - 1 : 0)
              : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[index]?.focus();
          return;
        }
      }
      const open = document.querySelector(".board-menu[open]:not([data-expanded])");
      if (event.key === "Escape" && open && !state.canvasEditing) {
        event.preventDefault();
        event.stopImmediatePropagation();
        state.headerMenu = null;
        open.open = false;
        open.querySelector("summary").focus();
      } else if (
        event.key !== "Escape" &&
        !(event.ctrlKey || event.metaKey || event.altKey) &&
        (event.target.closest(".board-menu")?.open ||
          event.target.matches(".board-menu > summary"))
      ) {
        // Keep native Tab/Enter/Space and select navigation away from canvas shortcuts.
        // Modified keys are app shortcuts (Ctrl+K, Ctrl+Z) and pass through.
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  return { render, projectHeader, compactToolbar, documentStar, boardAppearance };
}
