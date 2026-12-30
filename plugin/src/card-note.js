// What Pencils adds to the note of a card: the title and the fields above the text, and the subtasks below it. Read-only.
// The note of a document gets only its title.
import { setIcon } from "obsidian";
import { fieldOn } from "../../public/card-fields.js";
import { taskFieldColor } from "../../public/task-colors.js";
import { priorityLabel } from "../../public/task-priority.js";
import { formatShortDay } from "../../public/format-date.js";
import { statusLabel } from "../../public/workflow-model.js";
import { schema } from "../../server/model.js";

const label = (value) => value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " ");

export function titleHead(title) {
  const head = createDiv({ cls: "pencils-head", attr: { contenteditable: "false" } });
  head.createEl("h1", { text: title });
  return head;
}

export function cardHead(project, task, open) {
  const config = schema(project.project.schema), state = { config }, head = titleHead(task.title);
  const row = head.createDiv("pencils-fields"), add = (field, text, color) => {
    if (!text || !fieldOn(config, field)) return;
    const one = row.createSpan({ text, attr: { "data-field": field, "aria-label": label(field) } });
    if (color) { one.dataset.color = ""; one.style.setProperty("--pencils-color", color); }
  };
  row.createSpan({ text: task.key, attr: { "data-field": "key" } });
  add("status", statusLabel(config, task.status), taskFieldColor(state, "status", task.status));
  add("priority", task.priority !== "none" && priorityLabel(task.priority), taskFieldColor(state, "priority", task.priority));
  add("assignee", task.assignee, taskFieldColor(state, "assignee", task.assignee));
  add("start", task.start && `From ${formatShortDay(task.start)}`);
  add("due", task.due && `Due ${formatShortDay(task.due)}`);
  add("tags", task.tags?.map((tag) => `#${tag}`).join(" "));
  const parent = project.tasks.find(({ id }) => id === task.parent);
  if (parent && fieldOn(config, "parent")) row.createEl("a", { text: `↑ ${parent.title}`, attr: { "data-field": "parent", "data-id": parent.id } }).addEventListener("click", () => open(parent.id));
  return head;
}

export function cardFoot(project, task, open) {
  const config = schema(project.project.schema), foot = createDiv({ cls: "pencils-foot", attr: { contenteditable: "false" } }), all = project.tasks.filter(({ parent, archived }) => parent === task.id && !archived);
  foot.toggle(all.length > 0);
  if (!all.length) return foot;
  const done = all.filter(({ status }) => config.done.includes(status)).length;
  foot.createDiv({ cls: "tree-item-self", text: `Subtasks ${done} of ${all.length}` });
  for (const one of all) {
    const line = foot.createDiv({ cls: "tree-item-self is-clickable", attr: { "data-id": one.id } }); // card-view.js compares the HTML: two cards can have subtasks with the same titles
    setIcon(line.createDiv("tree-item-icon"), config.done.includes(one.status) ? "circle-check" : "circle");
    line.createDiv({ cls: "tree-item-inner", text: one.title });
    line.addEventListener("click", () => open(one.id));
  }
  return foot;
}
