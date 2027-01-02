// The cards that are due today or before, from the properties that Obsidian keeps in memory: no note is read for this list.
import { localDate } from "../../public/task-visibility.js";
import { formatShortDay } from "../../public/format-date.js";

// The cards of a project: [{ file, id, key, title, status, due… }]. `folder` has the notes, and `idOf` gives the ID that the store has for one.
export function cardsOf(app, folder, idOf) {
  const files = app.vault.getAbstractFileByPath(folder)?.children || [];
  return files.flatMap((file) => { const data = file.extension === "md" && app.metadataCache.getFileCache(file)?.frontmatter; return data?.kind === "task" && data.id === idOf(file) ? { ...data, file } : []; /* Sync can keep a second version beside the note */ });
}

export function dueCards(projects, cards, now = new Date()) {
  const today = localDate(now), order = ({ due, due_time, title }) => `${due} ${due_time || "24:00"} ${title}`;
  return projects.flatMap(({ id: project, done, noStatus = [], due: used }) => (used ? cards(project) : []).flatMap(({ id, title, type, status, due, due_time, archived }) => {
    const day = String(due ?? "").slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today || archived || noStatus.includes(type) || done.includes(status)) return [];
    return { project, id, title: String(title), due: day, due_time, late: day < today && formatShortDay(day, now) };
  })).sort((a, b) => (order(a) < order(b) ? -1 : 1));
}
