import { installAssigneeNames } from "./assignee-name.js";
import { esc } from "./escape.js";
import { filterTasks, sortGroups, sortNames, sortOffered } from "./task-filter.js";
import { installCardKeys } from "./card-key.js";
import { cardIdsButton, installCardIds } from "./card-ids.js";
import { calendarFilterDefaults } from "./calendar-create-model.js";
import { closePopup, finishPopupExits } from "./popup-motion.js";
import { growFromPress, installMotion, strikeTitle } from "./motion.js";
import { projectCreateHTML } from "./project-create.js";
import { titleHTML, datesValueHTML, datesPanelHTML } from "./task-editor-fields.js";
import { APP_VERSION, watchAppVersion, applyUpdate, hasTypedText } from "./app-version.js";
import { hasUnsentWork } from "./unsent-work.js";
import { DEFAULT_TASK_TYPES, typeIcon, typeIconName } from "./task-types.js";
import { updateViewLayout } from "./view-layout.js";
import { installEditableControlGuard } from "./editable-controls.js";
import { installQuietScrollbars } from "./quiet-scrollbars.js";
import { installToolbarScrollIndicators, contextualPopoverSelector } from "./toolbar-scroll.js";
import { installOverflowTitles } from "./overflow-title.js";
import { taskFocus } from "./task-focus.js";
import { focusOnOpen, prepareDialogFocus } from "./open-focus.js";
import { randomUUID } from "./uuid.js";
import { confirmAction } from "./confirm-popover.js";
import { priorityOptions as priorities, priorityLabels, priorityLabel, defaultPriority } from "./task-priority.js";
import { browserNavigation } from "./navigation.js";
import { installEdgeSwipeGuard, installPageZoomGuard, installAxisLockedScroll } from "./scroll-gestures.js";
import { here, saveState, saveIssue, copyBanner } from "./save-state.js";
import { forgetOfflineCopies, keepOfflineCopy, offlineCopy } from "./offline-copy.js";
import { appStatus } from "./app-status.js";
import {sourceLabel, sourceReadOnly, readOnlyCard, READ_ONLY} from "./source-model.js";
import { sourceCard } from "./source-card.js";
import { pageOf, treePage } from "./task-visibility.js";
import { renderCanvasEdges } from "./canvas-lines.js";
import { boardTaskState, unavailableTaskHTML } from "./board-task-state.js";
import { draftTaskData, draftTaskFields } from "./draft-task.js";
import { installSelectMenus } from "./select-menu.js";
import { taskColorAttributes, taskFieldColor, installTaskControlColors } from "./task-colors.js";
import { boardObjectDialog } from "./board-object-panel.js";
import { boardTaskEditor } from "./board-task-editor.js";
import { ownFault, saveFault } from "./task-autosave.js";
import { cardTrail } from "./task-trail.js";
import { installDatePickers } from "./date-picker.js";
import {
  canTransition,
  nextStatuses,
  initialStatus,
  statusLabel,
  transitionError,
} from "./workflow-model.js";
import { assigneeOptions, assigneeHint, projectPeople } from "./teams.js";
import { configOf, fromSource, home, installSources, newCardProject, noCards, NO_NEW_CARDS } from "./source-join.js";
import { sourceNotes } from "./source-settings.js";
import { installSourceSwitches, sourceMenuHTML } from "./source-switch.js";
import { trackers } from "./tracker.js";
import { isTracker } from "./tracker-model.js";
import { taskTagsHTML, installTaskTags } from "./task-tags.js";
import { taskPickerHTML } from "./task-modal.js";
import { updateFrameMembership, orderedFrames } from "./frame-model.js";
import { bounds } from "./canvas-geometry.js";
import { taskDescriptionHTML } from "./task-description.js";
import { textAlignment } from "./text-alignment.js";
import { nodeMinimum, visualNodeType, isTaskNote } from "./node-layout.js";
import { smoothZoom } from "./camera-motion.js";
import { paintBoardBackground } from "./board-background.js";
import { installColorPickers } from "./color-picker.js";
import { installBookmarks } from "./bookmarks.js";
import { boardFloor, railEdge } from "./layout-tray.js";
import { recordFailure, installDebugLog } from "./debug-log.js";
import { bootProgress } from "./boot-progress.js";
import { installApp } from "./app-install.js";
installDebugLog();
import { listPanel } from "./list-panel.js";
import { CARD_VIEWS, fieldOn, viewOn, cardsOn, markFieldsOff } from "./card-fields.js";
import { kanbanDrag } from "./kanban-drag.js";
import { observeKanbanLayout } from "./kanban-layout.js";
import { kanbanGroup } from "./kanban-model.js";
import { kanbanBoard } from "./kanban-view.js";
import { listRows } from "./list-view.js";
import { taskFields } from "./task-fields.js";
import { taskTree } from "./tree-view.js";
import { showViewTools } from "./view-tools.js";
import { compareTaskOrder } from "./task-order-model.js";
import { SaveQueue } from "./sync.js";
import { morphHTML, setHTML } from "./morph.js";
import { keepScroll } from "./keep-scroll.js";
import { createMarkdown } from "./markdown.js";
import { installFeatures } from "./features.js";
import { settingsSaveState, settingsSaveFailed, settingsInvalid, settingsSettled } from "./project-settings.js";
import { itemWindow } from "./item-window.js";
const $ = (selector, root = document) => root.querySelector(selector);
// The sidebar opens over the content, so the swipe in from the left edge opens it.
installEdgeSwipeGuard({
  onSwipeFromLeft: () => {
    if (!state.menu && !state.dialog && $(".sidebar")) setSidebarOpen(true);
  },
});
installPageZoomGuard();
installMotion();
installAxisLockedScroll("#view-content > .table-scroll");
installAxisLockedScroll("#view-content > .task-timeline > .timeline-scroll", { sideways: true, busy: () => state.toolDragging });
installEditableControlGuard();
installOverflowTitles();
installQuietScrollbars();
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const paths = {
  underline: "M6 3v7a6 6 0 0 0 12 0V3M4 21h16",
  merge: "M3 3h18v18H3zM3 8h4M3 16h4M17 8h4M17 16h4M7 12h10m-3-3 3 3-3 3",
  keyboard: "M3 5h18v14H3zM6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 15h10",
  warning: "M12 3 2 21h20L12 3zM12 9v5M12 17v.01",
  "case-sensitive": "M3 18 8 5l5 13M5 13h6M16 10c5-3 6 2 6 4v4M22 12c-8-2-8 8 0 5",
  "whole-word": "M3 7v12h18V7M7 14l2-6 2 6 2-6 2 6 2-6",
  regexp: "M6 16h.01M16 4v10M11 6l10 6M11 12l10-6",
  "select-all": "M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 7h10v10H7z",
  replace: "M4 4h8v5H4zM12 14h8v6h-8zM8 10v7h3m-3-3 3 3-3 3",
  "replace-all": "M3 3h7v5H3zM13 3h7v5h-7zM3 15h7v5H3zM13 15h7v5h-7zM6 9v5m-2-2 2 2 2-2M16 9v5m-2-2 2 2 2-2",
  highlight: "m6 14 8-11 6 5-8 11zM6 14l6 5M6 17l-3 4h7",
  codeblock: "M3 3h18v18H3zM9 9l-3 3 3 3M15 9l3 3-3 3",
  math: "M19 4H5l7 8-7 8h14",
  footnote: "M4 20 9 7l5 13M6 15h6M17 3h3v7M17 10h6",
  attachment: "m8 12 7-7a3 3 0 0 1 4 4L9 19a5 5 0 0 1-7-7L13 1M6 14l9-9",

  "text-top": "M4 4h16M12 20V8m-5 5 5-5 5 5",
  "text-middle": "M4 12h16M12 2v6m-3-3 3 3 3-3M12 22v-6m-3 3 3-3 3 3",
  "text-bottom": "M4 20h16M12 4v12m-5-5 5 5 5-5",
  "text-left": "M4 5h16M4 10h10M4 15h16M4 20h10",
  "text-center": "M4 5h16M7 10h10M4 15h16M7 20h10",
  "text-right": "M4 5h16M10 10h10M4 15h16M10 20h10",
  "text-justify": "M4 5h16M4 10h16M4 15h16M4 20h16",
  filter: "M3 5h18l-7 8v6l-4 2v-8z",
  hide: "M3 3l18 18M10.6 5.1A11 11 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3 3.4M6.3 6.3A21 21 0 0 0 2 12s4 7 10 7a12 12 0 0 0 5.7-1.7M9.9 9.9a3 3 0 0 0 4.2 4.2",
  sort: "M7 3v18m-4-4 4 4 4-4M17 21V3m-4 4 4-4 4 4",
  bold: "M6 4h7a4 4 0 0 1 0 8H6zm0 8h8a4 4 0 0 1 0 8H6z",
  italic: "M10 4h10M4 20h10M15 4 9 20",
  strike: "M17 5c-1-2-9-3-10 2-1 3 4 4 6 5M7 18c1 3 10 3 10-2M3 12h18",
  heading: "M4 4v16M14 4v16M4 12h10M18 16c0-3 4-3 4 0 0 2-4 2-4 5h4",
  paragraph: "M13 4H9a5 5 0 0 0 0 10h4M13 4v17M18 4v17M9 4h12",
  numbered:
    "M9 6h12M9 12h12M9 18h12M3 4h1v4M3 13c0-3 3-3 3-1 0 1-3 2-3 3h3M3 18h3l-2 2h2v2H3",
  quote: "M4 5h6v7H5c0 3-1 4-3 5M14 5h6v7h-5c0 3-1 4-3 5",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  code: "m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18",
  preview:
    "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0",

  capacity: "M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7",
  documents: "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h6",
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  home: "M3 11 12 3l9 8M5 10v10h5v-6h4v6h5V10",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z",
  comment: "M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  duplicate: "M8 8h13v13H8zM16 8V3H3v13h5",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  paste: "M9 3h6v3H9zM9 4H5v17h14V4h-4",
  unlock: "M8 10V7a4 4 0 0 1 8 0M5 10h14v11H5zM12 14v3",
  rotate: "M3 10a9 9 0 1 1 2 8M3 4v6h6",
  frame: "M7 2v20M17 2v20M2 7h20M2 17h20",
  people:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  group: "M3 3h7v7H3zM14 14h7v7h-7zM14 3h7v7M3 14v7h7",
  ungroup: "M3 3h7v7H3zM14 14h7v7h-7zM17 2v7m-3-3 3 3 3-3M2 17h7m-3-3 3 3-3 3",
  arrange: "M4 3v18M8 5h12v5H8zM8 14h8v5H8z",
  "align-left": "M3 3v18M7 5h14v4H7zM7 15h9v4H7z",
  "align-center": "M12 2v3m0 4v6m0 4v3M3 5h18v4H3zM7 15h10v4H7z",
  "align-right": "M21 3v18M3 5h14v4H3zM8 15h9v4H8z",
  "align-top": "M3 3h18M5 7h4v14H5zM15 7h4v9h-4z",
  "align-middle": "M2 12h3m4 0h6m4 0h3M5 3h4v18H5zM15 7h4v10h-4z",
  "align-bottom": "M3 21h18M5 3h4v14H5zM15 8h4v9h-4z",
  distribute: "M3 3v18M21 3v18M8 7h3v10H8zM14 5h3v14h-3z",
  "distribute-vertical": "M3 3h18M3 21h18M7 8h10v3H7zM5 14h14v3H5z",
  front: "M3 3h12v12H3zM15 9h6v12H9v-6",
  back: "M9 9h12v12H9zM9 15H3V3h12v6",
  image: "M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M8 7h.01",
  plus: "M12 5v14M5 12h14",
  search: "m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  tree: "M4 3v14h5M4 7h5M13 5h8v4h-8zM13 15h8v4h-8z",
  calendar: "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 14h2M14 14h2M8 18h2",
  "calendar-minus": "M16 19h6M16 2v4M21 15V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8M3 10h18M8 2v4",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5",
  // Days shown in Calendar (F0.23-54): a calendar with as many day columns.
  "days-1": "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 13h8v5H8z",
  "days-3": "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M9.33 10v11M14.67 10v11",
  "days-5": "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M7.2 10v11M10.4 10v11M13.6 10v11M16.8 10v11",
  "days-7": "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M6.29 10v11M8.57 10v11M10.86 10v11M13.14 10v11M15.43 10v11M17.71 10v11",
  hash: "M10 3 8 21M16 3l-2 18M4 8h17M3 16h17",
  drag: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  table: "M3 4h18v16H3zM3 9h18M3 14h18M9 4v16M15 4v16",
  kanban: "M3 4h5v10H3zM10 4h5v16h-5zM17 4h5v7h-5z",
  board: "M3 3h7v7H3zM14 3h7v11h-7zM3 14h7v7H3zM14 18h7",
  task: "M5 3h14v18H5zM8 8h8M8 12h8M8 16h4",
  story: "M5 3h14v18l-7-4-7 4z",
  epic: "m13 2-9 12h7l-1 8 10-13h-8z",
  milestone: "m12 2 10 10-10 10L2 12z",
  bug: "M8 9h8v7a4 4 0 0 1-8 0V9ZM9 9V6a3 3 0 0 1 6 0v3M3 11h5M16 11h5M3 17h5M16 17h5M5 4l3 4M19 4l-3 4",
  check: "m5 12 4 4L19 6",
  chevron: "m8 10 4 4 4-4",
  arrow: "M5 12h14m-5-5 5 5-5 5",
  close: "m6 6 12 12M18 6 6 18",
  folder: "M3 6h7l2 3h9v11H3V6Z",
  more: "M6.25 12a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm7 0a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm7 0a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Z",
  reply: "M9 10 4 15l5 5M4 15h10a6 6 0 0 0 0-12h-2",
  smile: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 9h.01M16 9h.01M8 14c1 4 7 4 8 0",
  layers: "M12 3 2 8l10 5 10-5-10-5ZM2 12.5l10 5 10-5M2 17l10 5 10-5",
  leaf: "M20 3C5 1 1 12 8 17c7 5 14-3 12-14ZM4 21 16 8",
  local: "M8 10V7a4 4 0 0 1 8 0v3M5 10h14v11H5z",
  settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
  clock: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  flag: "M5 22V3m0 1c4-4 10 4 15 0v10c-5 4-11-4-15 0",
  "priority-none": "m6 5 6 6 6-6M6 13l6 6 6-6",
  "priority-low": "M12 4v16m-6-6 6 6 6-6",
  "priority-medium": "M5 9h14M5 15h14",
  "priority-high": "M12 20V4m-6 6 6-6 6 6",
  "priority-urgent": "m6 11 6-6 6 6M6 19l6-6 6 6",
  menu: "M4 6h16M4 12h16M4 18h16",
  help: "M9 8a3 3 0 1 1 5 2c-1 1-2 1-2 4m0 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  external: "M14 3h7v7m0-7L10 14M10 3H3v18h18v-7",
  "new-window": "M3 4h18v16H3zM3 8h18M12 11v6M9 14h6",
  down: "M12 4v16m-6-6 6 6 6-6",
  up: "M12 20V4m-6 6 6-6 6 6",
  sticky: "M3 3h18v12l-6 6H3V3Zm12 18v-6h6",
  text: "M3 5h18M12 5v16M8 21h8",
  shape: "M4 4h16v16H4z",
  connect: "M5 19 19 5M11 5h8v8",
  hand: "M8 11V4a2 2 0 0 1 4 0v7-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 4-3 7-7 7-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l2 2",
  "project-frame": "M3 3h18v18H3zM6 7h5v4H6zM13 14h5v4h-5zM8 11v5h5",
  status: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
  refresh: "M20 7a9 9 0 1 0 1 8M20 3v5h-5",
  cursor: "m4 3 5 18 4-8 8-4L4 3Z",
  minus: "M5 12h14",
  fit: "M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5",
  expand: "M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7",
  fullscreen: "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",
  "chevron-left": "M15 18l-6-6 6-6",
  "chevron-right": "M9 18l6-6-6-6",
  shrink: "M21 3l-7 7m0-6v6h6M3 21l7-7m-6 0h6v6",
  "width-full": "M3 4v16M21 4v16M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4",
  "width-page": "M7 3v18M17 3v18M10 7h4M10 12h4M10 17h4",
  "split-columns": "M3 4h18v16H3zM12 4v16",
  "split-rows": "M3 4h18v16H3zM3 12h18",
  swap: "M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7",
  tag: "M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
  undo: "M3 10h10a7 7 0 0 1 0 14M3 10l5-5M3 10l5 5",
  redo: "M21 10H11a7 7 0 0 0 0 14m10-14-5-5m5 5-5 5",
  play: "m8 4 12 8-12 8Z",
  pause: "M7 4h3v16H7zM14 4h3v16h-3z",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 10v7M12 7h.01",
  checklist: "M10 6h11M10 12h11M10 18h11M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17",
  codeblock: "M4 4h16v16H4zM9.5 9 7 12l2.5 3M14.5 9l2.5 3-2.5 3",
  divider: "M3 5h18v14H3zM7 12h10",
  markdown: "M3 6h18v12H3zM6.5 15V9l2.5 3 2.5-3v6M16 9v6m-2.5-2.5L16 15l2.5-2.5",
  pencil: "m4 16 12-12 4 4L8 20H4v-4Zm9-9 4 4",
  paperclip: "m21 11-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6L15 6.5",
  file: "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h6",
  highlighter: "m5 14 9-10 6 6-10 9-5-5ZM5 14l-2 7 7-2M3 21h12",
  eraser: "m4 13 9-10 8 8-9 10H7l-3-4v-4Zm3-3 9 8M12 21h10",
  "stroke-width": "M4 5h16M4 12h16M4 20h16M4 19h16M4 21h16",
  "pen-pressure": "M9 3h6l2 9-5 6-5-6 2-9ZM12 8v10M7 21h10",
  "recognise-shapes": "m8 3 5 8H3l5-8ZM14 14h7v7h-7zM10 18a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  upload: "M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5",
  repeat: "M3 7h15l-3-3M21 17H6l3 3M18 7l3 3V7M6 17l-3-3v3",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  archive: "M3 3h18v5H3zM5 8v13h14V8M10 12h4",
  "arrow-left": "M19 12H5m5-5-5 5 5 5",
  meal: "M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17 3c-2 1.5-3 4-3 7.5 0 1.5 1 2.5 3 2.5zM17 3v18",
  exercise: "M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12",
  idea: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  cost: "M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.task}"/></svg>`;
const colorPicker = installColorPickers({ esc, icon });
installToolbarScrollIndicators(icon);
const bookmarks = installBookmarks({ api, esc, icon, toast });
installAssigneeNames();
installCardKeys();
const selectMenus = installSelectMenus({ esc, icon, taskColor: (field, value) => taskFieldColor(state, field, value) });
installTaskControlColors(() => state);
installTaskTags(() => state, esc, icon, (...args) => toast(...args));
installDatePickers({ esc, icon });
document.addEventListener(
  "keydown",
  (event) => {
    if (!state.boardTaskPanel || state.toolDragging) return;
    const inside = event.target.closest("#board-task-panel");
    if (inside) event.stopImmediatePropagation();
    // Escape closes it from the board or its button too, where touch screens leave focus
    // (focusOnOpen), letting the board's own Escape run as well; not while presenting.
    if (event.key !== "Escape" || !(inside || (event.target.matches("body, #canvas, [data-action=\"board-task\"], .phone-board-category") && !document.querySelector(".presenting")))) return;
    event.preventDefault();
    state.boardTaskPanel = false;
    renderView();
    $('[data-action="board-task"]')?.focus();
  },
  true,
);
let statuses = ["backlog", "todo", "in-progress", "review", "done"];
const statusNames = {
  backlog: "Backlog",
  todo: "To do",
  "in-progress": "In progress",
  review: "In review",
  done: "Done",
};
let types = [...DEFAULT_TASK_TYPES];
const taskViews = ["list", "tree", "table", "kanban"];
const planningViews = ["calendar", "timeline", "capacity"];
// Views whose redraws patch the page rather than replace it (F0.22-41): the toolbar, which scripts
// rearrange after drawing, is still replaced. Table draws every row, which takes longer to compare
// than to replace; Calendar and Timeline place their items from scripts.
const morphViews = ["list", "tree", "kanban"];
// The guides and the roadmap load when Help is first opened (an eighth of the app's code); every
// path that sets state.helpArticle awaits it first.
let help = null, helpLoading = null;
const loadHelp = () => (helpLoading ||= import("./help.js").then((module) => (help = module), (error) => { helpLoading = null; throw error; }));
// The page that is open, if a redraw keeps its frame: a view must read its place (scroll, week)
// from its last drawing before it draws. Home is patched whole: its panels scroll, and one can hold
// a web page. Documents, boards and Settings are replaced, and follow their place themselves.
const framePage = () => {
  if (state.helpArticle) return "";
  if (state.directoryPage) return state.directoryPage === "settings" ? `settings/${state.organisation?.id}` : "";
  if (!state.project) return `home/${state.organisation?.id}`;
  return ["overview", "settings", ...taskViews, ...planningViews].includes(state.view) ? `${state.project.id}/${state.view}` : "";
};
const morphPage = () => (morphViews.includes(state.view) ? framePage() : "");
const views = [
  "overview",
  "documents",
  "list",
  "tree",
  "table",
  "kanban",
  "board",
  "calendar",
  "timeline",
  "capacity",
];
const label = (str) => String(str || "").replace(/^./, (c) => c.toUpperCase());
const viewLabels = { board: "Boards" };
const viewLabel = (view) => viewLabels[view] || label(view);
const storage = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`pencils:${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`pencils:${key}`, JSON.stringify(value));
    } catch {
      /* Private browser storage may be unavailable. */
    }
  },
};
installCardIds({ storage, renderView });
const state = {
  made: new Set(), // the cards that this page made: the Calendar shows the type of a new one (calendar-types.js)
  organisations: [],
  organisation: null,
  directoryPage: null,
  helpArticle: null,
  workspaceSignature: "",
  navigation: 0,
  projects: [],
  project: null,
  tasks: [],
  boards: [],
  warnings: [],
  globalWarnings: [],
  view: "list",
  search: "",
  status: "all",
  type: "all",
  sort: "created",
  sortDir: 1,
  collapsed: new Set(),
  // Tree's button: "normal" (rows opened and closed by hand, kept in treeNormal while away),
  // "expanded" or "collapsed".
  treeMode: "normal",
  treeNormal: null,
  selectedBoard: null,
  camera: { x: 0, y: 0, z: 1 },
  selectedNode: null,
  selectedEdge: null,
  tool: "cursor",
  connectFrom: null,
  boardSaves: 0,
  boardConflict: false,
  history: [],
  future: [],
  online: true,
  loading: false,
  dirty: false,
  dialog: null,
  menu: false,
  signature: "",
};
installSources(state);
installSourceSwitches({ state, api, toast, refresh, renderApp });
const cameraMotion = smoothZoom({
  camera: () => state.camera,
  apply: (camera) => {
    state.camera = camera;
    updateCamera(true);
  },
  changed: (active) => {
    state.cameraAnimating = active;
    $("#canvas")?.classList.toggle("zooming", active);
  },
});
document.addEventListener("pointerdown", () => cameraMotion.cancel(), true);
window.addEventListener("blur", () => cameraMotion.cancel());
// The values that the view still shows after a merged save gave the page another writer's, by card.
// The next edit in the view starts from them (patchTask, `shown`), and the live refresh draws the
// view again although the page has the values. A draw ends them.
const undrawn = new Map();
const sync = new SaveQueue({
  // Its edits carry the revision they started from, so the server merges or refuses an old one.
  api: (url, options) => api(url, { ...options, queued: true }),
  changed: () => {
    state.boardSaves = [...sync.entries.values()].filter((e) =>
      e.url.includes("/boards/"),
    ).length;
    state.boardConflict = [...sync.entries.values()].some(
      (e) => e.url.includes("/boards/") && e.conflict,
    );
    updateSaveState();
    features.taskSyncChanged();
    features.documentsSyncChanged();
  },
  saved: (url, record, theirs) => {
    if (!state.project || !(url.startsWith(`/projects/${state.project.id}/`) || url === route("tasks", record.id))) return;
    if (url.includes("/tasks/")) {
      // A copy: the record can be the queue's own object, and patchTask changes the page's record first.
      state.allTasks = state.allTasks.map((t) => (t.id === record.id ? { ...record, ...(fromSource(state, record) && { order: undefined, guest: true }) } : t));
      // The first value stays: it is the one that the view shows.
      if (theirs && Object.keys(theirs).length) undrawn.set(record.id, { ...theirs, ...undrawn.get(record.id) });
    }
    else if (url.includes("/documents/")) {
      state.documents = state.documents.map(d => d.id === record.id ? record : d);
      features.documentsSyncChanged();
    } else {
      const current = state.boards.find((b) => b.id === record.id);
      if (current) {
        // A change that waited over a restart can be saved before the board itself comes. The next change needs a base, or it is empty.
        if (!state.boardBases?.[record.id]) state.boardBases = { ...state.boardBases, [record.id]: structuredClone(record) };
        Object.assign(current, record);
        delete current.summary;
        features.canvasSaved();
        features.drawingCheckpoint(sync.entries.has(url), current, state.project);
      }
    }
  },
});
const headerStatus = appStatus({ state, sync, version: APP_VERSION, icon, esc, held: () => features.copyHeldHere() });
const markdown = createMarkdown({ state, esc });
let boardQueue = Promise.resolve(),
  pollBusy = false,
  dragging = null,
  spacePressed = false;
const app = $("#app");
// `action` is one button in the message, such as Undo: { label, run }. It stays a little longer then.
function toast(message, error = false, stay = false, action = null) {
  const el = document.createElement("div");
  el.className = `toast${error ? " error" : ""}`;
  el.setAttribute("role", error ? "alert" : "status");
  const text = document.createElement("span");
  text.className = "toast-text";
  text.textContent = message;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.setAttribute("data-toast-close", "");
  close.setAttribute("aria-label", "Dismiss notification");
  close.innerHTML = icon("close");
  const box = $("#toasts");
  const remove = () => {
    clearTimeout(timer);
    el.remove();
    if (stay) box.removeAttribute("popover");
  };
  close.addEventListener("click", remove);
  el.append(text, close);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button small";
    button.textContent = action.label;
    button.addEventListener("click", () => { remove(); action.run(); });
    text.after(button);
  }
  box.append(el);
  // A blocking dialog blurs and covers the page under it, and an open panel can cover it too. A
  // message that stays goes above what is open, into the browser's top layer (`#toasts[popover]` in
  // styles.css; not a panel of its own: `contextualPopoverSelector` in toolbar-scroll.js).
  if (stay) {
    box.setAttribute("popover", "manual");
    box.showPopover();
  }
  const timer = stay ? 0 : setTimeout(remove, error || action ? 9000 : 3500);
  return remove;
}
window.PencilsToast = toast;
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const last = $("#toasts .toast:last-child [data-toast-close]");
  if (last && !document.querySelector(`dialog[open], ${contextualPopoverSelector}, .select-menu[open]`)) last.click();
});
// A page that shows a copy is read-only: a write made from old data can undo newer changes. The save
// queue is safe, and signing in or out, presence and queries change no record.
function assertWritable(url, { method = "GET", queued = false } = {}) {
  if (offlineCopy.active && method !== "GET" && !queued && !/^\/session$|\/(presence|query)$/.test(url))
    throw new Error("This page is an offline copy. Reconnect to save changes.");
}
// Writes on their way: a reload would cancel them. Presence beats do not count, and neither does a
// write that the browser keeps alive through a reload (the visit record).
let writing = 0;
async function api(url, options = {}) {
  assertWritable(url, options);
  if ((options.method || "GET") === "GET" || url.endsWith("/presence") || options.keepalive) return request(url, options);
  writing++;
  try {
    const answer = await request(url, options);
    if (options.method === "POST" && url.endsWith("/tasks")) state.made.add(answer.id);
    return answer;
  } finally {
    writing--;
  }
}
// The sign-in page is on the screen, or comes with the start that follows (signInPage in features.js).
const signedOut = () => !!state.session?.required && !state.session.user;
// The header's warning follows the connection at once, also after a request that draws nothing.
function reachable(online) {
  if (state.online === online) return;
  state.online = online;
  updateSaveState();
}
// The board on the screen: the one that a project's answer holds in full.
const shownBoard = () => ["board", "drawing"].includes(state.view) ? state.selectedBoard : "";
async function request(url, options) {
  let response, copy;
  const method = options.method || "GET";
  // Then the page asks only about the session: after a sign-out without a connection, the server
  // accepts this browser's cookie until it hears of the sign-out. The same holds while the page
  // waits for the sign-in page (waitsForSignIn in features.js), for every part with a check of its
  // own (a board asks who is here every 0.8 seconds).
  if ((signedOut() || state.sessionOver) && url !== "/session") throw Object.assign(new Error("Sign in to continue."), { status: 401 });
  if (method === "GET" && /^\/projects\/[\w-]+(?:\/delta\?since=\d+)?$/.test(url)) {
    const active = url.split("/")[2].split("?")[0] === state.project?.id ? shownBoard() : "";
    url += `${url.includes("?") ? "&" : "?"}boards=summary${active ? `&board=${encodeURIComponent(active)}` : ""}`;
  }
  try {
    response = await fetch(`/api${url}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        // The worker may answer this with a copy: at the start and on a page that shows copies, but
        // not for a check whether the server is back (`live`). Without a session answer, a copy of
        // something else is nobody's: the page takes none.
        ...(!options.live && offlineCopy.accepts && (url === "/session" || state.session) ? { "X-Pencils-Accept-Copy": "1" } : {}),
        "X-Pencils-Name": encodeURIComponent(
          localStorage.getItem("pencils:participant") ||
            state.session?.user?.username ||
            `Guest ${sync.client.slice(-4)}`,
        ),
        ...options.headers,
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(url.includes("/miro") ? 300000 : /\/(data-sources|sources)(\/|$)|\/projects\/ds-/.test(url) ? 120000 : 15000),
    });
    copy = response.headers.get("X-Pencils-Copy");
  } catch {
    reachable(false);
    recordFailure({ kind: "request", method, url: `/api${url.split("?")[0]}`, status: 0, message: "No answer from the server." });
    throw new Error(
      "Pencils cannot reach the local server. Make sure that the server runs. Stay connected to its network.",
    );
  }
  reachable(!copy);
  if (copy) {
    offlineCopy.add(url, copy);
    updateSaveState();
    features.leaveCopy();
  } else offlineCopy.answered();
  const data = await response.json();
  if (!response.ok) {
    recordFailure({ kind: "request", method, url: `/api${url.split("?")[0]}`, status: response.status, message: data.error });
    const error = new Error(data.error || "Request failed.");
    error.status = response.status;
    throw error;
  }
  return data;
}
// A card has its address in its own project, also beside the cards of another one.
function route(kind = "", id = "") {
  return `/projects/${(kind === "tasks" && id && task(id)?.project) || state.project.id}${kind ? `/${kind}` : ""}${id ? `/${id}` : ""}`;
}
function board() {
  const selected = state.boards.find((b) => b.id === state.selectedBoard);
  return selected?.summary ? undefined : selected;
}
const boardLoads = new Map();
async function ensureBoard(id = state.selectedBoard) {
  const existing = state.boards.find(b => b.id === id);
  if (!existing?.summary) return existing;
  const project = state.project.id, key = `${project}/${id}`;
  if (!boardLoads.has(key)) boardLoads.set(key, (async () => {
    const snapshot = await api(`/projects/${project}?boards=summary&board=${encodeURIComponent(id)}`);
    if (state.project?.id !== project) return;
    const loaded = snapshot.boards.find(b => b.id === id);
    // A copy holds in full only the board that was open when it was made.
    if (!loaded || loaded.summary) throw Error(offlineCopy.active ? "This board is not in the offline copy." : "This board is no longer available.");
    state.boards = state.boards.map(b => b.id === id ? loaded : b);
    state.taskAvailability = { ...state.taskAvailability, ...snapshot.taskAvailability };
    state.boardBases = { ...state.boardBases, [id]: structuredClone(loaded) };
    const pending = sync.entries.get(`/projects/${project}/boards/${id}`);
    if (pending?.packedBoard) sync.hydrate(pending, loaded);
    if (pending?.local) state.boards = state.boards.map(b => b.id === id ? pending.local : b);
    return loaded;
  })().finally(() => boardLoads.delete(key)));
  return boardLoads.get(key);
}
function task(id) {
  return state.allTasks.find((t) => t.id === id);
}
function options(values, current, names = {}) {
  return values
    .map(
      (v) =>
        `<option value="${esc(v)}" ${v === current ? "selected" : ""}>${esc(names[v] || label(v))}</option>`,
    )
    .join("");
}
function projectDescription() {
  return (
    String(state.project.body || "")
      .split("\n")
      .find((l) => l.trim() && !l.startsWith("#")) ||
    ""
  );
}
// Revisions are sorted: the server may list the same records in another order.
function signature(snapshot) {
  return JSON.stringify([
    snapshot.project.revision,
    (snapshot.allTasks || snapshot.tasks).map((t) => t.source?.fields ? [t.revision, t.start, t.due, t.start_time, t.due_time].join() : t.revision).sort(), // the plan of an issue is not in its revision
    snapshot.boards.map((b) => b.revision).sort(),
    (snapshot.documents || []).map(d => d.revision).sort(),
    snapshot.warnings,
    snapshot.taskAvailability,
    snapshot.sources,
    snapshot.outside || [], // only a project with data sources has it; the page's own state has an empty list
    snapshot.unavailable,
  ]);
}
function organisationProjects(id = state.organisation?.id) {
  return state.projects.filter(
    (project) =>
      project.organisation === id && (!project.archived || state.showArchived),
  );
}
async function fetchWorkspace(options) {
  const [projects, organisations] = await Promise.all([
    api("/projects", options),
    api("/organisations", options),
  ]);
  return {
    version: projects.version,
    projects: projects.projects,
    organisations: organisations.organisations,
    notes: organisations.notes, // this person can add a list of notes
    warnings: [...new Set([...projects.warnings, ...organisations.warnings])],
  };
}
// What the workspace lists, without the data version that changes with every edit.
const workspaceSignature = ({ version, ...data }) => JSON.stringify(data);
function applyWorkspace(data) {
  // Home and other pages without a project are drawn from this version of the data (F0.22-41).
  if (!state.project && Number.isInteger(data.version)) state.snapshotVersion = data.version;
  state.projects = data.projects;
  // Personal spaces open from the sidebar's Personal section, not the organisation switcher.
  state.organisations = data.organisations.filter((o) => !o.personal);
  state.globalWarnings = data.warnings;
  state.canAddNotes = Boolean(data.notes);
  state.organisation =
    state.organisations.find((o) => o.id === state.organisation?.id) ||
    state.organisations[0] ||
    null;
  state.workspaceSignature = workspaceSignature(data);
}
function clearProject() {
  features.documentsReset();
  state.documents = [];
  state.selectedDocument = null;
  state.documentSearch = "";
  state.boardSearch = "";
  state.documentExplorerOpen = false;
  state.helpArticle = null;
  if (state.directoryPage) {
    state.dirty = false;
  }
  state.directoryPage = null;
  state.settingsDirty = false;
  state.project = state.sources = null;
  state.allTasks = [];
  state.boards = [];
  state.warnings = [];
  state.selectedBoard = null;
  state.boardGallery = false;
  features.drawingReset();
  state.selectedNode = null;
  {
    state.selectedEdge = null;
    state.selectedEdges?.clear();
  }
  state.history = [];
  state.future = [];
  state.boardConflict = false;
  state.search = "";
  state.status = "all";
  state.type = "all";
  state.collapsed.clear();
  state.treeMode = "normal";
  state.menu = false;
  state.signature = "";
}
function canNavigate() {
  if (!features.settingsCanLeave()) return false;
  if (state.boardTaskEditor && !closeDialog(false, { confirmDirty: false }))
    return false;
  if (state.loading) {
    toast("Wait until Pencils saves the current changes.");
    return false;
  }
  return true;
}
function preferredAreaView(area, layouts, fallback) {
  layouts = layouts.filter((view) => viewOn(state.config, view));
  if (layouts.includes(state.view)) return state.view;
  const saved = storage.get(
    `${area}-view:${state.project.id}`,
    state.project.default_view,
  );
  return layouts.includes(saved) ? saved : layouts.includes(fallback) ? fallback : layouts[0];
}
// Tasks and Planning stay while one of their views is on (T23 card fields, T39 project views).
// A view the project turned off says so instead of opening.
const viewOff = (view) => state.config?.views_off?.includes(view) && toast(`This project's settings turn ${viewLabel(view)} off.`);
const areaOn = (view, config = state.config) => view === "tasks" ? taskViews.some((v) => viewOn(config, v)) : view === "planning" ? planningViews.some((v) => viewOn(config, v)) : viewOn(config, view);
function openView(view) {
  if (!state.project || !canNavigate()) return false;
  const next = view === "tasks" ? preferredAreaView("task", taskViews, "list") : view === "planning" ? preferredAreaView("planning", planningViews, "calendar") : view === "drawing" ? "board" : view;
  if (!views.includes(next) || !viewOn(state.config, next) || (state.project.personal && next !== "documents")) {
    viewOff(next);
    return false;
  }
  if (state.view === next) return true;
  state.helpArticle = null;
  features.drawingReset();
  state.boardGallery = false;
  state.settingsDirty = false;
  state.dirty = false;
  state.view = next;
  state.page = 0;
  storage.set(`view:${state.project.id}`, state.view);
  renderApp();
  return true;
}
// Filters, sort, grouping and the open view leave the card fields the project turned off (T23),
// and the page hides those fields (card-fields.css).
function settleFields() {
  const config = state.project && state.config, on = (field) => fieldOn(config, field);
  markFieldsOff(config);
  if (!config) return;
  if (!on("status")) state.status = "all";
  if (!on("type")) state.type = "all";
  for (const [filter, field] of [["assignee", "assignee"], ["tag", "tags"], ["tags", "tags"], ["priority", "priority"], ["due", "due"], ["completion", "status"]])
    if (!on(field)) delete state.extraFilters?.[filter];
  if (!on(state.sort)) state.sort = "order";
  if (!on(state.groupBy)) state.groupBy = "none";
  if (!on(state.kanbanGroupBy)) state.kanbanGroupBy = "none";
  if (!viewOn(config, state.view)) {
    viewOff(state.view);
    state.view = viewOn(config, "list") ? "list" : "overview";
  }
  // A view keeps only the choices that its data sources have.
  if (!CARD_VIEWS.includes(state.view)) return;
  if (state.status !== "all" && !state.config.statuses.includes(state.status)) state.status = "all";
  if (state.type !== "all" && !state.config.types.includes(state.type)) state.type = "all";
  if (state.extraFilters?.project && !state.data_sources?.some(({ id }) => id === state.extraFilters.project)) delete state.extraFilters.project;
  if (!state.data_sources) {
    if (state.sort === "project") state.sort = "order";
    if (state.view === "list" && state.groupBy === "project") state.groupBy = "none";
    if (state.view === "kanban" && state.kanbanGroupBy === "project") state.kanbanGroupBy = "none";
  }
}
function setLoading(value) {
  state.loading = value;
  document.querySelector(".main")?.setAttribute("aria-busy", String(value));
  // A thin bar at the top of the screen while a project or organisation loads (styles.css).
  let bar = document.querySelector("#loading-bar");
  if (!bar) {
    bar = Object.assign(document.createElement("div"), { id: "loading-bar" });
    bar.setAttribute("aria-hidden", "true");
    document.body.append(bar);
  }
  bar.toggleAttribute("data-active", value);
  for (const control of document.querySelectorAll('[data-action="view"],#project-view-switcher'))
    control.disabled = value;
}
// Background refreshes pass { quiet: true }: when the changes hold nothing this page does not
// already show (this browser's own saves, changes in other projects), they are marked as seen
// without rebuilding the page.
// Answers true once the server's data is on the page.
async function refresh(render = true, shouldApply = () => true, { quiet = false } = {}) {
  await boardQueue;
  // The sign-in page has nothing to refresh: a refusal here would start the page again during a sign-in.
  if (signedOut() || !shouldApply()) return;
  const projectId = state.project?.id, openBoard = state.selectedBoard;
  try {
  let snapshot=null,workspace=null;
  // A copy's version may be from before a restart of the server, so changes since it prove nothing.
  if(projectId && Number.isInteger(state.snapshotVersion) && !offlineCopy.active){
    const delta=await api(`/projects/${projectId}/delta?since=${state.snapshotVersion}`);
    if(quiet && !delta.full && !undrawn.size && state.project?.id === projectId && !deltaChangesState(delta.records)){
      state.snapshotVersion=Math.max(state.snapshotVersion,delta.version);
      // The page already shows these revisions; keep the 30-second check from rebuilding for them.
      state.signature=signature(state);
      return;
    }
    // The last data source left the project: its cards must leave the page too.
    if(state.sources && delta.records?.some(({kind})=>kind==="project"))delta.full=true;
    if(!delta.full){snapshot={version:delta.version,project:state.project,tasks:[...state.allTasks],boards:[...state.boards],documents:[...(state.documents || [])],warnings:state.warnings,taskAvailability:state.taskAvailability,progress:state.progress,sources:state.sources,outside:state.outside,unavailable:state.unavailable};for(const record of delta.records){if(record.kind==="project")snapshot.project=record.value;else{const list=snapshot[record.kind],index=list.findIndex(v=>v.id===record.value.id);if(index<0)list.push(record.value);else list[index]=record.value;}}}
  }
  if(!snapshot){workspace=await fetchWorkspace({live:true});snapshot=projectId?await api(`/projects/${projectId}`,{live:true}):null;}
  // A user may start editing or placing an object while these requests are in flight.
  if (!shouldApply() || state.project?.id !== projectId) return;
  // The answer holds only the board open when it was asked for in full: one opened meanwhile would
  // come back as a summary and unload, so ask again (F0.22-7).
  if (state.selectedBoard !== openBoard) return refresh(render, shouldApply, { quiet });
  if(workspace)applyWorkspace(workspace);
  if (snapshot) {
    if (state.boardConflict) snapshot.boards = state.boards;
    applySnapshot(snapshot);
  }
  if (render) renderApp();
  return true;
  }catch(error){
    if([401,403].includes(error.status)){
      await forgetOfflineCopies();
      // Perhaps the session ended: then the sign-in page comes, by a new start.
      if(error.status===401){await features.sessionEnded(true).catch(()=>{});throw error;}
      closeDialog(true);clearProject();state.projects=state.projects.filter(p=>p.id!==projectId);
      await boot();
      toast("You no longer have access to this project. Sign in with an authorised account, or ask the workspace administrator.",true);
    }
    throw error;
  }
}

// Whether any record differs from what the page holds (object key order aside).
function deltaChangesState(records) {
  const stable = (value) => JSON.stringify(value, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
  return records.some(({ kind, value }) => {
    const current = kind === "project" ? state.project : state[kind === "tasks" ? "allTasks" : kind]?.find((item) => item.id === value.id);
    // Compact save replies keep only operation metadata; a full record of the
    // same file revision must not rebuild the board or steal its focus.
    if (kind === "boards" && current && current.revision === value.revision) return false;
    // Open Tables retain lazy workbook data which project deltas omit. An echo
    // of the saved file revision must not remount the worksheet or reset selection.
    if (kind === "documents" && current?.document_type === "table" && current.revision === value.revision) return false;
    return !current || stable(current) !== stable(value);
  });
}
// Shows a board the server has just returned (after undo or redo) without reloading the project.
function applyBoard(record) {
  if (!state.boards.some((b) => b.id === record.id)) return; // another project opened meanwhile
  state.boards = state.boards.map((b) => (b.id === record.id ? record : b));
  state.boardBases = { ...state.boardBases, [record.id]: structuredClone(record) };
  renderView();
}
function applySnapshot(snapshot) {
  if (state.project?.id !== snapshot.project.id) {
    state.boardTaskPanel = false;
    state.boardTaskFilters = {};
  }
  state.snapshotVersion=snapshot.version;
  // A project moved to another organisation reopens there.
  if (state.project?.id === snapshot.project.id && state.project.organisation !== snapshot.project.organisation)
    storage.set(`project:${snapshot.project.organisation}`, snapshot.project.id);
  state.project = snapshot.project;
  state.sources = snapshot.sources || null;
  state.outside = snapshot.outside || [];
  state.unavailable = snapshot.unavailable;
  state.projects = state.projects.map(p=>p.id===snapshot.project.id?{...p,...snapshot.project}:p);
  state.config = snapshot.project.schema || {
    statuses: ["backlog", "todo", "in-progress", "review", "done"],
    types: [...DEFAULT_TASK_TYPES],
    done: ["done"],
    fields: [],
  };
  state.progress = snapshot.progress;
  const own = new Set(state.allTasks); // after a change of another record, the other cards are the page's own objects
  state.allTasks = snapshot.tasks;
  state.taskAvailability = snapshot.taskAvailability || {};
  state.boards = snapshot.boards;
  state.documents = snapshot.documents || [];
  state.warnings = snapshot.warnings;
  state.signature = signature(snapshot);
  for (const entry of sync.entries.values()) {
    if (entry.packedBoard) {
      const current = snapshot.boards.find(b => entry.url.endsWith(`/boards/${b.id}`));
      if (current && !current.summary) sync.hydrate(entry, current); else continue;
    }
    // The page now shows the draft with what a merge put in it: the queue's marks end here.
    delete entry.theirs;
    if (entry.url.startsWith(`/projects/${state.project.id}/documents/`))
      state.documents = state.documents.map(d => d.id === entry.local.id ? entry.local : d);
    if (entry.url === route("tasks", entry.local.id))
      state.allTasks = state.allTasks.map((t) => {
        if (t.id !== entry.local.id) return t;
        if ((entry.blocked || entry.conflict) && !own.has(t)) sync.catchUp(entry, t);
        return { ...entry.local };
      });
    if (entry.url.startsWith(`/projects/${state.project.id}/boards/`))
      state.boards = state.boards.map((b) =>
        b.id === entry.local.id ? entry.local : b,
      );
  }
  state.boardBases = Object.fromEntries(
    snapshot.boards.filter(b => !b.summary).map((b) => [b.id, state.boardBases?.[b.id]?.revision === b.revision ? state.boardBases[b.id] : structuredClone(b)]),
  );
  state.organisation =
    state.organisations.find((o) => o.id === snapshot.project.organisation) ||
    state.organisation;
  if (!state.boards.some(b => b.id === state.selectedBoard)) state.selectedBoard = state.boards[0]?.id || null;
}
function activateProject(snapshot) {
  clearProject();
  state.tableColumns = null;
  state.tablePreferences = null;
  state.tableCollapsed = new Set();
  state.tableFilterSearch = {};
  state.groupBy = "status";
  state.extraFilters = {};
  state.page = 0;
  applySnapshot(snapshot);
  const id = snapshot.project.id;
  state.groupBy = storage.get(`group-by:${id}`, "status");
  state.kanbanGroupBy = kanbanGroup(storage.get(`kanban-group:${id}`, "none"));
  state.kanbanCollapsed = storage.get(`kanban-collapsed:${id}`, []);
  state.sort = storage.get(`sort:${id}`, snapshot.tasks.some(t => Number.isFinite(t.order)) ? "order" : "created");
  state.sortDir = 1;
  state.view = storage.get(
    `view:${id}`,
    snapshot.project.default_view || "list",
  );
  if (state.view === "drawing") state.view = "board";
  if (![...views, "settings"].includes(state.view)) state.view = "list";
  if (snapshot.project.personal) state.view = "documents";
  state.selectedBoard = storage.get(`board:${id}`, state.boards[0]?.id);
  if (!state.boards.some(b => b.id === state.selectedBoard)) state.selectedBoard = state.boards[0]?.id;
  loadCamera();
  storage.set("project", id);
  if (snapshot.project.personal) return;
  storage.set(`project:${snapshot.project.organisation}`, id);
  storage.set("organisation", snapshot.project.organisation);
}
async function openProject(id) {
  if (!canNavigate()) return false;
  setLoading(true);
  state.navigation++;
  try {
    const snapshot = await api(`/projects/${id}`);
    // A project just created (or an organisation just joined) is not in the sidebar yet.
    if (
      (!snapshot.project.personal && !state.organisations.some((o) => o.id === snapshot.project.organisation)) ||
      !state.projects.some((p) => p.id === id)
    )
      applyWorkspace(await fetchWorkspace());
    activateProject(snapshot);
    renderApp();
    return true;
  } finally {
    setLoading(false);
  }
}
async function openOrganisation(id) {
  if (!canNavigate()) return false;
  const organisation = state.organisations.find((o) => o.id === id);
  if (!organisation)
    throw new Error(
      "This organisation no longer exists. Refresh the workspace.",
    );
  setLoading(true);
  state.navigation++;
  try {
    const projects = organisationProjects(id),
      last = storage.get(`project:${id}`, null),
      project = projects.find((p) => p.id === last) || projects[0];
    const snapshot = project ? await api(`/projects/${project.id}`) : null;
    clearProject();
    state.organisation = organisation;
    storage.set("organisation", id);
    if (snapshot?.project.organisation === id) activateProject(snapshot);
    renderApp();
    return true;
  } finally {
    setLoading(false);
  }
}
// The sidebar's projects, a dropdown like the organisation's; it names no project outside one.
// Home's bar and the sidebar's dropdown use the last project chosen in the organisation, or the
// first, so a project is always chosen (F0.21-79).
function homeProject() {
  const listed = organisationProjects();
  return listed.find((project) => project.id === storage.get(`project:${state.organisation?.id}`, null)) || listed[0] || null;
}
const chosenProjectId = () => (state.project && !state.project.personal ? state.project.id : homeProject()?.id) || "";
function projectSelectHTML(p) {
  // An archived project stays listed while it is open.
  const listed = organisationProjects(), projects = p && !p.personal && !listed.some((project) => project.id === p.id) ? [...listed, p] : listed;
  const chosen = projects.some((project) => project.id === p?.id) ? p.id : homeProject()?.id;
  const placeholder = projects.length ? "" : '<option value="" selected disabled>No projects yet</option>';
  return `<select id="project-select" aria-label="Open project" ${projects.length ? "" : "disabled"}>${placeholder}${projects.map((project) => `<option value="${esc(project.id)}" ${project.id === chosen ? "selected" : ""}>${esc(project.title)}</option>`).join("")}</select>`;
}
// The statuses and the types that the page offers are those of the open view.
function useRules() {
  if (!state.project) return;
  ({ statuses, types } = state.config);
  for (const name of ["", ...statuses]) statusNames[name] = statusLabel(state.config, name);
}
function renderApp() {
  keepFocus(renderAppNow);
}
function renderAppNow() {
  // Nothing draws the app without a signed-in person: the sign-in page stays until a new start.
  if (signedOut()) return;
  const dateOpener = document.activeElement?.closest("[data-task-dates]");
  const dateScope = dateOpener?.closest("[data-timeline]")?.dataset.timeline;
  features.documentsReset();
  navigation.schedule();
  if (
    state.boardTaskEditor &&
    (!["board", "drawing"].includes(state.view) ||
      state.project?.id !== state.boardTaskEditor.project)
  )
    closeDialog(false, { confirmDirty: false });
  const p = state.project;
  settleFields();
  useRules();
  document.title = `${itemWindowTitle() || (state.helpArticle ? help.helpArticle(state.helpArticle).title + " · Help" : state.directoryPage ? label(state.directoryPage) + " · " + state.organisation?.title : p ? `${viewLabel(state.view)} · ${p.title}` : state.organisation?.title || "Workspace")} · Pencils`;
  const settingsBack = features.settingsBackTo()?.title || (p ? "Back to project" : "Back");
  const shell = `<div class="shell">
    <button class="sidebar-overlay ${state.menu ? "visible" : ""}" data-action="menu" aria-label="Close sidebar"></button>
    <aside id="workspace-sidebar" class="sidebar ${state.menu ? "open" : ""}">
      <button class="brand" data-action="home" aria-label="Pencils home"><img src="/icon.svg" alt=""><span class="wordmark">pencils<span style="color:var(--side-accent)">.</span></span></button>
      <button class="icon-button phone-drawer-close" id="sidebar-close" data-action="menu" aria-label="Close navigation">${icon("close")}</button>
      <nav class="personal-links" aria-label="Personal"><button class="directory-link ${!p && !state.helpArticle && !state.directoryPage ? "active" : ""}" data-action="home" ${!p && !state.helpArticle && !state.directoryPage ? 'aria-current="page"' : ""}>${icon("home")}<span>Home</span></button><button class="directory-link ${p?.personal ? "active" : ""}" data-action="personal-open" ${p?.personal ? 'aria-current="page"' : ""}>${icon("person")}<span>Personal</span></button><button class="directory-link" data-action="today">${icon("calendar")}<span>Today</span></button></nav>
      <section class="sidebar-switch organisation-switch" aria-label="Organisation"><div class="side-label">ORGANISATION<button data-action="organisation-new" aria-label="New organisation" title="New organisation">${icon("plus")}</button></div><div class="sidebar-choice"><select id="organisation-select" aria-label="Switch organisation">${state.organisations.map((o) => `<option value="${esc(o.id)}" ${o.id === state.organisation?.id ? "selected" : ""}>${esc(o.title)}</option>`).join("")}</select></div></section>
      <section class="sidebar-switch project-switch" aria-label="Projects"><div class="side-label">PROJECTS<button data-action="project-new" aria-label="New project" title="New project">${icon("plus")}</button></div><div class="sidebar-choice">${projectSelectHTML(p)}</div></section>
      <div class="phone-drawer-utilities" role="group" aria-label="Settings, roadmap and help" style="--tiles:3"><button class="button" data-action="settings" aria-label="Settings" ${(p ? state.view === "settings" : state.directoryPage === "settings") ? 'aria-current="page"' : ""}>${icon("settings")}<span>Settings</span></button><button class="button" data-action="help-article" data-id="roadmap" aria-label="Roadmap" ${state.helpArticle === "roadmap" ? 'aria-current="page"' : ""}>${icon("flag")}<span>Roadmap</span></button><button class="button" data-action="help" aria-label="Help & guides" ${state.helpArticle && state.helpArticle !== "roadmap" ? 'aria-current="page"' : ""}>${icon("help")}<span>Help</span></button></div>
      <div class="side-bottom">
      <div class="side-footer"><span class="dot"></span>Local workspace${headerStatus.versionHTML()}</div></div>
    </aside>
    <main class="main">
      <header class="topbar"><div class="breadcrumb"><button class="icon-button mobile-menu" data-action="menu" aria-label="Show or hide sidebar" aria-controls="workspace-sidebar" aria-expanded="${state.menu}">${icon("menu")}</button>${(p ? state.view === "settings" : state.directoryPage === "settings") ? `<button type="button" class="icon-button settings-back" data-action="settings-close" aria-label="${settingsBack}" title="${settingsBack}">${icon("arrow-left")}</button>` : ""}<strong ${p ? 'role="heading" aria-level="1"' : ""}>${esc(p?.title || (state.helpArticle ? "Help" : state.directoryPage ? label(state.directoryPage) : "Home"))}</strong></div>${p || (!state.helpArticle && !state.directoryPage && homeProject()) ? projectNavigationHTML() : ""}<div class="top-actions">${p ? newMenuHTML(true) : ""}${window.pencilsHost ? "" : appStatusHTML()}</div></header>
      <div class="page-notices">${window.pencilsHost ? appStatusHTML() : ""}${!state.online || offlineCopy.active ? `<div class="connection-banner" ${offlineCopy.active ? "data-copy-line" : "data-away-line"}>${offlineCopy.active ? esc(copyBanner(offlineCopy.at(p?.id), state.online, features.copyHeldHere())) : "The local server is not available. Connect to its network again to save changes."}</div>` : ""}${p && !state.helpArticle && state.directoryPage !== "settings" ? projectNotices() : ""}</div>
      ${state.helpArticle ? help.helpPageHTML(state.helpArticle, { esc, icon }) : state.directoryPage === "settings" ? '<div id="view-toolbar"></div><section id="view-content" class="content"></section>' : p ? projectPage() : features.homeHTML()}
    </main></div>`;
  // Redrawing the same view patches the page around it (F0.22-41); the view fills its own parts after.
  // Home's HTML holds all of its parts.
  const page = framePage(), restoreScroll = page && app.dataset.page === page ? keepScroll(app) : null;
  setHTML(app, shell, page, p || state.directoryPage ? ["#view-content", "#view-toolbar"] : []);
  updateViewLayout(state);
  lists.sync();
  if (p) renderView();
  restoreScroll?.();
  if (state.directoryPage === "settings") void features.settingsRender();
  if (!p && !state.helpArticle && !state.directoryPage) features.homeMount();
  features.afterRender();
  setLoading(state.loading);
  if (dateOpener && !dateOpener.isConnected) {
    const scope = dateScope
      ? `[data-timeline="${CSS.escape(dateScope)}"] `
      : "";
    document.querySelector(`${scope}[data-task-dates="${CSS.escape(dateOpener.dataset.taskDates)}"]`)
      ?.focus({ preventScroll: true });
  }
}
// Background refreshes and saves rebuild the page or the view; keep keyboard focus on the
// same control when the rebuild replaced it and focus fell to the page.
function keepFocus(render) {
  const focused = document.activeElement !== document.body ? document.activeElement : null;
  const key = focusKey(focused);
  // A Settings field is found again by its place in its form, or is the same field when the page
  // kept it across a save.
  const settings = focused?.closest("#settings-panel") && state.settingsSection;
  const field = !key && settings && focused.form?.id && [focused.form.id, [...focused.form.elements].indexOf(focused), focused.name];
  const caret = focused?.selectionStart != null && [focused.selectionStart, focused.selectionEnd];
  const result = render();
  if (focused && (!focused.isConnected || settings) && document.activeElement === document.body) {
    // A control in the closed sidebar can't take focus (the menu button shares its close button's action).
    const again = focused.isConnected ? focused : key
      ? [...document.querySelectorAll(key)].find((el) => el.getClientRects().length && !el.closest(".sidebar:not(.open), [inert]"))
      : field && state.settingsSection === settings ? [document.getElementById(field[0])?.elements[field[1]]].find((el) => el?.name === field[2]) : null;
    again?.focus({ preventScroll: true });
    if (caret) again?.setSelectionRange?.(...caret); // a new field starts with its caret at the start
  }
  return result;
}
// A selector that finds the same control after a rebuild: a board object (or the board), an
// element with an id, a control named by its data-action / data-id / data-feature / data-pro, or
// the weekends toggle.
function focusKey(el) {
  const node = el?.closest("#canvas [data-node], #canvas");
  if (node) return node.id === "canvas" ? "#canvas" : `#canvas [data-node="${CSS.escape(node.dataset.node)}"]`;
  if (el?.id) return `#${CSS.escape(el.id)}`;
  if (el?.matches("[data-weekends-toggle]")) return "[data-weekends-toggle]";
  if (el?.matches("[data-timeline-today]")) return "[data-timeline-today]";
  if (el?.dataset.calendarEvent) return `[data-calendar-event="${CSS.escape(el.dataset.calendarEvent)}"]`;
  const keys = ["action", "id", "feature", "pro"].filter((key) => el?.dataset[key]);
  return keys.length ? keys.map((key) => `[data-${key}="${CSS.escape(el.dataset[key])}"]`).join("") : null;
}
function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#66856f";
}
function welcomePage(panel) {
  const projects = organisationProjects();
  if (projects.length)
    return `${warningsHTML(state.globalWarnings)}<div class="project-grid">${projects.map((project) => {
      const description = String(project.body || "").split("\n").find((line) => line.trim());
      return `<button class="project-card" id="home-row-${esc(panel)}-${esc(project.id)}" data-action="project-open" data-id="${esc(project.id)}"><span class="project-mark" style="background:${safeColor(project.color)}"></span><span class="project-card-copy"><strong>${esc(project.title)}</strong>${description ? `<small>${esc(description)}</small>` : ""}</span>${icon("arrow")}</button>`;
    }).join("")}</div>`;
  return `${warningsHTML(state.globalWarnings)}<div class="home-projects-empty"><p>Keep your projects, plans and ideas in one place. Pencils is an open canvas for your work, with Markdown at its heart.</p><div class="welcome-actions"><button class="button primary" data-action="project-new">${icon("plus")}Create a project</button><button class="button" data-action="demo">Explore an example ${icon("arrow")}</button></div></div>`;
}

function warningsHTML(warnings) {
  return warnings.length
    ? `<details class="warning"><summary>${warnings.length} vault ${warnings.length === 1 ? "issue needs" : "issues need"} attention</summary>${warnings.map((w) => `<div>${esc(w)}</div>`).join("")}</details>`
    : "";
}
// One New control everywhere (PEN-6): a card, a document, a board or a personal document, in groups
// split by dividers (T8).
let personalOpening = null;
function newMenuHTML(phone = false) {
  const summary = `<summary class="button primary" title="New card, document or board">${icon("plus")}New</summary>`;
  const documents = `<button type="button" data-action="document-new">${icon("file")}Document</button><button type="button" data-action="document-table">${icon("table")}Table</button><button type="button" data-action="document-template">${icon("file")}From template</button>`;
  const config = state.project && state.config;
  // A personal space holds documents only; a project offers what its views show (T39).
  const items = state.project?.personal ? documents : [
    cardsOn(config) && (!state.data_sources || newCardProject(state)) && `<button type="button" data-action="task-new">${icon("task")}Card</button>${state.data_sources ? "" : `<button type="button" data-tracker="new">${icon("activity")}Tracker</button>`}`,
    viewOn(config, "documents") && documents,
    viewOn(config, "board") && `<button type="button" data-action="board-new">${icon("board")}Board</button>`,
    `<button type="button" data-action="personal-document">${icon("person")}Personal document</button>`,
    cardsOn(config) && tracker.menuHTML(),
  ].filter(Boolean).join('<span class="board-menu-divider" role="separator"></span>');
  return `<details class="board-menu new-menu${phone ? " phone-new-task" : ""}" data-new-menu data-board-menu="new-${phone ? "phone" : "button"}">${summary}<div class="board-menu-panel new-menu-panel">${items}</div></details>`;
}
function setSidebarOpen(open, focus = true) {
  state.menu = open;
  const sidebar = $(".sidebar");
  sidebar?.classList.toggle("open", open);
  $(".sidebar-overlay")?.classList.toggle("visible", open);
  if (sidebar) sidebar.inert = !open;
  if ($(".main")) $(".main").inert = open;
  $(".mobile-menu")?.setAttribute("aria-expanded", String(open));
  if (focus) (open ? sidebar?.querySelector(".phone-drawer-close") : $(".mobile-menu"))?.focus({ preventScroll: true });
}
// The drawer uses the same action handlers as the desktop navigation.
document.addEventListener("click", event => {
  // Choosing from the drawer also closes it.
  const button = event.target.closest(".sidebar [data-action]");
  if (state.menu && button && button.dataset.action !== "menu") setSidebarOpen(false, false);
}, true);
document.addEventListener("keydown", event => {
  if (!state.menu || state.dialog || event.defaultPrevented) return;
  if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); setSidebarOpen(false); }
  if (event.key === "Tab") {
    const items = [...$(".sidebar").querySelectorAll('button,select,a[href],input')].filter(el => !el.disabled && el.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}, true);
function projectNavigationHTML() {
  const p = state.project, home = !p, config = p ? state.config : homeProject()?.schema;
  const total = state.tasks.filter((task) => !task.archived).length;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const area = state.helpArticle ? "help" : taskViews.includes(state.view) ? "tasks" : planningViews.includes(state.view) ? "planning" : state.view;
  // A personal space holds documents only.
  const groups = [
    ["Overview", ["overview"]],
    ["Documents", ["documents"]],
    ["Planning views", ["planning"]],
    ["Task views", ["tasks"]],
    ["Visual views", ["board"]],
  ].filter(([name, [view]]) => (!p?.personal || name === "Documents") && areaOn(view, config));
  return `<div id="board-project-tools" class="board-project-tools">
    <nav class="tabs" aria-label="Project views"><div class="tabs-scroll" style="--bar-items: ${groups.length + 1 + features.bottomBar.count()}"><div class="view-tab-group" role="group" aria-label="Home"><button class="tab tab-home${home ? " active" : ""}" data-action="home" aria-label="Home" title="Home" ${home ? 'aria-current="page"' : ""}>${icon("home")}</button></div>${groups
      .map(
        ([name, group]) =>
          `<div class="view-tab-group" role="group" aria-label="${name}">${group.map((view) => {
            const active = !home && (view === "tasks" ? taskViews.includes(state.view) : view === "planning" ? planningViews.includes(state.view) : state.view === view);
            return `<button class="tab ${active ? "active" : ""}" data-action="view" data-view="${view}" aria-label="${viewLabel(view)}" title="${viewLabel(view)}${view === "tasks" && !home ? ` · ${total} cards` : ""}" ${active ? 'aria-current="page"' : ""}>${icon(view === "tasks" ? "list" : view === "planning" ? "calendar" : view)}<span class="tab-name">${viewLabel(view)}</span></button>`;
          }).join("")}</div>`,
      )
      .join("")}${features.bottomBar.html()}</div><span class="tabs-divider" aria-hidden="true"></span><button type="button" class="tab tab-search" data-feature="global-search" aria-label="Search" aria-keyshortcuts="${mac ? "Meta" : "Control"}+K" title="Search cards, documents and boards">${icon("search")}<span class="tab-name">Search</span><kbd class="tab-key">${mac ? "⌘K" : "Ctrl K"}</kbd></button><button type="button" class="tab tab-install" data-feature="install-app" aria-label="Install Pencils as an app" title="Install Pencils as an app">${icon("download")}</button></nav>
    ${home ? "" : `<label class="mobile-view-switcher">View <select id="project-view-switcher" aria-label="Project view">${["settings", "help"].includes(area) ? `<option value="${area}" selected disabled>${label(area)}</option>` : ""}${(state.project.personal ? ["documents"] : ["overview", "documents", "planning", "tasks", "board"]).filter(areaOn).map((view) => `<option value="${view}" ${view === area ? "selected" : ""}>${viewLabel(view)}</option>`).join("")}</select></label>`}
    ${home ? "" : newMenuHTML()}
  </div>`;
}
const lists = listPanel(state);
installApp({ state, esc, icon });
// What the page says above a view. One box holds it all, so that the page has the same rows with and without a notice.
function projectNotices() {
  return `${state.project.archived ? '<div class="connection-banner">This project is archived. Open it again in Settings → Archive &amp; delete to include it in active planning.</div>' : ""}${warningsHTML([...state.globalWarnings, ...state.warnings])}
    ${state.unavailable ? `<p class="connection-banner">${state.unavailable} ${state.unavailable === 1 ? "data source of this project is" : "data sources of this project are"} not shown: you cannot open ${state.unavailable === 1 ? "it, or it is" : "them, or they are"} in Trash.</p>` : ""}
    ${sourceNotes(state).map((note) => `<p class="connection-banner" role="status">${esc(note)}</p>`).join("")}`;
}
function projectPage() {
  if (taskViews.includes(state.view))
    storage.set(`task-view:${state.project.id}`, state.view);
  if (planningViews.includes(state.view))
    storage.set(`planning-view:${state.project.id}`, state.view);
  const description = projectDescription(),
    total = state.allTasks.filter((t) => !t.archived && !fromSource(state, t)).length,
    metric = features.progress(),
    done = metric.done,
    progress = metric.percent;
  return `<section class="hero"><div><div class="eyebrow project-kicker"><span class="project-mark" style="background:${safeColor(state.project.color)}"></span>PROJECT WORKSPACE</div><h1>${esc(state.project.title)}</h1>${description ? `<p>${esc(description)}</p>` : ""}</div></section>
    <div class="stats-strip"><span class="stat">${icon("task")}<strong>${total}</strong> cards</span><span class="stat-divider"></span><span class="stat"><span class="progress"><span style="width:${progress}%"></span></span><strong>${progress}%</strong> complete</span><span class="stat-divider"></span><span class="stat">${icon("check")}<strong>${done}</strong> done</span><span class="stat">${icon("file")}Markdown workspace</span></div>
    ${lists.html()}<div id="view-toolbar"></div><section id="view-content"></section>`;
}
function filteredTasks() {
  return filterTasks(state.tasks, { search: state.search, status: state.status, type: state.type, sort: state.sort, sortDir: state.sortDir, config: state.config, statuses, keep: (t) => features.filter(t) });
}
function renderView(onlyContent = false) {
  return keepFocus(() => renderViewNow(onlyContent));
}
function renderViewNow(onlyContent) {
  undrawn.clear();
  observeKanbanLayout(null);
  navigation.schedule();
  features.homeVisitCurrent();
  updateViewLayout(state);
  if (
    state.boardTaskEditor &&
    state.selectedBoard !== state.boardTaskEditor.board
  )
    closeDialog(false, { confirmDirty: false });
  features.canvasBeforeRender();
  if (!state.project || state.helpArticle) return;
  if (!features.viewReady()) {
    const view = state.view, project = state.project.id;
    $("#view-toolbar").innerHTML = "";
    $("#view-content").innerHTML = '<p role="status">Opening view…</p>';
    void features.prepareView().then(() => {
      if (state.project?.id === project && state.view === view) renderView();
    }).catch(error => {
      if (state.project?.id === project && state.view === view)
        $("#view-content").innerHTML = `<p role="alert">This view did not load. Try the connection again, or reload to get the latest app version.</p><button class="button" data-action="view" data-view="${esc(view)}">Open view again</button> <button class="button" data-action="reload-app">Reload app</button>`;
    });
    return;
  }
  if (state.view !== "documents") features.documentsReset();
  features.boardSidebar();
  if (state.view === "documents") {
    $("#view-toolbar").innerHTML = "";
    features.documentsRender();
    features.documentStar();
    return;
  }
  if (state.view === "settings") {
    void features.settingsRender();
    return;
  }
  if (state.view === "board" && (state.boardGallery || !features.drawingReady())) {
    $("#view-toolbar").innerHTML = "";
    $("#view-content").className = "content";
    $("#view-content").innerHTML = state.boardGallery ? features.drawingGallery() : '<p role="status">Opening canvas…</p>';
    features.viewToolbar();
    return;
  }
  if (!onlyContent) {
    $("#view-toolbar").innerHTML =
      ["board", "drawing"].includes(state.view)
        ? boardToolbar()
        : state.view === "overview"
          ? ""
          : `<div class="toolbar"><div class="toolbar-left"><label class="search">${icon("search")}<input id="search" type="search" aria-label="Search cards" placeholder="Find a card…" value="${esc(state.search)}"></label><select id="filter-status" class="filter" aria-label="Filter by status"><option value="all">All statuses</option>${options(statuses, state.status, statusNames)}</select><select id="filter-type" class="filter" aria-label="Filter by card type"><option value="all">All types</option>${options(types, state.type)}</select>${["table", "calendar"].includes(state.view) ? "" : cardIdsButton(storage, icon)}${sourceMenuHTML({ state, esc, icon, viewLabel, safeColor })}${bookmarks.button("view", state.project.id, state.view)}</div><div class="toolbar-right"><select id="sort" class="filter" aria-label="Sort cards">${sortGroups.map(([group, values]) => [group, values.filter((value) => sortOffered(value, state.config))]).filter(([, values]) => values.length).map(([group, values]) => (group ? `<optgroup label="${group}">${options(values, state.sort, sortNames)}</optgroup>` : options(values, state.sort, sortNames))).join("")}</select></div><div class="view-controls"></div></div>`;
  }
  const content = $("#view-content");
  // Tree, Table, Kanban with its columns, Month, Agenda, Capacity's table and a board's tools carry
  // data-keep-scroll.
  const restoreScroll = keepScroll(content);
  content.className = ["board", "drawing"].includes(state.view) ? "board-content" : "content";
  const allTasks = filteredTasks();
  state.statusTotals = Object.fromEntries(state.config.statuses.map((status) => [status, allTasks.filter((t) => t.status === status).length]));
  const page =
    state.view === "tree"
      ? treePage(allTasks, state.tasks, state.page, undefined, state.sort === "order" ? compareTaskOrder : null)
      : pageOf(allTasks, state.page);
  if (["list", "tree"].includes(state.view)) state.page = page.page;
  const tasks = ["list", "tree"].includes(state.view) ? page.items : allTasks;
  features.viewToolbar();
  if (["board", "drawing"].includes(state.view)) {
    content.innerHTML = boardView();
    if (state.firstFit && state.firstFit === board()?.id) fitFirstFrame();
    updateCamera();
    features.canvasRender();
    features.drawingRender();
    features.timelineRender();
    restoreScroll();
    taskPanelController?.position();
    return;
  }
  const renderers = {
    overview: () => tracker.tilesHTML() + features.overview(),
    list: (tasks) => features.groupedList(tasks, listView, taskRow),
    tree: tree.html,
    table: features.table,
    kanban: kanban.html,
    calendar: features.calendar,
    timeline: features.timeline,
    capacity: features.capacity,
  };
  // Views with their own controls return { controls, html }; the controls go in the toolbar row.
  const view =
    !tasks.length &&
    !["kanban", "overview", "capacity", "table", "timeline", "calendar"].includes(state.view)
      ? `<div class="empty">${icon("leaf")}<h2>${state.tasks.length ? "No cards match" : noCards(state)?.[0] || "Create your first card"}</h2><p>${state.tasks.length ? "No cards match the current filters. Archived cards show only when you select Include archived." : noCards(state)?.[1] || (["list", "tree"].includes(state.view) ? "Choose New → Card to add your first card." : "Add your first card. Then make the plan your own.")}</p>${state.tasks.length ? '<button class="button soft" data-action="filters-reset">Clear filters</button>' : ["list", "tree"].includes(state.view) ? "" : '<button class="button soft" data-action="task-new">${icon("plus")}Add a card</button>'}</div>`
      : renderers[state.view](tasks);
  // Overview is replaced, but not the place where a person types a meal now (tracker-week.js).
  const html = view.html ?? view, plan = state.view === "overview" && content.querySelector(".week-cell.editing")?.closest("[data-tracker-card]");
  if (plan && task(plan.dataset.trackerCard)) morphHTML(content, html, [".week-cell.editing"]);
  else setHTML(content, html, morphPage());
  const controls = $(".view-controls");
  if (controls) controls.innerHTML = view.controls || "";
  if (state.view === "kanban") kanban.cardTaps(content);
  if (state.view === "tree") tree.frame(content);
  features.timelineRender();
  features.adaptToolbar();
  if (!["overview", "table", "timeline"].includes(state.view)) {
    features.pagination(state.view === "tree" ? page.total : allTasks.length, page.pages);
    kanban.drawn(content);
  }
  if (onlyContent) restoreScroll();
}
function typeHTML(t) {
  return `<span class="task-type ${esc(t.type)}" title="${esc(label(t.type))}">${typeIcon(icon, state.config, t.type)}<span>${esc(label(t.type))}</span></span>${t.source?`<small class="source-badge" title="${esc(sourceLabel(t))}">${esc(t.source.provider)} · ${esc(t.source.key)}</small>`:""}`;
}
const rowContext = { state, storage, esc, icon, label, options, statusNames };
const { assigneeHTML, priorityHTML, dueHTML, taskDateButton, inlineTaskFields } = taskFields(rowContext);
const { taskRow, listView } = listRows({ ...rowContext, assigneeHTML, taskDateButton, inlineTaskFields });
const tree = taskTree({ state, icon, taskRow });
function parentOptions(current, exclude) {
  return `<option value="">No parent</option>${home(state, task(exclude)).tasks
    .filter((t) => t.id !== exclude)
    .map(
      (t) =>
        `<option value="${esc(t.id)}" ${current === t.id ? "selected" : ""}>${esc(t.title)}</option>`,
    )
    .join("")}`;
}
function tableView(tasks) {
  const select = (t, key, values, names) =>
    `<select data-task-field="${key}" data-id="${esc(t.id)}" aria-label="${label(key)} for ${esc(t.title)}">${options(values, t[key], names)}</select>`;
  const input = (t, key, type = "text") =>
    `<input type="${type}" data-task-field="${key}" data-id="${esc(t.id)}" value="${esc(key === "tags" ? (t.tags || []).join(", ") : t[key] || "")}" aria-label="${label(key)} for ${esc(t.title)}" ${key === "title" ? 'maxlength="300" required' : ""}>`;
  return `<div class="table-scroll"><table class="task-table"><thead><tr><th>#</th>${["title", "type", "status", "priority", "parent", "assignee", "due", "tags"].map((field) => `<th><button data-action="sort-column" data-field="${field}">${field === "due" ? "Due date" : label(field)}${state.sort === field ? (state.sortDir === 1 ? " ↑" : " ↓") : ""}</button></th>`).join("")}</tr></thead><tbody>${tasks.map((t, index) => `<tr><td>${index + 1}</td><td class="title-cell"><button class="table-open" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(t.title)}">${icon("external")}</button>${input(t, "title")}</td><td>${select(t, "type", types)}</td><td>${select(t, "status", statuses, statusNames)}</td><td>${select(t, "priority", priorities, priorityLabels)}</td><td><select data-task-field="parent" data-id="${esc(t.id)}" aria-label="Parent for ${esc(t.title)}">${parentOptions(t.parent, t.id)}</select></td><td>${input(t, "assignee")}</td><td>${input(t, "due", "date")}</td><td>${input(t, "tags")}</td></tr>`).join("")}</tbody></table></div><button class="add-row" data-action="task-new">${icon("plus")}New row</button>`;
}
const kanban = kanbanBoard({ ...rowContext, inlineTaskFields });

let taskPanelController = null, restoreDialogFocus = null;
// The card in the editor has the selected look in each view. A style rule outlives each redraw of the view, and
// the view's stylesheet reads --open-fill. A bar or event of the calendar keeps its colour, stronger (--open-tint).
const openCardStyle = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, openCardStyle];
const showOpenCard = (id) => openCardStyle.replaceSync(id ? `[data-card="${CSS.escape(id)}"] { --open: 1; --open-fill: var(--selected); --open-tint: color-mix(in srgb, var(--task-field-color) 34%, var(--surface)); --muted: var(--ink-soft); }` : "");
// Small operations open at a width sized to their content instead of the full dialog.
const COMPACT_DIALOGS = ["board", "canvas-note", "canvas-name", "bulk-stickies", "quick-capture", "view", "keyboard-connector", "frame-link", "board-link"];
function showDialog(html, kind, { boardPanel = false, nodeId = null } = {}) {
  finishPopupExits();
  const opener = document.activeElement;
  if (taskPanelController && !closeDialog(false, { confirmDirty: false }))
    return;
  finishPopupExits();
  state.boardTaskEditor = boardPanel
    ? { project: state.project.id, board: state.selectedBoard }
    : null;
  if (boardPanel) {
    state.boardTaskPanel = false;
    renderView();
  }
  state.dialog = boardPanel ? null : kind;
  state.dirty = false;
  $("#dialogs").innerHTML = html;
  const dialog = $("dialog");
  if (COMPACT_DIALOGS.includes(kind)) dialog.classList.add("compact-dialog");
  prepareDialogFocus(dialog);
  restoreDialogFocus = kind === "task"
    ? taskFocus(opener, dialog.querySelector("#task-form")?.dataset.id)
    : () => {
        // Back on the control that opened it, or the menu button when that sits in the closed sidebar.
        const target = opener?.closest?.(".sidebar:not(.open)") ? $(".mobile-menu") : opener;
        if (document.activeElement === document.body && target?.isConnected) focusOnOpen(target);
      };
  if (kind === "task")
    taskPanelController = boardTaskEditor(dialog, {
      $,
      state,
      closeDialog,
      renderView,
      icon,
    });
  else if (["draft-review", "frame-update"].includes(kind))
    taskPanelController = boardObjectDialog(dialog, {
      state,
      board,
      closeDialog,
      nodeId,
      triggerSelector:
        kind === "frame-update" ? ".project-frame-update" : '[data-pro="convert"]',
    });
  else dialog.showModal();
  growFromPress(dialog);
  dialog.addEventListener("cancel", (event) => {
    // A file input's cancel (its file browser dismissed) bubbles here too; only the dialog's own is Escape.
    if (event.target !== dialog) return;
    event.preventDefault();
    closeDialog();
  });
  // Not after the close: a field that loses its focus then sends a last change, and the page would
  // stay marked as unsaved with nothing open.
  const marksDirty = () => {
    if ((state.dialog || state.boardTaskEditor) && !["search", "frame-update"].includes(kind)) state.dirty = true;
  };
  dialog.addEventListener("input", marksDirty);
  dialog.addEventListener("change", marksDirty);
  features.dialogOpened(kind);
  $("[autofocus]", dialog)?.focus();
}
// restoreFocus: false leaves focus where a press outside the card panel put it (F0.23-20).
function closeDialog(force = false, { confirmDirty = true, keepDraft = false, restoreFocus = true } = {}) {
  const dialog = $("#dialogs > dialog");
  if (dialog?.hasAttribute("data-popup-closing")) return true;
  const form = $("#task-form");
  if (!force && form && features.taskBusy()) return false;
  if (form?.dataset.id || form?.dataset.draftNode) {
    void features.flushTask();
    if (!force && !keepDraft && (features.taskHasChanges() ? !form.checkValidity() || !form.elements.title.value.trim() : ownFault(form))) {
      let notice = form.querySelector(".task-close-notice");
      if (!notice) {
        notice = document.createElement("div");
        notice.className = "task-close-notice";
        notice.setAttribute("role", "alert");
        notice.innerHTML = '<p></p><button type="button" class="button small" data-keep-editing>Continue to edit</button><button type="button" class="button small" data-keep-draft>Keep draft and close</button>';
        form.querySelector(".dialog-body").prepend(notice);
        notice.querySelector("[data-keep-editing]").onclick = () => {
          notice.remove();
          const field = form.querySelector(":invalid") || form.elements.title;
          const dates = field.closest(".task-dates-popover");
          if (!dates) return field.focus();
          $("[data-task-dates-open]", form).click();
          focusOnOpen(field, $("[data-task-dates-close]", dates));
        };
        notice.querySelector("[data-keep-draft]").onclick = () => closeDialog(false, { keepDraft: true });
      }
      notice.querySelector("p").textContent = here(`${saveFault(form)} You can also keep this edit as a browser draft.`);
      notice.querySelector("[data-keep-editing]").focus();
      return false;
    }
    confirmDirty = false;
  }
  if (state.boardTaskEditor && !force) {
    if ($("#task-form [type=submit]")?.disabled) return false;
    confirmDirty = false;
  }
  if (
    !force &&
    confirmDirty &&
    state.dirty &&
    !confirm(
      "Close this editor? Your draft stays in this browser.",
    )
  )
    return;
  if (force) features.clearDraft();
  const closedCard = form?.dataset.id;
  cardTrail.clear();
  showOpenCard(null);
  // Navigation guards see an accepted close immediately; only disposal waits for the fade.
  state.dialog = null;
  state.boardTaskEditor = null;
  state.dirty = false;
  closePopup(dialog, () => {
    taskPanelController?.destroy();
    taskPanelController = null;
    features.dialogClosed();
    dialog?.close();
    $("#dialogs").innerHTML = "";
    const restore = restoreFocus ? restoreDialogFocus : null;
    restoreDialogFocus = null;
    requestAnimationFrame(() => {
      if (!$("#dialogs").children.length) restore?.();
      if (itemWindow()?.kind === "card" && !$("#dialogs").children.length) void settleCardWindow(closedCard);
    });
  });
  return true;
}
// A window holding one card, document or board (F0.23-60) is named after it.
function itemWindowTitle() {
  const solo = itemWindow();
  if (!solo || !state.project) return "";
  if (solo.kind === "card") { const t = task(solo.card); return t ? `${t.key ? `${t.key} ` : ""}${t.title}` : ""; }
  if (solo.kind === "document") return state.documents?.find((d) => d.id === state.selectedDocument)?.title || "";
  return state.view === "board" ? board()?.title || state.boards.find((b) => b.id === state.selectedBoard)?.title || "" : "";
}
// A card's own window (F0.23-60) closes with its card once the card's changes are saved; a save
// still waiting or refused, or any other dialog closing, brings the card back instead.
async function settleCardWindow(closed) {
  const { card } = itemWindow();
  if (closed === card || !task(card)) for (let i = 0; i < 50 && sync.entries.size; i++) await new Promise((done) => setTimeout(done, 100));
  if ($("#dialogs").children.length) return;
  if (!task(card) || (closed === card && !sync.entries.size)) window.close();
  else taskDialog(card);
}
const dialogHead = (title) =>
  `<div class="dialog-head"><h2>${esc(title)}</h2><button type="button" class="icon-button" data-action="dialog-close" aria-label="Close dialog">${icon("close")}</button></div>`;
const navigationDefaults = {
  search: "",
  status: "all",
  type: "all",
  sort: "created",
  sortDir: 1,
  extraFilters: {},
  groupBy: "status",
  kanbanGroupBy: "none",
  kanbanCollapsed: [],
  page: 0,
  tableColumns: null,
  tablePreferences: null,
  settingsReturn: "list",
};
function navigationSnapshot() {
  const route = state.helpArticle
    ? { page: "help", article: state.helpArticle, project: state.project?.id || null, view: "help", organisation: state.organisation?.id || null }
    : state.project
    ? {
        project: state.project.id,
        view: state.view,
        document: state.view === "documents" ? state.selectedDocument : null,
        settingsSection: state.view === "settings" ? state.settingsSection || "general" : null,
        settingsDetail: state.view === "settings" ? state.settingsDetail || "" : "",
        board: state.view === "board" ? state.selectedBoard : null,
        gallery: state.view === "board" && !!state.boardGallery,
      }
    : {
        organisation: state.organisation?.id || null,
        page: state.directoryPage || "home",
        settingsSection: state.directoryPage === "settings" ? state.settingsSection : null,
      };
  const preferences = Object.fromEntries(
    Object.entries(navigationDefaults).map(([key, fallback]) => [
      key,
      structuredClone(state[key] ?? fallback),
    ]),
  );
  // Back, Forward and reload come back to Tree's normal layout, the rows opened and closed by hand.
  preferences.collapsed = [...(state.treeMode === "normal" ? state.collapsed : state.treeNormal)];
  preferences.tableCollapsed = [...(state.tableCollapsed || [])];
  return { route, preferences };
}
async function restoreNavigation(entry, stillCurrent = () => true) {
  if (!features.settingsCanLeave()) return false;
  if (state.loading || state.toolDragging || state.kanbanDragging || state.taskReordering) {
    toast("Finish the current action before you go back.");
    return false;
  }
  setLoading(true);
  state.navigation++;
  try {
    if (!(await features.flushTask())) {
      toast("This card is not saved. Save it before you leave it.", true);
      return false;
    }
    await boardQueue;
    if (state.boardConflict) {
      toast("Before you leave this page, review the edit conflicts of the board in Recovery & backups.", true);
      return false;
    }
    if (!stillCurrent()) return false;
    const destination = entry.route;
    if (destination.page === "help") await loadHelp();
    const snapshot =
      destination.project && destination.project !== state.project?.id
        ? await api(`/projects/${destination.project}`)
        : null;
    const organisation =
      !destination.project && destination.organisation
        ? state.organisations.find((o) => o.id === destination.organisation)
        : null;
    if (!destination.project && destination.organisation && !organisation)
      throw new Error("This organisation is no longer available.");
    if (!stillCurrent()) return false;
    if ($("dialog") && !closeDialog(false)) return false;
    features.canvasBeforeRender();
    features.drawingReset();
    state.settingsDirty = false;
    state.dirty = false;
    if (destination.project) {
      if (snapshot) activateProject(snapshot);
      Object.assign(state, structuredClone(navigationDefaults));
      if (!entry.preferences) {
        state.sort = storage.get(`sort:${state.project.id}`, state.allTasks.some(t => Number.isFinite(t.order)) ? "order" : "created");
        state.groupBy = storage.get(`group-by:${state.project.id}`, "status");
        state.kanbanGroupBy = kanbanGroup(storage.get(`kanban-group:${state.project.id}`, "none"));
        state.kanbanCollapsed = storage.get(`kanban-collapsed:${state.project.id}`, []);
      }
      for (const key of Object.keys(navigationDefaults))
        if (entry.preferences && key in entry.preferences)
          state[key] = structuredClone(entry.preferences[key]);
      state.collapsed = new Set(entry.preferences?.collapsed || []);
      state.treeMode = "normal";
      state.tableCollapsed = new Set(entry.preferences?.tableCollapsed || []);
      state.tableFilterSearch = {};
      state.headerMenu = null;
      state.helpArticle = destination.page === "help" ? help.helpArticle(destination.article).id : null;
      state.view = state.helpArticle ? "help" : destination.view;
      state.selectedDocument = destination.document || null;
      state.settingsSection = destination.settingsSection || "general";
      state.settingsDetail = destination.settingsDetail || "";
      state.boardGallery = !!destination.gallery;
      if (state.view === "board") {
        if (
          destination.board &&
          state.boards.some((b) => b.id === destination.board)
        )
          state.selectedBoard = destination.board;
        state.history = [];
        state.future = [];
        state.selectedNode = state.selectedEdge = null;
        state.selectedEdges?.clear();
        storage.set(`board:${state.project.id}`, state.selectedBoard);
        loadCamera();
        // A link to a frame keeps its own view.
        if (destination.frame) state.firstFit = null;
      }
      if (!state.helpArticle) storage.set(`view:${state.project.id}`, state.view);
    } else {
      clearProject();
      state.organisation = organisation || state.organisation;
      // People and teams live in Settings → Details & people, which their old pages' links open.
      const directory = ["teams", "people"].includes(destination.page);
      state.directoryPage = directory || destination.page === "settings" ? "settings" : null;
      if (state.directoryPage === "settings") {
        state.settingsSection = directory ? "organisation" : destination.settingsSection || "personal";
        state.settingsDetail = "";
      }
      state.helpArticle = destination.page === "help" ? help.helpArticle(destination.article).id : null;
      if (state.organisation)
        storage.set("organisation", state.organisation.id);
    }
    renderApp();
    if (destination.view === "board" && !destination.gallery) {
      await features.drawingSettled();
      if (stillCurrent() && destination.frame)
        focusLinkedFrame(destination.frame);
    }
    return true;
  } finally {
    setLoading(false);
  }
}
function focusLinkedFrame(id) {
  const n = board()?.nodes.find((n) => n.id === id),
    c = $("#canvas");
  if (!n || !c) return;
  const height = boardFloor(c);
  const z = Math.min(
    1.5,
    (c.clientWidth - Math.max(140, 2 * railEdge(c) - 12)) / n.w,
    (height - 100) / n.h,
  );
  state.camera = {
    z,
    x: c.clientWidth / 2 - (n.x + n.w / 2) * z,
    y: height / 2 - (n.y + n.h / 2) * z,
  };
  updateCamera();
}
const navigation = browserNavigation({
  capture: navigationSnapshot,
  restore: restoreNavigation,
  onError: (error) => toast(error.message, true),
});
const features = installFeatures({ welcomePage,
  cardSaved: (id) => tracker.cardSaved(id),
  ensureBoard,
  assertWritable,
  signedOut,
  updateSaveState,
  boardDragging: () => !!dragging,
  closeList: () => lists.close(false),
  state,
  taskViews,
  planningViews,
  statusNames,
  colorPicker,
  storage,
  sync,
  api,
  route,
  esc,
  icon,
  label,
  viewLabel,
  options,
  $,
  $$,
  assigneeHTML,
  inlineTaskFields,
  priorityHTML,
  dueHTML,
  bookmarks,
  toast,
  task,
  board,
  renderApp,
  renderView,
  refresh,
  reloadWorkspace: async () => applyWorkspace(await fetchWorkspace({ live: true })),
  applyBoard,
  openProject,
  openView,
  openSelectMenu: (select, anchor) => selectMenus.open(select, anchor),
  canNavigate,
  loadCamera,
  openOrganisation,
  taskDialog,
  draftTaskDialog,
  showDialog,
  closeDialog,
  dialogHead,
  patchTask,
  stillShown,
  viewDrawn: (id) => (id ? undrawn.delete(id) : undrawn.clear()),
  changeBoard,
  addNode,
  saveBoard,
  boardSnapshot,
  remember,
  updateCamera,
  updateEdges,
  safeColor,
  clearProject,
  filteredTasks,
  nodeHTML,
  markdown,
  zoom,
  fitBoard,
  flushBoard: () => boardQueue,
});
kanbanDrag({ state, task, patchTask, renderView, storage, toast, statusNames });
const tracker = trackers({ state, esc, icon, api, route, task, toast, refresh, taskDialog, showDialog, closeDialog, dialogHead, patchTask, flushTask: () => features.flushTask() });
// New organisations are created in a dialog; the current one is edited on the Settings page.
// A new organisation. Settings edits one (organisationForm in project-settings.js).
function organisationDialog() {
  showDialog(`<dialog class="dialog"><form id="organisation-form" data-id="">${dialogHead("A home for your projects")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div><label class="field">Organisation name<input name="title" placeholder="A company, a team, or your own space" maxlength="300" required autofocus></label><label class="field">Description<textarea name="body" rows="3" placeholder="What brings these projects together?"></textarea></label><div class="field">Organisation colour${colorPicker({ label: "Organisation colour", value: "#66856f" })}</div><p>Each organisation has its own project list. You can switch organisations at any time.</p></div><div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">Create organisation</button></div></form></dialog>`, "organisation");
}
function projectDialog(edit = false) {
  if (!canNavigate()) return;
  if (!state.organisation) return organisationDialog();
  if (edit) {
    features.settingsOpen("general");
  } else
    showDialog(
      projectCreateHTML({ state, esc, icon, colorPicker, dialogHead }),
      "project",
    );
}

function draftTaskDialog(nodeId = "new") {
  const node = board()?.nodes.find((n) => n.id === nodeId);
  if (nodeId !== "new" && (!node || node.type !== "draft" || node.locked))
    return;
  if (state.boardTaskEditor && !closeDialog(false, { confirmDirty: false }))
    return;
  taskDialog(null, { ...(node ? draftTaskData(node) : {}), draftNode: nodeId });
}

let trailBusy = false;
const showSourceCard = sourceCard({ state, esc, icon, label, api, route, refresh, toast });
function taskDialog(id = null, defaults = {}, replace = false) {
  if (id && showSourceCard(task(id))) return;
  if (id && window.pencilsHost && window.pencilsHost.openCard(id, task(id)?.project) !== false) return; // in Obsidian a card opens as its note
  finishPopupExits();
  // "follow": opened from inside the editor, so Back can return to the card it replaces (F0.21-98).
  const from = replace === "follow" ? $("#task-form")?.dataset.id : null;
  if (!replace && !$(".task-dialog")) cardTrail.clear();
  if (id && state.project) features.homeVisit("card", task(id)?.project || state.project.id, id);
  if (!id && state.boardTaskEditor && !$("#task-form")?.dataset.id) {
    focusOnOpen($("#task-form [name=title]"), $('.task-dialog [data-action="dialog-close"]'));
    return;
  }
  const project = !id && state.data_sources ? newCardProject(state, defaults) : undefined;
  if (project === "") return toast(NO_NEW_CARDS, true);
  // The rules and the people of the card's own project.
  const own = home(state, id ? task(id) : { project }), { types, statuses } = own.config;
  const t = id
    ? sync.coming(route("tasks", id)) || task(id)
    : {
        title: "",
        body: "",
        type: types.includes("task") ? "task" : types[0],
        status: initialStatus(own.config),
        priority: defaultPriority,
        parent: null,
        // The project's auto-assignee (F0.22-25), while they are in the project.
        assignee: (fieldOn(own.config, "assignee") && projectPeople(own).find((p) => p.id === own.config.default_assignee)?.name) || "",
        due: "",
        tags: [],
        ...(state.view === "calendar" && storage.get("calendar-mode") === "board" ? calendarFilterDefaults(state) : {}),
        ...defaults,
        ...(project && { project }),
      };
  if (!t) return;
  // The choices of the page can be those of another project.
  if (project) {
    if (!statuses.includes(t.status)) t.status = initialStatus(own.config);
    if (!types.includes(t.type)) t.type = types.includes("task") ? "task" : types[0];
    if (!projectPeople(own).some((person) => person.name === t.assignee)) t.assignee = "";
  }
  if (from && id && from !== id) cardTrail.push(from);
  const isDraft = !!t.draftNode;
  state.dialogTask = t;
  const picker = (name, title, value, choices, iconOnly = false) =>
    taskPickerHTML({ name, title, value, choices, iconOnly }, { esc, icon, state });
  const metadata = {
    priority: `<div class="field"><span class="field-name">Priority</span>${picker(
      "priority",
      "Priority",
      t.priority,
      priorities.map((value) => ({
        value,
        label: priorityLabel(value),
        icon: `priority-${value}`,
      })),
    )}</div>`,
    status: `<label class="field"><span class="field-name">Status</span><select name="status" aria-label="Status" ${taskColorAttributes(state, "status", t.status)}>${options(id ? nextStatuses(own.config, t.status) : statuses, t.status, statusNames)}</select></label>`,
    assignee: `<label class="field task-assignee-field"><span class="field-name">Assignee</span><span class="task-assignee-choice"><span data-assignee-avatar>${assigneeHTML(t)}</span><select name="assignee" aria-label="Assignee" ${taskColorAttributes(state, "assignee", t.assignee)} ${assigneeHint(own) ? 'aria-describedby="task-assignee-help"' : ""}>${assigneeOptions(own, t.assignee, esc)}</select></span></label>`,
  };
  // A new card has no actions, so its close button ends the title row instead of a row of its own (F0.21-93).
  const closeButton = `<button type="button" class="icon-button" data-action="dialog-close" aria-label="Close dialog">${icon("close")}</button>`;
  // The type, the ID and the star lead the header; a new card, which has no header, shows its type beside the title.
  const identity = `<div class="task-identity"><div class="task-identity-row">
      ${picker(
        "type",
        "Card type",
        t.type,
        types.map((value) => ({ value, label: label(value), icon: typeIconName(state.config, value) })),
        true,
      )}
    </div>${t.key || id ? `<span class="task-id task-key" title="${esc(t.key || id)}">${esc(t.key || id)}</span>` : isDraft ? '<span class="task-id task-key">Draft</span>' : ""}${id ? bookmarks.button("card", t.project || state.project.id, id) : ""}${id && fromSource(state, t) ? `<button type="button" class="button small task-project" data-action="project-open" data-id="${esc(t.project)}" title="Open the project of this card">${esc(own.project.title)}</button>` : ""}</div>`;
  const html = `<dialog class="dialog task-dialog" aria-label="Card editor"><form id="task-form" data-keep-scroll="card-${esc(id || "")}" class="${id ? "task-edit-form" : "task-create-form"}${id && isTracker(t) ? " tracker-form" : ""}" data-board="${esc(!id && ["board", "drawing"].includes(state.view) ? state.selectedBoard : "")}" data-draft-node="${esc(t.draftNode || "")}" data-id="${esc(id || "")}"${id ? "" : ` data-create-off="${esc((own.config?.create_off || []).join(" "))}"`} data-revision="${esc(t.revision || "")}">
    <div class="dialog-head task-editor-head">${id || isDraft ? `<div class="task-editor-header-row">${id && cardTrail.peek() ? (() => { const name = `Back to ${task(cardTrail.peek())?.key || cardTrail.peek()}`; return `<button type="button" class="icon-button" data-action="task-back" aria-label="${esc(name)}" title="${esc(name)}">${icon("arrow-left")}</button>`; })() : ""}${identity}${id ? `<div class="task-editor-actions" role="group" aria-label="Card actions"><button type="button" class="icon-button danger" data-action="task-delete" data-id="${esc(id)}" aria-label="Delete card" title="Delete card">${icon("trash")}</button><button type="button" class="icon-button" data-feature="task-duplicate" aria-label="Duplicate card" title="Duplicate card">${icon("duplicate")}</button><button type="button" class="icon-button" data-feature="task-archive" aria-label="${t.archived ? "Unarchive card" : "Archive card"}" title="${t.archived ? "Unarchive card" : "Archive card"}">${icon("archive")}</button><button type="button" class="icon-button" data-feature="task-history" aria-expanded="false" aria-label="Version history" title="Version history">${icon("clock")}</button><button type="button" class="icon-button" data-feature="task-comments" aria-expanded="false" aria-label="Card comments" title="Comments">${icon("comment")}</button><button type="button" class="icon-button" data-feature="task-board" aria-pressed="false" aria-label="Card board" title="Card board">${icon("board")}</button></div>` : isDraft ? `<div class="task-editor-actions" role="group" aria-label="Draft actions"><button type="button" class="icon-button" data-feature="draft-finalise" aria-label="Finalise card" title="Finalise card">${icon("task")}</button></div>` : ""}${closeButton}</div>` : ""}<div class="task-title-row">${id || isDraft ? "" : identity}${titleHTML(t.title, esc)}${id || isDraft ? "" : closeButton}</div></div>
    <div class="task-editor-content"><div class="dialog-body" data-keep-scroll="card-body-${esc(id || "")}"><div class="form-error hidden" role="alert"></div>
      <div class="task-metadata"><div class="task-fields field-box">${project && (project !== state.project.id || state.data_sources.filter((dataSource) => dataSource.write).length > 1) ? `<label class="field task-project-field"><span class="field-name">Project</span><select name="project" aria-label="Project">${state.data_sources.filter((dataSource) => dataSource.write).map((dataSource) => `<option value="${esc(dataSource.id)}" ${dataSource.id === project ? "selected" : ""}>${esc(dataSource.title)}</option>`).join("")}</select></label>` : ""}${metadata.assignee}${metadata.status}${metadata.priority}</div><div class="field task-dates"><span class="field-name">Dates</span>${datesValueHTML(icon)}</div>${taskTagsHTML(state, t.tags || [], esc, icon)}</div>
      ${assigneeHint(own) ? `<p id="task-assignee-help" class="sr-only">${esc(assigneeHint(own))}</p>` : ""}
      ${id && isTracker(t) ? tracker.cardHTML(t) : ""}
      ${taskDescriptionHTML(t.body, { esc, icon })}
      ${id || isDraft ? '<span class="task-autosave-status" data-autosave-status role="status" aria-live="polite"></span>' : ""}
      <input type="hidden" name="parent" value="${esc(t.parent || "")}">
      <select name="dependencies" multiple hidden>${[...new Set([...(t.dependencies || []), ...own.tasks.filter(task => task.id !== id).map(task => task.id)])].map(dependency => `<option value="${esc(dependency)}" ${(t.dependencies || []).includes(dependency) ? "selected" : ""}>${esc(dependency)}</option>`).join("")}</select>
      <input type="hidden" name="tags" value="${esc(JSON.stringify(t.tags || []))}">
      <input type="hidden" name="pendingSubtasks" value="${esc(JSON.stringify(t.subtasks || []))}"><input type="hidden" name="creation_request" value="${id ? "" : randomUUID()}">
      ${(t.related_records || []).map(record => `<input type="hidden" name="related_records" value="${esc(record)}">`).join("")}
      ${(t.documents || []).map(document => `<input type="hidden" name="documents" value="${esc(document)}">`).join("")}
      ${(t.boards || []).map(board => `<input type="hidden" name="boards" value="${esc(board)}">`).join("")}
      <input type="hidden" name="notes" value="${esc(JSON.stringify(t.notes || []))}">
      </div>
      <aside class="task-history-panel" aria-label="Card version history" hidden></aside></div>
    ${id || isDraft ? "" : `<div class="dialog-foot task-editor-foot"><div class="task-create-actions"><label class="create-another"><input type="checkbox" name="createAnother" ${t.createAnother ? "checked" : ""}>Create another</label><button class="button primary" type="submit">Create card</button></div></div>`}${datesPanelHTML(t, esc)}</form></dialog>`;
  if (replace && $(".task-dialog")) {
    const template = document.createElement("template");
    template.innerHTML = html;
    prepareDialogFocus(template.content.firstElementChild);
    $(".task-dialog").replaceChildren(
      ...template.content.firstElementChild.childNodes,
    );
    if (taskPanelController) {
      taskPanelController?.destroy();
      taskPanelController = boardTaskEditor($(".task-dialog"), {
        $,
        state,
        closeDialog,
        renderView,
        icon,
      });
    }
    state.dirty = false;
    features.dialogOpened("task");
  } else showDialog(html, "task", { boardPanel: ["board", "drawing"].includes(state.view) });
  showOpenCard($("#task-form")?.dataset.id);
}

// Another project for a new card of a view with data sources: the form is drawn again with its statuses, types and people.
function changeCardProject(select) {
  const { form } = select, data = { ...Object.fromEntries(new FormData(form)), ...features.taskData(form) }, { value } = select;
  // Files and other cards belong to the project that the form had.
  if (/attachments\/a-/.test(data.body + JSON.stringify(data.notes)) || data.parent || data.dependencies.length || data.related_records.length) {
    select.value = state.dialogTask.project;
    return toast("This card has files or relations in the first project. Remove them. Then choose another project.", true);
  }
  taskDialog(null, { ...data, project: value, createAnother: data.createAnother === "on" }, true);
  state.dirty = true;
  $("#task-form [name=project]")?.focus({ preventScroll: true });
}

async function openHelp(article = "start") {
  const id = (await loadHelp()).helpArticle(article).id;
  if (state.helpArticle === id) return;
  const opened = await restoreNavigation({ route: {
    page: "help", article: id, project: state.project?.id || null, view: "help", organisation: state.organisation?.id || null,
  }, preferences: navigationSnapshot().preferences });
  if (opened) {
    window.scrollTo(0, 0);
    $("#help-title")?.focus({ preventScroll: true });
  }
}
// `shown`: what the person saw before the edit, where that is not the record's value. An editor that
// draws itself gives its own ({}: it shows the record).
async function patchTask(id, changes, rerender = true, shown = null) {
  const t = task(id);
  if (!t) throw new Error("The card no longer exists.");
  if (readOnlyCard(t)) return patchOutside(t, changes, rerender);
  const config = configOf(state.config, t);
  if (changes.status && !canTransition(config, t.status, changes.status))
    throw new Error(transitionError(config, t.status, changes.status));
  // Not before the checks above: an edit that they refuse leaves the view as it is.
  shown ||= stillShown(id, changes);
  const done = (status) => config.done.includes(status);
  if (changes.status && done(changes.status) && !done(t.status)) strikeTitle(id);
  const base = structuredClone(t);
  Object.assign(t, changes);
  await sync.enqueue(route("tasks", id), base, changes, { shown });
  if (rerender) renderApp();
  return task(id);
}

// A card that is in no project (F0.24-65): its source gets the change at once, and no queue keeps it for later, when the
// card can be another one. A view also sends what only a card of a project has; that stays out. The changes of one card go
// one after the other, because each one needs the revision that the one before it gave. card: what the source has.
const ONLY_HERE = ["start_time", "due_time", "recurrence", "order"], outsideSaves = new Map();
async function patchOutside({ id }, changes, rerender) {
  const own = Object.fromEntries(Object.entries(changes).filter(([field]) => !ONLY_HERE.includes(field) || !sourceReadOnly(task(id), field)));
  if (Object.keys(own).some((field) => sourceReadOnly(task(id), field))) throw new Error(READ_ONLY);
  const url = route("tasks", id), save = outsideSaves.get(id) || { card: { ...task(id) }, last: Promise.resolve(), waiting: 0, saved: false };
  outsideSaves.set(id, save);
  save.waiting++;
  Object.assign(task(id), own);
  const turn = save.last.then(async () => {
    if (!Object.keys(own).length) return;
    save.card = await api(url, { method: "PATCH", body: { ...own, revision: save.card.revision } });
    save.saved = true;
    if (own.due === null && save.card.due) toast("The due date of Jira shows again. Only Jira can take it out.");
  });
  save.last = turn.catch(() => {});
  try { await turn; } finally {
    const shown = task(id);
    if (!--save.waiting) {
      outsideSaves.delete(id);
      // After a refusal, a refresh can already show a newer card.
      if (shown && (save.saved || shown.revision === save.card.revision)) Object.assign(shown, save.card);
    }
    if (rerender) renderApp();
  }
  return task(id);
}

// Takes the marks of the values that an edit in the view replaces: the view then shows the edit.
function stillShown(id, changes) {
  const marks = undrawn.get(id) || {}, shown = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!(key in marks)) continue;
    if (key !== "fields") { shown[key] = marks[key]; delete marks[key]; continue; }
    // A cell sends all custom fields and edits one of them: the marks of the others stay.
    const old = marks.fields || {}, held = task(id).fields || {};
    shown.fields = { ...held };
    marks.fields = { ...old };
    for (const field of Object.keys(value)) if (value[field] !== held[field]) { shown.fields[field] = old[field]; marks.fields[field] = value[field]; }
  }
  return shown;
}

function boardToolbar() {
  // Boards are chosen and created in the board list (board-explorer.js, list-panel.js).
  return `<div class="board-toolbar">${state.selectedBoard ? `<button class="button small" data-action="board-rename">${icon("pencil")}Rename</button>` : ""}${state.selectedBoard ? bookmarks.button("board", state.project.id, state.selectedBoard) : ""}<span class="board-save" id="board-save">${esc(saveIssue([...sync.entries.values()], {storageError:sync.storageError,online:state.online}) ? "" : saveState([...sync.entries.values()],{storageError:sync.storageError,online:state.online}))}</span>${state.boardConflict ? '<button class="button small" data-feature="recovery">Review edits</button>' : ""}</div>`;
}
function boardToolsHTML() {
  const tool = (name, title, action = "board-add", glyph = name) =>
    `<button type="button" class="${state.tool === name ? "active" : ""}" aria-pressed="${state.tool === name}" data-action="${action}" data-tool="${name}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`;
  const groups = [
    ["Navigate", tool("cursor", "Select / move", "board-tool") + tool("hand", "Pan canvas", "board-tool") + `<button type="button" data-pro="search-toggle" aria-label="Search board" title="Search board (Ctrl / ⌘ F)" aria-expanded="false" aria-controls="canvas-search-panel">${icon("search")}</button><button type="button" data-pro="outline" aria-label="Frames" title="Frames and layers" aria-expanded="false" aria-controls="canvas-outline">${icon("list")}</button>`],
    ["Tasks", `<button type="button" data-action="board-task" aria-label="Project cards" title="Project cards" aria-expanded="${!!state.boardTaskPanel}" aria-controls="board-task-panel">${icon("task")}</button><button type="button" data-feature="project-frame-add" data-tool="project-frame" title="Project frame" aria-label="Add Project frame">${icon("project-frame")}</button><button type="button" data-pro="query-add" aria-label="Live card view" title="Live card view">${icon("table")}</button>`],
    ["Create", tool("sticky", "Add sticky note") + tool("text", "Add text") + tool("shape", "Add shape") + `<button type="button" data-feature="image-add" aria-label="Add images or GIFs" title="Images / GIFs · PNG, JPG, WebP or GIF · Up to 10 MB each">${icon("image")}</button><button type="button" data-feature="draw-tool" data-tool="draw" aria-label="Pen" title="Pen (P)">${icon("pencil")}</button><details class="board-menu" data-board-menu="insert"><summary class="icon-summary" aria-label="Insert" title="Insert">${icon("plus")}</summary><div class="board-menu-panel"><button type="button" data-pro="note-add" aria-label="Live note">${icon("documents")}<span>Live note</span></button><button type="button" data-pro="templates" aria-label="Templates">${icon("duplicate")}<span>Templates</span></button><button type="button" data-layout-tool="bulk-notes" aria-label="Bulk notes">${icon("sticky")}<span>Bulk notes</span></button></div></details>`],
    ["Arrange", `<button type="button" data-feature="frame-add" data-tool="frame" title="Frame (F)" aria-label="Draw frame">${icon("frame")}</button>` + tool("grid", "Add grid", "board-add", "table") + tool("connect", "Connect two objects", "board-tool")],
  ];
  // Undo, redo and the view controls (capacity, zoom level, full screen) stay at the foot of the bar
  // while the tools above them scroll.
  const historyGroup = ["History", `<button type="button" data-action="board-undo" title="Undo" aria-label="Undo canvas change" ${state.history.length ? "" : "disabled"}>${icon("undo")}</button><button type="button" data-action="board-redo" title="Redo" aria-label="Redo canvas change" ${state.future.length ? "" : "disabled"}>${icon("redo")}</button>`];
  // Icons only (owner request T40, 1 Nov 2026): each group is named for screen readers.
  const group = ([name, buttons]) => `<div class="board-tool-group" role="group" aria-label="${name}">${buttons}</div>`;
  return `<div class="board-tools" role="toolbar" aria-label="Canvas tools" aria-orientation="vertical" data-board="${esc(board().id)}"><div class="board-tools-scroll" data-keep-scroll="board-tools-${esc(board().id)}">${groups.map(group).join("")}</div><div class="board-controls">${group(historyGroup)}<details class="board-menu" data-board-menu="zoom"><summary class="icon-summary board-zoom" id="zoom-label" data-action="board-zoom" title="Zoom level: double-click to fit the board (Alt+1)" aria-keyshortcuts="Alt+1">${Math.round(state.camera.z * 100)}%</summary><div class="board-menu-panel"><button type="button" data-action="board-fit" title="Alt+1">${icon("fit")}Fit board</button><button type="button" data-action="board-actual-size" title="Ctrl / ⌘ 0">${icon("search")}100%</button><button type="button" data-board-display="minimap" aria-pressed="true" title="M">${icon("board")}Minimap</button><button type="button" data-board-display="grid" aria-pressed="true" title="G">${icon("table")}Background pattern</button></div></details></div></div>`;
}
function boardView() {
  const b = board();
  if (!b)
    return `<div class="empty">${icon("board")}<h2>A little room to think.</h2><p>Create a canvas to connect your cards and ideas.</p><button class="button primary" data-action="board-new">Create a canvas</button></div>`;
  return `<div class="canvas ${state.tool === "hand" ? "pan-mode" : state.tool === "connect" ? "connect-mode" : ""}" id="canvas" tabindex="0" aria-label="Freeform project canvas. Use the tools to add objects. Drag to move them. Double-click to edit.">
    <div class="canvas-world" id="canvas-world"><svg class="canvas-lines" id="canvas-lines">${edgesHTML(b)}</svg>${features.canvasNodes(b).map(nodeHTML).join("")}</div>
    ${boardToolsHTML()}
    ${boardTaskPanelHTML()}${selectionHTML()}
    ${!b.nodes.length ? '<div class="board-empty"><h3>Give your ideas a little room.</h3><p>Add notes, cards, images or shapes.<br>Drop image files here to start.</p></div>' : ""}</div>`;
}
function selectionHTML() {
  return state.selectedEdge
    ? `<div class="board-selection"><button class="button small" data-action="edge-delete">${icon("trash")}Delete connector</button></div>`
    : "";
}
function nodeHTML(n) {
  const t = n.type === "task" ? task(n.task) : null;
  const availability = boardTaskState(n, t, state.taskAvailability);
  return `<div class="board-node ${esc(visualNodeType(n))} ${isTaskNote(n) ? "task-as-note" : ""} ${n.id === state.selectedNode ? "selected" : ""}" data-node="${esc(n.id)}" tabindex="0" role="group" aria-label="${esc(n.type === "task" ? t?.title || "Card not found" : n.text || n.type)}" style="--node-text-align:${textAlignment(n)};left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;${n.color && n.type !== "draw" ? `background:${safeColor(n.color)};` : ""}">${n.type === "task" && !t ? unavailableTaskHTML(n, availability, { esc, icon }) : isTaskNote(n) ? `<div class="node-text">${esc(t?.title || "Note not available")}</div>` : n.type === "task" ? `${t ? `${typeHTML(t)}<span class="task-title">${esc(t.title)}</span><div class="board-task-bottom"><span class="task-type"><span class="status-dot ${esc(t.status)}" ${taskColorAttributes(state, "status", t.status)}></span>${esc(statusNames[t.status])}</span>${assigneeHTML(t)}</div>` : '<span class="task-title">Card was removed</span><span class="field-hint">Remove this card from the canvas.</span>'}` : `<div class="node-text">${esc(n.text)}</div>`}</div>`;
}
function edgesHTML(b) {
  return features.canvasEdges(b);
}
function updateEdges() {
  const svg = $("#canvas-lines");
  if (!svg || !board()) return;
  renderCanvasEdges(svg, edgesHTML(board()), state.camera.z);
}
function updateCamera(animated = false, { persist = true, navigating = false } = {}) {
  if (!animated) cameraMotion.cancel();
  const world = $("#canvas-world"),
    canvas = $("#canvas");
  if (!world) return;
  const { x, y, z } = state.camera;
  world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
  paintBoardBackground(canvas, board()?.settings?.background, state.camera);
  const zoomLabel = $("#zoom-label"), zoomText = `${Math.round(z * 100)}%`;
  if (zoomLabel.textContent !== zoomText) zoomLabel.textContent = zoomText;
  if (persist) storage.set(`camera:${state.selectedBoard}`, state.camera);
  features.canvasCamera({ navigating });
}
function loadCamera() {
  const kept = storage.get(`camera:${state.selectedBoard}`, storage.get(`drawing-camera:${state.selectedBoard}`, null));
  // A phone's first look at a board is fitted when its canvas has a width (fitFirstFrame).
  state.firstFit = !kept && matchMedia("(max-width: 600px)").matches ? state.selectedBoard : null;
  const saved = kept || { x: 15, y: 0, z: 0.85 };
  state.camera =
    [saved.x, saved.y, saved.z].every(Number.isFinite) &&
    saved.z >= 0.001 &&
    saved.z <= 3
      ? saved
      : { x: 15, y: 0, z: 0.85 };
  state.selectedNode = null;
  {
    state.selectedEdge = null;
    state.selectedEdges?.clear();
  }
  state.connectFrom = null;
}
// The first frame, else all objects, across the width; never above 100%. An empty or very wide board keeps its camera.
function fitFirstFrame() {
  const b = board(),
    canvas = $("#canvas");
  if (!canvas?.clientWidth || b.summary) return;
  state.firstFit = null;
  const frame = orderedFrames(b)[0];
  const nodes = frame ? [frame] : b.nodes.filter((n) => !n.layerHidden);
  if (!nodes.length) return;
  const { x, y, w } = bounds(nodes);
  const z = Math.max(0.001, Math.min(1, (canvas.clientWidth - 32) / w));
  if (!frame && z < 0.15) return; // a note is then less than 30px wide
  state.camera = { z, x: (canvas.clientWidth - w * z) / 2 - x * z, y: 16 - y * z };
}
function zoom(multiplier, px, py) {
  const canvas = $("#canvas");
  if (!canvas) return;
  cameraMotion.zoom(
    multiplier,
    px ?? canvas.clientWidth / 2,
    py ?? canvas.clientHeight / 2,
  );
}
let zoomClickedAt = -Infinity;
function fitBoard() {
  const b = board(),
    canvas = $("#canvas");
  if (!b || !canvas) return;
  if (!b.nodes.length) {
    state.camera = { x: 0, y: 0, z: 1 };
    updateCamera();
    return;
  }
  const minX = Math.min(...b.nodes.map((n) => n.x)),
    minY = Math.min(...b.nodes.map((n) => n.y)),
    maxX = Math.max(...b.nodes.map((n) => n.x + n.w)),
    maxY = Math.max(...b.nodes.map((n) => n.y + n.h));
  // Fit above the bottom bar and the phone dock, which float over the board, and beside the tool
  // rail, which phones dock at the bottom.
  const height = boardFloor(canvas),
    phone = !!canvas.querySelector(".phone-board-dock"),
    side = phone ? 16 : Math.max(80, railEdge(canvas) - 12);
  const z = Math.max(
    0.001,
    Math.min(
      1.25,
      (canvas.clientWidth - side * 2) / (maxX - minX),
      (height - 100) / (maxY - minY),
    ),
  );
  state.camera = {
    z,
    x: (canvas.clientWidth - (maxX - minX) * z) / 2 - minX * z + (phone ? 0 : 20),
    y: (height - (maxY - minY) * z) / 2 - minY * z,
  };
  updateCamera();
}
function boardSnapshot() {
  const b = board();
  return structuredClone({
    title: b.title,
    nodes: b.nodes,
    edges: b.edges,
    templates: b.templates || [],
    presentation: b.presentation || [],
    settings: b.settings || {},
    layers: b.layers || [],
  });
}
function remember(snapshot = boardSnapshot()) {
  state.history.push(snapshot);
  const historyLimit = Math.max(1, Math.min(40, Math.floor(300000 / Math.max(1, snapshot.nodes.length + snapshot.edges.length))));
  while (state.history.length > historyLimit) state.history.shift();
  state.future = [];
}
function saveBoard() {
  const b = board(), project = state.project;
  if (!b || b.summary) return;
  features.drawingCheckpoint(true, b, project);
  const base = state.boardBases?.[b.id] || b;
  boardQueue = sync
    .enqueue(route("boards", b.id), base, boardSnapshot(), { snapshot: true })
    .then(() => {
      state.boardBases ||= {};
      state.boardBases[b.id] = structuredClone(b);
      features.drawingCheckpoint(sync.entries.has(`/projects/${project.id}/boards/${b.id}`), b, project);
    });
}
function appStatusHTML() {
  return `<div class="save-state" id="save-state">${headerStatus.html()}</div>`;
}
function updateSaveState() {
  const text=saveState([...sync.entries.values()],{storageError:sync.storageError,online:state.online});
  if ($("#board-save")) $("#board-save").textContent = saveIssue([...sync.entries.values()], { storageError: sync.storageError, online: state.online }) ? "" : text;
  headerStatus.update();
  // A copy that something holds back is not drawn again: its line says in place that the server answers.
  const line = offlineCopy.active && $("[data-copy-line]");
  if (line) line.textContent = copyBanner(offlineCopy.at(state.project?.id), state.online, features.copyHeldHere());
}
function changeBoard(fn, { render = true, adoptNewFrames = true } = {}) {
  if (!board()) return;
  const before = structuredClone(board().nodes);
  remember();
  fn(board());
  const old = new Map(before.map((n) => [n.id, n]));
  const moved = new Set(
    board()
      .nodes.filter(
        (n) =>
          !old.has(n.id) || old.get(n.id).x !== n.x || old.get(n.id).y !== n.y,
      )
      .map((n) => n.id),
  );
  if (moved.size) updateFrameMembership(board().nodes, moved, before, { adoptNewFrames });
  saveBoard();
  if (render) renderView();
  else {
    updateCamera();
    features.canvasSaved();
  }
}
function addNode(type, taskId = null, position = null, draft = null) {
  const canvas = $("#canvas");
  if (!canvas || !board()) return;
  const { x, y, z } = state.camera,
    id = `n-${randomUUID()}`;
  const node = {
    id,
    type,
    x: Math.round(
      ((state.boardTaskPanel
        ? Math.min(
            canvas.clientWidth - 100,
            Math.max(canvas.clientWidth / 2, 560),
          )
        : canvas.clientWidth / 2) -
        x) /
        z -
        110,
    ),
    y: Math.round((canvas.clientHeight / 2 - y) / z - 80),
    w:
      type === "draft"
        ? 320
        : type === "task"
          ? 280
          : type === "text"
            ? 360
            : 220,
    h:
      type === "draft"
        ? 240
        : type === "task"
          ? 180
          : type === "text"
            ? 90
            : 180,
  };
  if (position) {
    node.x = Math.round(position.x);
    node.y = Math.round(position.y);
  }
  if (type === "draft") {
    node.draft = draftTaskFields(draft);
    node.text = draft.body || "";
  } else if (type === "task") node.task = taskId;
  else {
    node.text = "";
    if (type === "sticky") node.color = "#f5e7a2";
  }
  changeBoard((b) => {
    b.nodes.push(node);
    state.selectedNode = id;
    {
      state.selectedEdge = null;
      state.selectedEdges?.clear();
    }
    state.tool = "cursor";
  });
  if (!["task", "draft"].includes(type)) features.canvasEdit(id);
  return node;
}
function boardNameDialog(rename = false) {
  if (rename && !board()) return;
  showDialog(
    `<dialog class="dialog"><form id="board-form" data-rename="${rename}">${dialogHead(rename ? "Name this board" : "A new place to think")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div><label class="field">Board name<input name="title" value="${esc(rename ? board().title : "")}" required maxlength="300" placeholder="Ideas, a roadmap, the big picture…" autofocus></label>${rename ? "" : `<input type="hidden" name="folder" value="${esc(features.boardFolder() || "")}">`}</div><div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">${rename ? "Save name" : "Create canvas"}</button></div></form></dialog>`,
    "board",
  );
}
function boardTaskPanelHTML() {
  if (!state.boardTaskPanel) return "";
  const f = state.boardTaskFilters || {};
  const filter = (name, label, values) =>
    `<label class="field">${label}<select data-board-task-filter="${name}" aria-label="${label}"><option value="">All</option>${values.map(([v, text]) => `<option value="${esc(v)}" ${f[name] === v ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
  return `<aside id="board-task-panel" class="canvas-panel board-task-panel" aria-label="Project cards"><header><h3>Project cards</h3><button type="button" class="icon-button" data-action="board-task-close" aria-label="Close project cards">${icon("close")}</button></header><input type="search" id="board-task-search" aria-label="Search project cards" placeholder="Search by ID or title…" value="${esc(f.search || "")}"><div class="board-task-filters">${filter(
    "status",
    "Card status",
    state.config.statuses.map((s) => [s, statusNames[s] || label(s)]),
  )}${filter(
    "type",
    "Card type",
    state.config.types.map((t) => [t, label(t)]),
  )}${filter("assignee", "Card assignee", [["__unassigned", "Unassigned"], ...[...new Set(state.tasks.map((t) => t.assignee).filter(Boolean))].map((a) => [a, a])])}${filter(
    "placement",
    "Board placement",
    [
      ["off", "Not on this board"],
      ["on", "On this board"],
    ],
  )}</div><div class="board-task-results" aria-live="polite">${boardTaskResultsHTML()}</div><footer><button type="button" class="button primary" data-action="board-create-task">${icon("plus")}New project card</button><button type="button" class="button" data-action="board-create-draft">${icon("pencil")}New draft card</button></footer></aside>`;
}
function boardTaskResultsHTML() {
  const f = state.boardTaskFilters || {},
    current = new Set(
      board()
        .nodes.filter((n) => n.task)
        .map((n) => n.task),
    );
  const tasks = state.tasks.filter(
    (t) =>
      !t.archived &&
      `${t.key || ""} ${t.title}`
        .toLowerCase()
        .includes((f.search || "").toLowerCase().trim()) &&
      (!f.status || t.status === f.status) &&
      (!f.type || t.type === f.type) &&
      (!f.assignee ||
        (f.assignee === "__unassigned"
          ? !t.assignee
          : t.assignee === f.assignee)) &&
      (!f.placement || current.has(t.id) === (f.placement === "on")),
  );
  return `<p class="field-hint">${tasks.length} ${tasks.length === 1 ? "card" : "cards"}</p><div class="task-picker-list">${tasks.map((t) => `<button type="button" class="board-pick" data-action="board-pick" data-id="${esc(t.id)}" aria-label="Add ${esc(t.key || "")} ${esc(t.title)} to board">${typeIcon(icon, state.config, t.type)}<span><small>${esc(t.key || t.id)} · ${esc(statusNames[t.status] || t.status)}</small><strong>${esc(t.title)}</strong><small>${current.has(t.id) ? "On board · Add another card" : esc(t.assignee || "Unassigned")}</small></span>${icon("plus")}</button>`).join("") || '<p id="task-picker-empty">No cards match.</p>'}</div>`;
}
function toggleBoardTasks() {
  if (!board()) return;
  if (state.boardTaskEditor) {
    if (!closeDialog(false, { confirmDirty: false })) return;
    state.boardTaskPanel = false;
  }
  state.boardTaskPanel = !state.boardTaskPanel;
  renderView();
  if (state.boardTaskPanel) focusOnOpen($("#board-task-search"), $('[data-action="board-task"]'));
}
document.addEventListener("input", (event) => {
  const el = event.target;
  if (el.id !== "board-task-search" && !el.matches("[data-board-task-filter]"))
    return;
  state.boardTaskFilters ||= {};
  state.boardTaskFilters[el.dataset.boardTaskFilter || "search"] = el.value;
  $(".board-task-results").innerHTML = boardTaskResultsHTML();
});

document.addEventListener("click", async (event) => {
  const card = event.target.closest(".kanban-card[data-drag-task]");
  if (card && state.kanbanDragging) return;
  // Card padding and metadata open the same editor as its keyboard-accessible title.
  // Leave interactive controls to their own handlers.
  const el = event.target.closest("[data-action]") ||
    (card && !event.target.closest("button,a,input,select,textarea,[contenteditable],[role=button],.kanban-fields")
      ? card.querySelector('[data-action="task-open"]')
      : null);
  if (!el) return;
  const { action, id } = el.dataset;
  try {
    switch (action) {
      case "reload-app":
        if ($("#task-form") && !closeDialog(false, { confirmDirty: false })) return;
        location.reload();
        break;
      case "organisation-settings":
        features.settingsOpen("organisation");
        break;
      case "home":
        if (!canNavigate()) return;
        state.navigation++;
        clearProject();
        delete app.dataset.page; // pressed on Home, it starts again from the top
        renderApp();
        break;
      case "menu":
        setSidebarOpen(!state.menu);
        break;
      case "organisation-new":
        organisationDialog();
        break;
      case "project-new":
        projectDialog();
        break;
      case "settings-close":
        if (features.settingsBack()) break;
        if (!canNavigate()) return;
        state.settingsDirty = false;
        state.dirty = false;
        if (!state.project) {
          state.directoryPage = null;
          renderApp();
          break;
        }
        state.view = state.settingsReturn || "list";
        storage.set(`view:${state.project.id}`, state.view);
        renderApp();
        break;
      case "settings":
        features.settingsOpen(el.dataset.section);
        break;
      case "project-edit":
        projectDialog(true);
        break;
      case "project-open":
        await openProject(id);
        break;
      case "demo":
        if (!state.organisation) {
          organisationDialog();
          break;
        }
        el.disabled = true;
        {
          const p = await api("/demo", {
            method: "POST",
            body: { organisation: state.organisation.id },
          });
          await refresh(false);
          await openProject(p.id);
        }
        break;
      case "help":
      case "help-article":
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        await openHelp(el.dataset.article || id || "start");
        break;
      case "help-back":
        if (history.state?.index > 0) history.back();
        else { clearProject(); renderApp(); }
        break;
      case "dialog-close":
        closeDialog();
        break;
      case "document-new":
      case "document-table":
        await features.createDocument(action === "document-table" ? "Untitled table" : undefined, { type: action === "document-table" ? "table" : "markdown" });
        break;
      // The account's personal space (made on first use), and Today's note or a new document in it.
      // One at a time, so a double click doesn't make two notes for the day.
      case "personal-open":
      case "personal-document":
      case "today":
        personalOpening ||= (async () => {
          const { project } = await api("/personal", { method: "POST", body: {} });
          if (state.project?.id !== project.id && !(await openProject(project.id))) return;
          if (action === "today") await features.today();
          if (action === "personal-document") await features.createDocument();
        })().finally(() => { personalOpening = null; });
        await personalOpening;
        break;
      case "document-template": {
        const menu = el.closest("details");
        menu?.removeAttribute("open");
        await features.documentTemplate(menu?.querySelector("summary") || el);
        break;
      }
      case "task-new":
        taskDialog(null, {
          ...(el.dataset.status ? { status: el.dataset.status } : {}),
          ...(kanbanGroup(el.dataset.kanbanField) !== "none" ? { [el.dataset.kanbanField]: el.dataset.kanbanField === "tags" ? (el.dataset.kanbanValue ? [el.dataset.kanbanValue] : []) : el.dataset.kanbanValue } : {}),
        });
        break;
      case "task-open":
        taskDialog(id);
        break;
      case "task-back": {
        if (trailBusy || event.detail > 1) return;
        trailBusy = true;
        try {
          if (!(await features.flushTask())) return;
          // Skip cards deleted meanwhile; with none left, redraw so Back goes.
          while (cardTrail.peek() && !task(cardTrail.peek())) cardTrail.pop();
          const previous = cardTrail.pop();
          taskDialog(previous || $("#task-form")?.dataset.id, {}, true);
        } finally { trailBusy = false; }
        break;
      }
      case "phone-field": {
        const select = el.closest(".task-row")?.querySelector(`select[data-row-field="${el.dataset.field}"]`);
        if (select) selectMenus.open(select, el);
        break;
      }
      case "wiki-open":
        if ($("#task-form")?.dataset.id) {
          if (await features.flushTask()) {
            taskDialog(id, {}, "follow");
            break;
          }
        }
        closeDialog();
        if (!state.dialog) taskDialog(id);
        break;
      case "task-child":
        closeDialog();
        if (!state.dialog) taskDialog(null, { parent: id });
        break;
      case "task-delete":
        if (!(await features.flushTask())) return;
        if (
          await confirmAction({ anchor: el, title: "Delete this card?", message: "It stays in Settings → Trash for 30 days. Then Pencils deletes it for good.", confirmLabel: "Delete card", danger: true })
        ) {
          await api(route("tasks", id), {
            method: "DELETE",
            body: { revision: $("#task-form").dataset.revision },
          });
          closeDialog(true);
          await refresh();
          toast("Card moved to Trash for 30 days.");
        }
        break;
      case "view": {
        // Home's bar opens its project at the chosen view (F0.21-79).
        if (!state.project) {
          const home = homeProject(), view = el.dataset.view;
          if (!home) break;
          // It opens straight at that view, in one step of the history.
          storage.set(`view:${home.id}`, view === "tasks" ? storage.get(`task-view:${home.id}`, "list") : view === "planning" ? storage.get(`planning-view:${home.id}`, "calendar") : view);
          if (await openProject(home.id)) openView(view);
          break;
        }
        const fromLayout = el.closest(".view-layout-switcher"), fromTray = el.closest(".layout-tray");
        // Pressing the open Documents or Boards tab shows its list (list-panel.js); with the bottom
        // bar, the open Documents tab shows its tray instead (project-layout.js) while a document is open.
        if (["documents", "board"].includes(el.dataset.view) && state.view === el.dataset.view && el.closest(".tabs")) {
          if (!el.hasAttribute("aria-controls")) lists.toggle(el);
          break;
        }
        // The phone layout tray closes with the new view, so focus returns to its tab.
        if (openView(el.dataset.view))
          document
            .querySelector(fromTray ? ".tabs .tab.active" : `${fromLayout ? ".view-layout-switcher" : ".tabs"} [data-view="${el.dataset.view}"]`)
            ?.focus({ preventScroll: true });
        break;
      }
      case "filters-reset":
        state.search = "";
        state.status = "all";
        state.type = "all";
        state.extraFilters = {};
        if (state.view === "table") {
          const p = features.tablePreferences();
          p.filters = [];
          delete p.query;
          features.tablePersist();
        }
        state.page = 0;
        renderView();
        break;
      case "collapse":
        state.collapsed.has(id)
          ? state.collapsed.delete(id)
          : state.collapsed.add(id);
        state.treeMode = "normal"; // the rows as they are now become normal
        renderView(true);
        $(`.tree-toggle[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
        break;
      case "tree-cycle": {
        // All expanded, all collapsed, then normal again, skipping a step that would look the same.
        const order = ["normal", "expanded", "collapsed"];
        const layouts = {
          normal: state.treeMode === "normal" ? state.collapsed : state.treeNormal,
          expanded: new Set(),
          collapsed: new Set(state.tasks.map((t) => t.parent).filter(Boolean)),
        };
        const same = (x, y) => x.size === y.size && [...x].every((v) => y.has(v));
        let next = state.treeMode;
        do next = order[(order.indexOf(next) + 1) % order.length];
        while (next !== state.treeMode && same(layouts[next], state.collapsed));
        if (state.treeMode === "normal") state.treeNormal = new Set(state.collapsed);
        state.collapsed = new Set(layouts[next]);
        state.treeMode = next;
        renderView(true);
        $('[data-action="tree-cycle"]')?.focus({ preventScroll: true });
        break;
      }
      case "sort-column":
        if (state.sort === el.dataset.field) state.sortDir *= -1;
        else {
          state.sort = el.dataset.field;
          state.sortDir = 1;
        }
        renderView();
        break;
      case "board-new":
        boardNameDialog();
        break;
      case "board-rename":
        boardNameDialog(true);
        break;
      case "board-tool":
        state.tool = el.dataset.tool;
        state.connectFrom = null;
        renderView(true);
        break;
      case "board-add":
        addNode(el.dataset.tool);
        break;
      case "board-create-draft":
        draftTaskDialog();
        break;
      case "board-create-task":
        taskDialog();
        break;
      case "board-task-close":
        state.boardTaskPanel = false;
        renderView();
        $('[data-action="board-task"]')?.focus();
        break;
      case "board-task":
        toggleBoardTasks();
        break;
      case "board-pick":
        addNode("task", id);
        break;
      case "node-edit":
        features.canvasEdit(state.selectedNode);
        break;
      case "node-delete":
        if (board()?.nodes.find((n) => n.id === state.selectedNode)?.locked) {
          toast("Unlock the object before you delete it.");
          break;
        }
        changeBoard((b) => {
          b.nodes = b.nodes.filter((n) => n.id !== state.selectedNode);
          b.edges = b.edges.filter(
            (e) => e.from !== state.selectedNode && e.to !== state.selectedNode,
          );
          state.selectedNode = null;
        });
        break;
      case "edge-delete":
        changeBoard((b) => {
          b.edges = b.edges.filter((e) => e.id !== state.selectedEdge);
          {
            state.selectedEdge = null;
            state.selectedEdges?.clear();
          }
        });
        break;
      case "board-fit":
        fitBoard();
        break;
      case "board-actual-size":
        zoom(1 / state.camera.z);
        break;
      case "board-zoom":
        // Double-clicking or double-tapping the zoom level fits the board, like Alt+1.
        if (event.timeStamp - zoomClickedAt < 400) {
          zoomClickedAt = -Infinity;
          fitBoard();
        } else zoomClickedAt = event.timeStamp;
        break;
      case "board-reload":
        if (
          await confirmAction({ anchor: el, title: "Reload this board from disk?", message: "You will lose the board edits that are not saved.", confirmLabel: "Reload" })
        ) {
          await boardQueue;
          state.boardConflict = false;
          state.history = [];
          state.future = [];
          await refresh();
        }
        break;
      case "board-undo":
      case "board-redo": {
        const from = action === "board-undo" ? state.history : state.future,
          to = action === "board-undo" ? state.future : state.history;
        if (from.length) {
          to.push(boardSnapshot());
          Object.assign(board(), from.pop());
          state.selectedNode = null;
          {
            state.selectedEdge = null;
            state.selectedEdges?.clear();
          }
          saveBoard();
          renderView();
        }
        break;
      }
    }
  } catch (error) {
    toast(error.message, true);
    if (action === "demo") el.disabled = false;
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.hasAttribute("data-settings-form")) return;
  if (
    ![
      "organisation-form",
      "project-form",
      "task-form",
      "node-form",
      "board-form",
    ].includes(form.id)
  )
    return;
  event.preventDefault();
  const submit = $('[type="submit"]', form);
  if (submit.disabled) return;
  submit.disabled = true;
  const data = Object.fromEntries(new FormData(form));
  try {
    if (form.id === "organisation-form") {
      const edits = state.settingsEdits, typed = state.settingsTyped, id = form.dataset.id;
      // Settings save the organisation as it changes; only a new one has a button.
      if (id) {
        settingsSaveState(state, "Saving…");
        state.settingsSaving = true;
        state.settingsSavingEdits = edits;
      }
      await boardQueue;
      if (state.boardConflict)
        throw new Error(
          "Before you change organisations, resolve the canvas changes that are not saved.",
        );
      // Only forms with the Teams and People editors send these; others leave them as they are.
      if ("people" in data) data.people = JSON.parse(data.people || "[]");
      if ("teams" in data) data.teams = JSON.parse(data.teams || "[]");
      const organisation = await api(`/organisations${id ? `/${id}` : ""}`, {
        method: id ? "PATCH" : "POST",
        body: { ...data, ...(id ? { revision: form.dataset.revision } : {}) },
      });
      // An edit still to save keeps its browser draft.
      if (!id || state.settingsEdits === edits) { features.clearDraft(form); closeDialog(true); }
      applyWorkspace(await fetchWorkspace());
      // The open project takes the save's version too, or its change event draws the page a second time.
      if (id && state.project) await refresh(false);
      if (id) {
        form.dataset.revision = organisation.revision;
        state.settingsFailed = false;
        if (!form.isConnected) {
          // Left during the save: a Settings page shown since is redrawn, unless it has edits of its own.
          if (!state.settingsDirty) renderApp();
        } else if (state.settingsEdits !== edits) {
          // A change made during the save is saved next instead of being redrawn away.
          settingsSaveState(state, "Saved");
          queueMicrotask(() => {
            if (!form.isConnected) return;
            if (form.checkValidity()) form.requestSubmit();
            else settingsInvalid(state, form);
          });
        } else if (state.settingsTyped !== typed) {
          // Reattaching an input being typed in loses its pending native change event.
          settingsSaveState(state, "Editing…");
        } else {
          settingsSaveState(state, "Saved");
          state.settingsDirty = state.dirty = false;
          settingsSettled(form);
          state.settingsKeep = true;
          renderApp();
          state.settingsKeep = false;
        }
      } else {
        state.settingsDirty = false;
        await openOrganisation(organisation.id);
        toast("Organisation created. Add its first project.");
      }
    } else if (form.id === "project-form") {
      data.people = JSON.parse(data.people || "[]");
      if (data.data_sources) data.data_sources = JSON.parse(data.data_sources);
      const edit = form.dataset.edit === "true";
      data.schema = JSON.parse(data.workflowSchema);
      delete data.workflowSchema;
      delete data["workflow-initial"];
      const p = await api(edit ? route() : "/projects", {
        method: edit ? "PATCH" : "POST",
        body: { ...data, ...(edit ? { revision: form.dataset.revision } : {}) },
      });
      state.settingsDirty = false;
      state.dirty = false;
      features.clearDraft(form);
      closeDialog(true);
      await refresh(false);
      await openProject(p.id);
      toast(edit ? "Project updated." : "A fresh page. Make it yours.");
    } else if (form.id === "task-form") {
      const createAnother =
        !form.dataset.id && form.elements.createAnother?.checked;
      delete data.createAnother;
      Object.assign(data, features.taskData(form));
      if (!form.dataset.id) {
        data.subtasks = JSON.parse(data.pendingSubtasks || "[]");
      }
      delete data.pendingSubtasks;
      delete data.subtaskTitle;
      delete data.subtaskType;
      delete data.repeat_unit;
      delete data.repeat_interval;
      const originalTask = task(form.dataset.id);
      if (originalTask?.assignee_id && data.assignee === originalTask.assignee)
        data.assignee_id = originalTask.assignee_id;
      data.parent ||= null;
      data.due ||= null;
      if (form.dataset.draftNode) {
        await features.flushTask();
        return;
      }
      const id = form.dataset.id;
      if (id) {
        await sync.enqueue(
          route("tasks", id),
          features.formBase(form) || task(id),
          data,
        );
        if (sync.entries.has(route("tasks", id)))
          throw new Error(
            "Pencils keeps your draft. Open Recovery to resolve a conflict, or wait for the connection to return.",
          );
      } else {
        const created = await api(route("tasks"), {
          method: "POST",
          body: data,
        });
        if (form.dataset.board) {
          if (!task(created.id)) state.tasks = [...state.tasks, created];
          const target = state.boards.find((b) => b.id === form.dataset.board);
          if (
            target &&
            target.id === state.selectedBoard &&
            !target.nodes.some(
              (n) => n.type === "task" && n.task === created.id,
            )
          )
            addNode("task", created.id);
        }
        await features.commitRelationships(created.id);
      }
      features.clearDraft(form);
      const wasPanel = !!state.boardTaskEditor;
      // Closed while it was made: another form can be open now.
      if (!form.isConnected) await refresh();
      else if (createAnother) {
        await refresh();
        closeDialog(true);
        taskDialog(null, {
          project: data.project,
          type: data.type,
          parent: data.parent,
          status: data.status,
          priority: data.priority,
          assignee: data.assignee,
          start: data.start || "",
          due: data.due || "",
          createAnother: true,
        });
      } else {
        closeDialog(true);
        if (wasPanel) state.boardTaskPanel = true;
        await refresh();
      }
      // The card shows the save. Focus goes back to New, so only a screen reader needs the words.
      if (!id) {
        const said = Object.assign(document.createElement("span"), { className: "sr-only", textContent: "Card created." });
        $("#toasts").append(said);
        setTimeout(() => said.remove(), 3500);
      }
    } else if (form.id === "node-form") {
      for (const key of ["x", "y", "w", "h"]) data[key] = Number(data[key]);
      const minimum = nodeMinimum(
        board().nodes.find((n) => n.id === form.dataset.id),
      );
      data.w = Math.max(minimum.w, data.w);
      data.h = Math.max(minimum.h, data.h);
      if (state.boardConflict)
        throw new Error("Before you save objects, review the edit conflicts of the board in Recovery & backups.");
      changeBoard((b) =>
        Object.assign(
          b.nodes.find((n) => n.id === form.dataset.id),
          data,
        ),
      );
      closeDialog(true);
    } else if (form.id === "board-form") {
      await boardQueue;
      if (state.boardConflict)
        throw new Error(
          "Before you switch boards, review the edit conflicts of the board in Recovery & backups.",
        );
      const rename = form.dataset.rename === "true",
        b = board();
      const result = await api(route("boards", rename ? b.id : ""), {
        method: rename ? "PATCH" : "POST",
        body: { ...data, ...(rename ? { revision: b.revision } : {}) },
      });
      state.selectedBoard = result.id;
      closeDialog(true);
      await refresh(false);
      state.view = "board";
      state.boardGallery = false;
      features.drawingReset();
      storage.set(`board:${state.project.id}`, result.id);
      storage.set(`view:${state.project.id}`, "board");
      loadCamera();
      renderApp();
    }
  } catch (error) {
    if (form.id === "organisation-form" && form.dataset.id && form.isConnected) {
      settingsSaveFailed(state, error);
      state.settingsFailed = true;
      return;
    }
    const output = $(".form-error", form);
    if (output) {
      output.textContent = error.message;
      output.classList.remove("hidden");
      output.scrollIntoView({ block: "nearest" });
    } else toast(error.message, true);
  } finally {
    submit.disabled = false;
    // Only a Settings save set it; creating an organisation leaves another save's alone.
    if (form.id === "organisation-form" && form.dataset.id) state.settingsSaving = false;
  }
});
document.addEventListener("input", (event) => {
  if (event.target.id === "search") {
    state.search = event.target.value;
    state.page = 0;
    renderView(true);
  }
});
document.addEventListener("change", async (event) => {
  const el = event.target;
  try {
    if (el.id === "organisation-select") {
      if (!(await openOrganisation(el.value)))
        el.value = state.organisation?.id || "";
    }
    if (el.id === "project-select") {
      // Choosing a project closes the sidebar, as other choices in it do, with focus on its menu
      // button as after Escape; a refused switch leaves the dropdown on the open project.
      if (state.menu) setSidebarOpen(false);
      if (!(await openProject(el.value))) el.value = chosenProjectId();
    }
    if (el.name === "project" && el.form?.id === "task-form") changeCardProject(el);
    if (el.id === "filter-status") {
      state.status = el.value;
      state.page = 0;
      renderView(true);
    }
    if (el.id === "filter-type") {
      state.type = el.value;
      state.page = 0;
      renderView(true);
    }
    if (el.id === "sort") {
      state.sort = el.value;
      storage.set(`sort:${state.project.id}`, state.sort);
      state.sortDir = 1;
      renderView(true);
    }
    if (el.dataset.taskField) {
      const field = el.dataset.taskField,
        id = el.dataset.id,
        t = task(id);
      let value = el.value;
      value = features.cellValue(field, value);
      if (JSON.stringify(t[field]) === JSON.stringify(value)) return;
      const patch = features.cellPatch(id, field, value), next = { ...t, ...patch };
      // A range that ends before it starts can't be saved: say why and put the date back.
      if (["start", "due"].includes(field) && next.start && next.due && next.start > next.due) {
        el.value = t[field] ?? "";
        toast("The start date must be on or before the due date.", true);
        return;
      }
      el.disabled = true;
      await patchTask(id, patch, false);
      if (readOnlyCard(t)) return renderView(true); // its source gives the words of the cell
      el.disabled = false;
      if (field === "status")
        el.innerHTML = options(
          nextStatuses(configOf(state.config, task(id)), task(id).status),
          task(id).status,
          statusNames,
        );
      el.dataset.saved = "true";
      if (state.view === "table")
        document.dispatchEvent(
          new CustomEvent("table-cell-saved", { detail: field }),
        );
      // A save the server refused says why; one waiting to retry points to Recovery.
      const entry = sync.entries.get(route("tasks", id)), refused = !!(entry?.blocked || entry?.conflict);
      if (entry) toast(
        refused && entry.error ? entry.error : "Pencils keeps your edit. Open Recovery to review the unsaved changes.",
        refused,
      );
    }
  } catch (error) {
    toast(error.message, true);
    if (el.id === "organisation-select")
      el.value = state.organisation?.id || "";
    if (el.id === "project-select") el.value = chosenProjectId();
    if (readOnlyCard(task(el.dataset.id))) return renderView(true); // no queue has the change, so the old value shows again
    if (el.dataset.taskField) {
      el.disabled = false;
      el.dataset.unsaved = "true";
      if (el.dataset.taskField === "status")
        el.value = task(el.dataset.id)?.status || el.value;
    }
  }
});
// Choosing the active sort again reverses it (select-menu.js); Manual order has no direction.
document.addEventListener("reselect", (event) => {
  // The dropdown shows Home's project while none is open; choosing it opens it (F0.21-79).
  if (event.target.id === "project-select" && event.target.value !== state.project?.id) event.target.dispatchEvent(new Event("change", { bubbles: true }));
  if (event.target.id !== "sort" || event.target.value !== state.sort || state.sort === "order") return;
  state.sortDir *= -1;
  renderView(true);
});
document.addEventListener("dblclick", (event) => {
  const node = event.target.closest("[data-node]");
  if (node) {
    state.selectedNode = node.dataset.node;
    features.canvasEdit(state.selectedNode);
  }
});
document.addEventListener("pointerdown", (event) => {
  const canvas = event.target.closest("#canvas");
  if (!canvas || event.target.closest("button,select,input,.board-menu")) return;
  if (event.button !== 0 && event.button !== 1) return;
  const element = event.target.closest("[data-node]"),
    edge = event.target.closest("[data-edge]");
  if (edge && state.tool !== "hand" && !spacePressed) {
    state.selectedEdge = edge.dataset.edge;
    state.selectedNode = null;
    renderView(true);
    return;
  }
  if (element && state.tool === "connect" && !spacePressed) {
    const id = element.dataset.node;
    if (!state.connectFrom) {
      state.connectFrom = id;
      state.selectedNode = id;
      renderView(true);
    } else if (id !== state.connectFrom) {
      changeBoard((b) => {
        b.edges.push({
          id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          from: state.connectFrom,
          to: id,
        });
        state.connectFrom = null;
        state.tool = "cursor";
        state.selectedNode = null;
      });
    }
    return;
  }
  if (element && state.tool !== "hand" && !spacePressed && event.button === 0) {
    if (state.boardConflict) return;
    const node = board().nodes.find((n) => n.id === element.dataset.node);
    state.selectedNode = node.id;
    {
      state.selectedEdge = null;
      state.selectedEdges?.clear();
    }
    $$(".board-node").forEach((el) =>
      el.classList.toggle("selected", el.dataset.node === node.id),
    );
    dragging = {
      type: "node",
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      x: node.x,
      y: node.y,
      before: boardSnapshot(),
      moved: false,
    };
  } else {
    state.selectedNode = null;
    {
      state.selectedEdge = null;
      state.selectedEdges?.clear();
    }
    dragging = {
      type: "pan",
      startX: event.clientX,
      startY: event.clientY,
      x: state.camera.x,
      y: state.camera.y,
      moved: false,
    };
  }
  (dragging.type === "node" ? element : canvas).setPointerCapture(
    event.pointerId,
  );
  canvas.focus({ preventScroll: true });
  event.preventDefault();
});
document.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  const dx = event.clientX - dragging.startX,
    dy = event.clientY - dragging.startY;
  if (Math.abs(dx) + Math.abs(dy) > 3) dragging.moved = true;
  if (dragging.type === "pan") {
    state.camera.x = dragging.x + dx;
    state.camera.y = dragging.y + dy;
    updateCamera();
  } else {
    const n = board().nodes.find((n) => n.id === dragging.id);
    n.x = Math.round(dragging.x + dx / state.camera.z);
    n.y = Math.round(dragging.y + dy / state.camera.z);
    const el = $(`[data-node="${n.id}"]`);
    if (el) {
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;
    }
    updateEdges();
  }
});
function endDrag(cancel = false) {
  if (!dragging) return;
  const moved = dragging.moved;
  if (dragging.type === "node") {
    if (cancel) Object.assign(board(), dragging.before);
    else if (dragging.moved) {
      remember(dragging.before);
      saveBoard();
    }
  }
  dragging = null;
  if (moved || cancel) renderView(true);
  else {
    $$(".board-selection").forEach((el) => el.remove());
    $("#canvas")?.insertAdjacentHTML("beforeend", selectionHTML());
    $$(".board-node").forEach((el) =>
      el.classList.toggle("selected", el.dataset.node === state.selectedNode),
    );
  }
}
document.addEventListener("pointerup", () => endDrag());
document.addEventListener("pointercancel", () => endDrag(true));
document.addEventListener(
  "wheel",
  (event) => {
    const canvas = event.target.closest("#canvas");
    if (!canvas) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const rect = canvas.getBoundingClientRect();
      zoom(
        Math.exp(-event.deltaY * 0.007),
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    } else {
      state.camera.x -= event.deltaX;
      state.camera.y -= event.deltaY;
      updateCamera();
    }
  },
  { passive: false },
);
document.addEventListener("keydown", (event) => {
  const typing = event.target.matches(
    'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
  );
  if (state.dialog) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      $("dialog form")?.requestSubmit();
    }
    return;
  }
  // The page behind an open sidebar takes no shortcuts.
  if (typing || state.menu) return;
  if (
    event.key === "n" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    state.project
  ) {
    event.preventDefault();
    taskDialog();
  }
  if (event.key === "/") {
    event.preventDefault();
    showViewTools();
    $("#search, #settings-find")?.focus();
  }
  if (["board", "drawing"].includes(state.view) && state.project) {
    if (event.code === "Space") {
      event.preventDefault();
      spacePressed = true;
      $("#canvas")?.classList.add("pan-mode");
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      $(`[data-action="board-${event.shiftKey ? "redo" : "undo"}"]`)?.click();
    }
    if (
      ["Delete", "Backspace"].includes(event.key) &&
      (state.selectedNode || state.selectedEdge)
    ) {
      event.preventDefault();
      $(
        `[data-action="${state.selectedNode ? "node" : "edge"}-delete"]`,
      )?.click();
    }
    if (event.key === "Enter" && event.target.dataset.node) {
      state.selectedNode = event.target.dataset.node;
      features.canvasEdit(state.selectedNode);
    }
    if (event.key === "Escape") {
      state.tool = "cursor";
      state.connectFrom = null;
      state.selectedNode = null;
      {
        state.selectedEdge = null;
        state.selectedEdges?.clear();
      }
      renderView(true);
    }
    if (
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) &&
      state.selectedNode
    ) {
      event.preventDefault();
      const step = event.shiftKey ? 30 : 5;
      changeBoard((b) => {
        const node = b.nodes.find((n) => n.id === state.selectedNode);
        if (node.locked) return;
        if (event.key === "ArrowLeft") node.x -= step;
        if (event.key === "ArrowRight") node.x += step;
        if (event.key === "ArrowUp") node.y -= step;
        if (event.key === "ArrowDown") node.y += step;
      });
    }
  }
});
document.addEventListener("keyup", (event) => {
  if (event.code === "Space") {
    spacePressed = false;
    if (state.tool !== "hand") $("#canvas")?.classList.remove("pan-mode");
  }
});
window.addEventListener("blur", () => {
  spacePressed = false;
  endDrag(true);
});
window.addEventListener("beforeunload", (event) => {
  // On the way to the sign-in page the queue's edits wait in this browser's storage for the next start.
  const kept = signedOut() && !sync.storageError;
  if (state.dirty || state.settingsDirty || (sync.entries.size && !kept)) {
    event.preventDefault();
    event.returnValue = "";
  }
});
// The last whole project that the check below had on the page, and when.
let whole = {};
setInterval(async () => {
  // First, a session that ended without this page: a sign-out in another tab, a restart of the server.
  // A page that holds its redraws back (the caret in a field) loads nothing below, so it asks here:
  // it must not stay on old data without a word. A hidden tab asks only after it said that its session
  // ended, and a copy asks in leaveCopy.
  await features.sessionEnded(features.refreshBlocked() && !document.hidden && !offlineCopy.active).catch(() => {});
  if (
    !state.session ||
    pollBusy ||
    offlineCopy.active || // leaveCopy in features.js asks the server
    // One list of what a background redraw waits for (F0.22-42), shared with the event stream's.
    features.refreshBlocked()
  )
    return;
  pollBusy = true;
  try {
    const navigation = state.navigation,
      // Another request can find the server first (the session question above): the line about a
      // server that is away is then still on the page.
      wasOnline = state.online && !$("[data-away-line]"),
      data = await fetchWorkspace({ live: true });
    // Something may have started while the lists loaded; a document being worked in also waits.
    if (navigation !== state.navigation || features.refreshBlocked() || document.activeElement?.closest(".documents-workspace"))
      return;
    const listChanged = workspaceSignature(data) !== state.workspaceSignature;
    if (
      state.project &&
      !data.projects.some((p) => p.id === state.project.id)
    ) {
      applyWorkspace(data);
      clearProject();
      renderApp();
      return;
    }
    if (state.project) {
      const activeId = state.project.id, shown = shownBoard();
      // The whole project loads only after a change, and after 5 minutes (less some room for a slow
      // answer), because the server's file watcher can miss one. A change that the event stream
      // brought and another open board count too: the offline copy is the last whole answer.
      if (!listChanged && wasOnline && whole.id === activeId && whole.shown === shown && performance.now() - whole.at < 285_000) {
        const delta = await api(`/projects/${activeId}/delta?since=${whole.version}`, { live: true });
        if (!delta.full && !delta.records.length) return;
      }
      const snapshot = await api(`/projects/${activeId}`, { live: true });
      // The same list again (it had a shorter copy here, without the focused field and the saves
      // in flight: F0.23-100): something may have started while the project loaded.
      if (
        navigation !== state.navigation ||
        state.project?.id !== activeId ||
        features.refreshBlocked() ||
        document.activeElement?.closest(".documents-workspace")
      )
        return;
      whole = { id: activeId, shown, version: snapshot.version, at: performance.now() };
      // Only now: a check that stopped above must find the changed lists again.
      applyWorkspace(data);
      if (
        signature(snapshot) !== state.signature ||
        listChanged ||
        !wasOnline
      ) {
        const oldBoard = board()?.revision;
        applySnapshot(snapshot);
        if (oldBoard !== board()?.revision) {
          state.history = [];
          state.future = [];
        }
        renderApp();
      }
    } else {
      applyWorkspace(data);
      if (listChanged || !wasOnline) renderApp();
    }
  } catch (error) {
    if (error.status === 401) await features.sessionEnded(true).catch(() => {});
    updateSaveState();
  } finally {
    pollBusy = false;
  }
}, 30000);
async function boot() {
  const solo = itemWindow();
  if (solo) document.documentElement.dataset.itemWindow = solo.kind;
  try {
    bootProgress(0.3, "Signing in…");
    if (!(await features.session())) return;
    bootProgress(0.6, "Loading your workspace…");
    applyWorkspace(await fetchWorkspace());
    bootProgress(0.85, "Opening your page…");
    const lastProject = state.projects.find(
      (p) => p.id === storage.get("project", null),
    );
    const lastOrganisation = storage.get(
      "organisation",
      lastProject?.organisation,
    );
    const organisation =
      state.organisations.find((o) => o.id === lastOrganisation) ||
      state.organisations[0];
    // Home and the other pages without a project open in the last organisation, not the first.
    if (organisation) state.organisation = organisation;
    const destination = navigation.initial();
    const bare = /^#project\/([\w-]+)$/.exec(location.hash);
    if (destination) {
      if (!(await restoreNavigation(destination))) renderApp();
    } else if (bare && state.projects.some((p) => p.id === bare[1])) {
      await openProject(bare[1]);
    } else {
      // The app starts on Home (0.20.93).
      if (organisation) storage.set("organisation", organisation.id);
      renderApp();
    }
    navigation.start();
    keepOfflineCopy();
    // A card's own window opens on Overview with the card over it (F0.23-60).
    if (solo?.card) {
      if (state.project && task(solo.card)) taskDialog(solo.card);
      else {
        // Without its card the window is the whole app again.
        delete document.documentElement.dataset.itemWindow;
        history.replaceState(history.state, "", location.href.replace(location.search, ""));
        renderApp();
        toast("This card is no longer available.", true);
      }
    }
  } catch (error) {
    renderApp();
    navigation.start();
    toast(error.message, true);
  }
}
features.start(boot);
boot();

// What a reload for a new release would lose. A card's own window reopens its card from the address.
function unsent() {
  const cardWindow = itemWindow()?.kind === "card" && !features.taskHasChanges() && !features.taskBusy();
  return !!(writing || state.dirty || features.refreshBlocked({ leaving: true, cardWindow }) || hasTypedText());
}
// Obsidian asks a page before it starts again (`leave` in plugin/src/frame-host.js). An open card keeps its first text as the default
// of its fields, so these count only while the page has an unsaved change. A field without a name is not in the save of a card.
if (window.pencilsHost) window.pencilsHost.typed = (unsaved) => hasUnsentWork() || hasTypedText((field) => !unsaved && field.name && field.form?.id === "task-form");
watchAppVersion(version => {
  state.serverAppVersion = version;
  updateSaveState();
  // The browser's own leave prompt guards unsaved edits and queued saves; this asks for the rest.
  applyUpdate(version, unsent, icon("close"), (button) => !(hasUnsentWork() || hasTypedText()) || confirmAction({ anchor: button, title: "Reload now?", message: "You will lose the text and drawings that are not saved or sent.", confirmLabel: "Reload", cancelLabel: "Not now" }));
});
