// The kinds of view that the plugin adds to Obsidian, and the places that a tab can show.
export const TAB = "pencils-tab", PANEL = "pencils-projects", DETAILS = "pencils-card", BOARD = "layout-dashboard";
export const VIEWS = { list: "list", tree: "list-tree", table: "table", kanban: "square-kanban", calendar: "calendar-days", timeline: "gantt-chart", capacity: "users" };
export const nameOf = (view) => view[0].toUpperCase() + view.slice(1);
export const iconOf = ({ project, view, document }) => (document ? "file-text" : project === "new-view" ? "layers" : { overview: "layout-grid", settings: "settings", new: "folder-plus" }[view] || VIEWS[view] || BOARD);
export const samePlace = (a, b) => a.project === b.project && a.view === b.view && a.board === b.board && a.document === b.document;
