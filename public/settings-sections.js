// The sections of Settings, in four groups by what they change (F0.24-16): the person, the open
// project, its organisation, or all projects. Each has an ID (in its link), a name, an icon, its
// group and one line that says what it holds.
import { projectPeople } from "./teams.js";
import { projectTags } from "./project-tags.js";

export const settingsPages = [
  ["personal", "Appearance", "sun", "you", "How Pencils looks in this browser."],
  ["boards", "Boards & pen", "board", "you", "What the mouse, the keys, a finger and a pen do on a board, in this browser."],
  ["bars", "Bars & lists", "fit", "you", "The bottom bar, Search and the Projects list."],
  ["hotkeys", "Hotkeys", "keyboard", "you", "Your keyboard shortcuts for commands and bookmarks."],
  ["account", "Account & phone", "person", "you", "Your sign-in, and tokens that send text from your phone."],
  ["general", "General", "settings", "project", "The name, the key, the colour and the organisation of this project."],
  ["teams", "People", "people", "project", "The people who can get cards in this project."],
  ["views", "Layouts", "overview", "project", "The layouts that this project shows."],
  ["workflow", "Statuses", "status", "project", "The order here is the order of the Kanban columns. A completed status counts in the progress. New cards get the default status."],
  ["hierarchy", "Card types", "tree", "project", "Each type has an icon, a colour for light mode and a colour for dark mode. The first colour that you choose sets the other."],
  ["fields", "Card fields", "table", "project", "What a card shows, and your own fields."],
  ["tags", "Tags", "tag", "project", "The tags that this project's cards can use. A tag that you make on a card comes here too. A new name or a deletion changes each card with the tag."],
  ["automation", "Automation", "repeat", "project", "Rules that change cards for you. A rule runs one time for each trigger, and it does not start other rules."],
  ["sources", "Connections", "link", "project", "Cards from other apps, notes from files, and a link for your calendar."],
  ["trash", "Trash", "trash", "project", "Deleted cards, documents and boards. They stay here for 30 days."],
  ["audit", "Audit log", "clock", "project", "Who made, changed, deleted or restored each item in the last 365 days."],
  ["advanced", "Archive & delete", "archive", "project", "Earlier versions of these settings, and the end of the project."],
  ["organisation", "Details & people", "folder", "organisation", "The name, the people and the teams of this organisation."],
  ["backups", "Backups & accounts", "upload", "workspace", "Saved versions of all projects, and who can sign in."],
  ["diagnostics", "Debug", "activity", "workspace", "What failed, newest first. Give this list to the person who helps you."],
];
// A saved view has no workflow, people or tags of its own: its cards have those of their projects.
const savedViewPages = [
  ["general", "General", "settings", "project", "The name, the colour and the organisation of this view."],
  ["data-sources", "Data sources", "link", "project", "The projects, the calendars, the Jira queries and the notes that this view shows."],
  ["views", "Layouts", "overview", "project", "The layouts that this view shows."],
  ["audit", "Audit log", "clock", "project", "Who changed these settings in the last 365 days. The changes of a card are in the log of its project."],
  ["advanced", "Archive & delete", "archive", "project", "Earlier versions of these settings, and the end of the view."],
];
// Links from before F0.24-16 to a section that is now part of another one.
const moved = { import: "sources" };
// Without a project, only the groups that need none; a personal space has no project settings but
// its Trash, and no organisation.
export const pagesFor = (project) => project?.saved_view ? settingsPages.flatMap((page) => (page[3] !== "project" ? [page] : page[0] === "general" ? savedViewPages : [])) : settingsPages.filter(([id, , , group]) => (project?.personal ? group === "you" || group === "workspace" || id === "trash" : project || group !== "project"));
// The section a link names, where it is offered; else the first one.
export const sectionFor = (id, project) => {
  const pages = pagesFor(project);
  return pages.find((page) => page[0] === (moved[id] || id)) || pages[0];
};
// What a section is set to now, for the list on a phone (F0.24-18): only what the page knows
// without a request.
export function sectionValue(id, state, looks) {
  const count = (list, one, many = `${one}s`) => (list?.length ? `${list.length} ${list.length === 1 ? one : many}` : "");
  const { config, project, organisation } = state, look = looks.read();
  const values = {
    personal: () => `${look.theme[0].toUpperCase()}${look.theme.slice(1)}, ${looks.looks.find(([key]) => key === look.look)[1]}`,
    boards: () => (look.navigation === "trackpad" ? "Trackpad" : "Mouse"),
    account: () => state.session?.user?.username || "",
    general: () => project.key,
    teams: () => count(projectPeople(state), "person", "people"),
    "data-sources": () => count([...(project.saved_view?.data_sources || []), ...(state.outside || [])], "data source"),
    workflow: () => count(config.statuses, "status", "statuses"),
    hierarchy: () => count(config.types, "type"),
    fields: () => count(config.fields, "own field"),
    tags: () => count(projectTags(config, state.tasks), "tag"),
    organisation: () => count(organisation?.people, "person", "people"),
  };
  return values[id]?.() || "";
}
// What a group is called: the names of the project and the organisation say what a change reaches.
export function groupTitle(group, state) {
  if (group === "project") return [state.project?.title || "", state.project?.personal ? "" : state.project?.saved_view ? "view" : "project"];
  if (group === "organisation") return [state.organisation?.title || "", "organisation"];
  return group === "you" ? ["You", ""] : ["Workspace", "all projects"];
}
