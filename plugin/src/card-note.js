// What Pencils adds to the note of a card: the title and the fields above the text, and the subtasks below it. Each one
// changes in its place. The rest of the card is in the panel "Card details". The note of a document gets only its title.
import { Menu, Modal, setIcon } from "obsidian";
import { fieldOn } from "../../public/card-fields.js";
import { childType } from "../../public/hierarchy-model.js";
import { projectTags } from "../../public/project-tags.js";
import { sourceReadOnly } from "../../public/source-model.js";
import { taskFieldColor } from "../../public/task-colors.js";
import { priorityLabel, priorityOptions } from "../../public/task-priority.js";
import { formatShortDay } from "../../public/format-date.js";
import { initialStatus, isDone, nextStatuses, statusLabel } from "../../public/workflow-model.js";
import { schema } from "../../server/model.js";
import { membersForProject } from "../../server/teams.js";

const ARROWS = { urgent: "chevrons-up", high: "arrow-up", medium: "equal", low: "arrow-down", none: "chevrons-down" }; // as the List shows the priority
const label = (value) => value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " ");

// The colour of a status or a priority, before its name.
const marked = (one, state, field, value) => {
  const mark = createSpan("pencils-mark");
  mark.style.setProperty("--pencils-color", taskFieldColor(state, field, value));
  if (field === "priority") setIcon(mark, ARROWS[value] || ARROWS.none);
  one.prepend(mark);
  return one;
};

// edit: saves a change of this note. after: draws the fields again.
export function titleHead(title, { edit, after }) {
  const head = createDiv({ cls: "pencils-head", attr: { contenteditable: "false" } });
  const line = head.createEl("h1", { text: title, attr: { contenteditable: "plaintext-only", spellcheck: "false", role: "textbox", "aria-label": "Title", "data-field": "title" } });
  line.addEventListener("keydown", (event) => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Escape") line.textContent = title;
    line.blur();
  });
  line.addEventListener("blur", async () => {
    await new Promise((done) => setTimeout(done)); // Obsidian 1.12 takes the focus away before Escape comes here
    const text = line.textContent.replace(/\s+/g, " ").trim();
    if (text && text !== title && await edit({ title: text })) title = text;
    else line.textContent = title; // also for a title that the store refuses
    after();
  });
  return head;
}

export function warningHead(text) {
  const head = createDiv({ cls: "pencils-head", attr: { contenteditable: "false" } });
  head.createDiv({ cls: "pencils-warning", text });
  return head;
}

export function cardHead(project, task, { app, open, edit, after, fresh, details }) {
  const config = schema(project.project.schema), state = { config }, head = titleHead(task.title, { edit, after }), row = head.createDiv("pencils-fields");
  const add = (field, text, hint, value) => {
    if (!fieldOn(config, field)) return null;
    const one = row.createEl("button", { cls: "clickable-icon", text: text || hint, attr: { type: "button", "data-field": field, "aria-label": label(field), disabled: sourceReadOnly(task, field) || null } });
    if (!text) one.addClass("is-empty");
    else if (value) marked(one, state, field, value);
    return one;
  };
  const list = (field, ...rest) => add(field, ...rest)?.addEventListener("click", async (event) => {
    const at = event.currentTarget.getBoundingClientRect(), now = await fresh();
    if (now) fieldMenu(app, field, now, edit).showAtPosition({ x: at.left, y: at.bottom });
  });
  const day = (field, hint, before, value, time) => {
    const one = add(field, value && [before, formatShortDay(value), time].filter(Boolean).join(" "), hint);
    if (!one) return;
    // Each digit of a typed year is a change, so a year that starts with 0 is not complete.
    // The field for a date of the device lies over the button, so each device shows its own calendar.
    const input = one.createEl("input", { attr: { type: "date", value: value || "", "data-field": field, "aria-label": label(field), max: "9999-12-31", disabled: one.disabled || null } });
    input.addEventListener("click", () => { try { input.showPicker(); } catch { /* a person can type the date */ } });
    input.addEventListener("change", async () => { if (!input.value.startsWith("0") && input.value !== (value || "") && !(await edit({ [field]: input.value || null }))) input.value = value || ""; });
    input.addEventListener("blur", after);
  };
  row.createSpan({ text: task.key, attr: { "data-field": "key" } });
  list("type", label(task.type), "Type");
  if (task.status) list("status", statusLabel(config, task.status), "Status", task.status);
  list("priority", task.priority !== "none" && priorityLabel(task.priority), "Priority", task.priority);
  list("assignee", task.assignee, "Person");
  day("start", "Start", "From", task.start, task.start_time);
  day("due", "Due", "Due", task.due, task.due_time);
  list("tags", task.tags?.map((tag) => `#${tag}`).join(" "), "Tags");
  const parent = project.tasks.find(({ id }) => id === task.parent);
  if (parent && fieldOn(config, "parent")) row.createEl("a", { text: `↑ ${parent.title}`, attr: { "data-field": "parent", "data-id": parent.id } }).addEventListener("click", () => open(parent.id));
  if (details) {
    const more = row.createEl("button", { cls: "clickable-icon", attr: { type: "button", "data-field": "details", "aria-label": "Card details" } });
    setIcon(more, "panel-right");
    more.addEventListener("click", details);
  }
  return head;
}

function fieldMenu(app, field, { project, task, organisation }, edit) {
  const config = schema(project.project.schema), menu = new Menu(), people = membersForProject(project.project, organisation);
  menu.setUseNativeMenu(false); // the menu of the device shows no colour
  const one = (text, on, change) => menu.addItem((item) => item.setTitle(text).setChecked(on).onClick(() => edit(change)));
  const colored = (text, value) => { const title = createFragment(); title.append(text); return marked(title, { config }, field, value); };
  const ask = (text, hint, change) => menu.addItem((item) => item.setTitle(text).setIcon("plus").onClick(() => new Ask(app, hint, (value) => edit(change(value))).open()));
  if (field === "type") for (const type of config.types) one(label(type), type === task.type, { type });
  if (field === "status") for (const status of nextStatuses(config, task.status)) one(colored(statusLabel(config, status), status), status === task.status, { status });
  if (field === "priority") for (const priority of priorityOptions) one(colored(priorityLabel(priority), priority), priority === task.priority, { priority });
  if (field === "assignee") {
    one("Nobody", !task.assignee, { assignee: "", assignee_id: null });
    for (const { id, name } of people) one(name, id === task.assignee_id, { assignee: name, assignee_id: id });
    if (!organisation.people?.length && !organisation.teams?.length) ask("A name…", "Person", (name) => ({ assignee: name, assignee_id: null }));
  }
  if (field === "tags") {
    const own = task.tags || [];
    for (const tag of new Set([...own, ...projectTags(config, project.tasks).map(({ name }) => name)])) one(`#${tag}`, own.includes(tag), { tags: own.includes(tag) ? own.filter((other) => other !== tag) : [...own, tag] });
    menu.addSeparator();
    ask("New tag…", "Tag", (text) => ({ tags: [...new Set([...own, text.replace(/^#/, "")])] }));
  }
  return menu;
}

export class Ask extends Modal { // one line of text. empty: what an empty line means, or nothing happens
  constructor(app, hint, done, { label = hint, button = "Add", value = "", empty = "" } = {}) { super(app); Object.assign(this, { hint, done, label, button, value, empty }); }
  onOpen() {
    this.setTitle(this.hint);
    const form = this.contentEl.createEl("form", "pencils-ask"), input = form.createEl("input", { value: this.value, placeholder: this.empty, attr: { type: "text", "aria-label": this.label, enterkeyhint: "done", maxlength: "300" } });
    form.createEl("button", { cls: "mod-cta", text: this.button, attr: { type: "submit" } });
    form.addEventListener("submit", (event) => { event.preventDefault(); this.close(); const text = input.value.trim() || this.empty; if (text) this.done(text); });
    input.focus();
  }
}

export function cardFoot(project, task, { open, make, change }) {
  const config = schema(project.project.schema), all = project.tasks.filter(({ parent, archived }) => parent === task.id && !archived);
  const done = (one) => isDone(config, one), type = fieldOn(config, "parent") && childType(config, task.type);
  if (!all.length && !type) return null;
  const foot = createDiv({ cls: "pencils-foot", attr: { contenteditable: "false" } });
  if (all.length) foot.createDiv({ cls: "tree-item-self", text: `Subtasks ${all.filter(done).length} of ${all.filter(({ status }) => status).length}` });
  for (const one of all) {
    const line = foot.createDiv({ cls: "tree-item-self is-clickable", attr: { "data-id": one.id } }); // card-view.js compares the HTML: two cards can have subtasks with the same titles
    const mark = line.createEl("button", { cls: "clickable-icon", attr: { type: "button", role: "checkbox", "aria-checked": String(done(one)), "aria-label": "Done", "data-field": `done-${one.id}`, disabled: one.status ? null : true } });
    setIcon(mark, done(one) ? "circle-check" : one.status ? "circle" : "dot"); // a type without a status is never done
    mark.addEventListener("click", (event) => {
      event.stopPropagation();
      const allowed = nextStatuses(config, one.status); // the store gives the reason if the workflow has no way
      change(one.id, { status: done(one) ? initialStatus(config) : config.done.find((status) => allowed.includes(status)) || config.done[0] });
    });
    line.createDiv({ cls: "tree-item-inner", text: one.title });
    line.addEventListener("click", () => open(one.id));
  }
  if (!type) return foot;
  const last = foot.createDiv({ cls: "tree-item-self pencils-new" });
  setIcon(last.createSpan("pencils-plus"), "plus");
  const input = last.createEl("input", { cls: "pencils-add", attr: { type: "text", placeholder: "Add a subtask", "aria-label": "Add a subtask", "data-field": "subtask", enterkeyhint: "done", maxlength: "300" } });
  input.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    input.value = "";
    if (!(await make({ title, type, parent: task.id }))) input.value = title;
  });
  return foot;
}
