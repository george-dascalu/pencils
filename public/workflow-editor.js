// The statuses and the card types of a project, as tables (F0.24-19): Settings → Statuses and Card
// types, and the last two steps of the New project dialog. The whole schema is kept in the hidden
// field `workflowSchema`, which signals each change.
import { ruleDiagram } from "./rule-diagram.js";
import { typeIcon, typeIconName } from "./task-types.js";
import { typeName, typeIconHTML, typeColorHTML, chooseTypeIcon, chooseTypeColor, forgetTypeLook } from "./type-look-settings.js";
import { hierarchyRules } from "./hierarchy-model.js";
import { hasStatus, initialStatus, statusLabel, statusColor } from "./workflow-model.js";
import { settingGroup, settingMenu, settingRow, settingSwitch } from "./setting-rows.js";
import { settingsPages } from "./settings-sections.js";
import { focusOnOpen } from "./open-focus.js";
import { keepScrollAround } from "./keep-scroll.js";

const LIMIT = 40;
// Which statuses a card in `id` can move to, and which types a card of `type` can be under, in words.
export function movesText(model, id) {
  const targets = model.transitions?.[id];
  if (!targets || targets.length === model.statuses.length - 1) return "Each status";
  return targets.length > 1 ? `${targets.length} statuses` : targets.length ? statusLabel(model, targets[0]) : "No status";
}
export function underText(model, type) {
  const h = hierarchyRules(model), parents = model.types.filter((parent) => h.children[parent]?.includes(type));
  if (h.mode === "free" || parents.length === model.types.length) return "Each type";
  return parents.map(typeName).join(", ") || "Nothing";
}

export function workflowEditor(form, config, tasks, { esc, icon, colorPicker }, { section = "all" } = {}) {
  let model = structuredClone(config);
  model.initial_status = initialStatus(model);
  model.status_labels ||= {};
  const diagramUI = { workflow: {}, hierarchy: {} };
  const count = (field, value) => tasks.filter((t) => t[field] === value).length;
  const host = document.createElement("fieldset");
  host.className = "structure-editor";
  form.querySelector(".dialog-body").append(host);
  function sync() {
    form.elements.workflowSchema.value = JSON.stringify(model);
  }
  const label = (id) => statusLabel(model, id);
  // The Settings page has these words below its title.
  const note = (id) => (section === "all" ? settingsPages.find(([page]) => page === id)[4] : "");
  // The rows and the columns of a table of boxes; `box` gives the attributes of one, or "" for none.
  const matrix = (rows, columns, box) =>
    `<div class="rule-matrix-wrap"><table class="rule-matrix"><thead><tr><td></td>${columns.map(([, text]) => `<th scope="col">${text}</th>`).join("")}</tr></thead><tbody>${rows.map(([row, text]) => `<tr><th scope="row">${text}</th>${columns.map(([column]) => {
      const attributes = box(row, column);
      return attributes ? `<td><label><input type="checkbox" ${attributes}></label></td>` : '<td class="none"></td>';
    }).join("")}</tr>`).join("")}</tbody></table></div>`;
  const diagramHTML = (id) =>
    `<button type="button" class="button setting-add" data-diagram-toggle="${id}" aria-expanded="${!!diagramUI[id].shown}">${icon("connect")}${diagramUI[id].shown ? "Hide the diagram" : "Show as a diagram"}</button><div data-diagram="${id}"></div>`;
  const adder = (kind, attribute) =>
    `<div class="structure-add"><input data-new-${kind} ${attribute} data-settings-staging placeholder="New ${kind}…" aria-label="New ${kind} name" maxlength="${kind === "type" ? 30 : 100}"><button type="button" class="button" data-${kind}-add>${icon("plus")}Add a ${kind}</button></div><p class="form-error" data-${kind}-error role="alert" hidden></p>`;
  function statusRow(id, i) {
    const name = esc(label(id)), cards = count("status", id), last = model.statuses.length === 1;
    const why = cards ? ` · ${cards} card${cards === 1 ? " uses" : "s use"} it` : last ? " · keep one status" : "";
    const menu = settingMenu(`status-${esc(id)}`, name, icon, [["data-status-up", "up", "Move up", i === 0], ["data-status-down", "down", "Move down", i === model.statuses.length - 1], ["data-status-remove", "trash", `Remove${why}`, cards || last]]);
    return `<tr data-workflow-status="${esc(id)}"><th scope="row"><span class="structure-name"><span class="structure-icon" style="color:${statusColor(model, id)}">${icon(model.done.includes(id) ? "check" : "status")}</span><input data-status-name value="${name}" maxlength="100" required></span></th>
      <td><label><input type="checkbox" data-status-completed ${model.done.includes(id) ? "checked" : ""}></label></td>
      <td><label><input type="radio" name="workflow-initial" value="${esc(id)}" data-status-initial ${model.initial_status === id ? "checked" : ""}></label></td>
      <td class="words" data-status-moves="${esc(id)}">${esc(movesText(model, id))}</td>
      <td class="actions">${menu}</td></tr>`;
  }
  function statusesHTML() {
    const rows = model.statuses.map((id) => [id, `<span data-status-label="${esc(id)}">${esc(label(id))}</span>`]);
    return `<div data-workflow-section>${settingGroup("", `<table class="setting-table structure-table workflow-statuses" aria-label="Statuses"><thead><tr><th scope="col">Name</th><th scope="col">Completed</th><th scope="col">Default</th><th scope="col" class="words">Can move to</th><td class="actions"></td></tr></thead><tbody>${model.statuses.map(statusRow).join("")}</tbody></table>${adder("status", "")}`, { note: note("workflow") })}${settingGroup("Possible moves",
      settingRow("Restrict status changes", (at) => settingSwitch(`${at} data-workflow-rules ${model.transitions ? "checked" : ""}`), { hint: "A card can only make the moves that you select.", id: `${form.id}-moves` })
      + (model.transitions ? matrix(rows.map(([id, text]) => [id, `From ${text}`]), rows, (from, to) => from !== to && `data-status-from="${esc(from)}" data-status-target="${esc(to)}" ${model.transitions[from]?.includes(to) ? "checked" : ""}`) + diagramHTML("workflow") : ""), { id: `${form.id}-moves` })}</div>`;
  }
  function typeRow(type) {
    const name = esc(typeName(type)), cards = count("type", type), last = model.types.length === 1;
    const why = cards ? `${cards === 1 ? "1 card uses" : `${cards} cards use`} this type` : last ? "Keep one type" : "Remove";
    return `<tr data-card-type="${esc(type)}"><th scope="row"><span class="structure-name">${typeIconHTML(model, type, { esc, icon })}<span>${name}</span></span></th><td>${typeColorHTML(model, type, false, { colorPicker })}</td><td>${typeColorHTML(model, type, true, { colorPicker })}</td><td><label><input type="checkbox" data-type-status="${esc(type)}" aria-label="${name} cards have a status" ${hasStatus(model, type) ? "checked" : ""}></label></td><td class="words" data-type-under="${esc(type)}">${esc(underText(model, type))}</td><td class="actions"><button type="button" class="icon-button" data-type-remove="${esc(type)}" aria-label="Remove ${esc(typeName(type).toLowerCase())}" title="${why}" ${cards || last ? "disabled" : ""}>${icon("trash")}</button></td></tr>`;
  }
  function typesHTML() {
    const h = hierarchyRules(model), names = model.types.map((type) => [type, esc(typeName(type))]);
    return `<div data-types-section>${settingGroup("", `<table class="setting-table structure-table type-table" aria-label="Card types"><thead><tr><th scope="col">Type</th><th scope="col">Light</th><th scope="col">Dark</th><th scope="col">Status</th><th scope="col" class="words">Can be under</th><td class="actions"></td></tr></thead><tbody>${model.types.map(typeRow).join("")}</tbody></table>${adder("type", "data-type-input")}`, { note: note("hierarchy") })}${settingGroup("Parents and children",
      settingRow("Rule", (at) => `<select ${at} data-hierarchy-mode><option value="free" ${h.mode === "free" ? "selected" : ""}>Free</option><option value="enforced" ${h.mode === "enforced" ? "selected" : ""}>Only as in the table</option></select>`, { hint: "Free lets each type be under each other type. A card can never be under itself.", wide: true, id: `${form.id}-parents` })
      + (h.mode === "enforced" ? matrix(names.map(([type, text]) => [type, `${text} under`]), [["", "No parent"], ...names], (child, parent) => `data-hierarchy-parent="${esc(parent)}" data-hierarchy-child="${esc(child)}" aria-label="${esc(typeName(child))} under ${parent ? esc(typeName(parent)) : "no parent"}" ${(parent ? h.children[parent] || [] : h.roots).includes(child) ? "checked" : ""}`) + diagramHTML("hierarchy") : ""), { id: `${form.id}-parents` })}</div>`;
  }
  // The names of the controls and the words that follow a name or a box, set in place, so that a field
  // in use stays as it is.
  function refresh() {
    for (const row of host.querySelectorAll("[data-workflow-status]")) {
      const name = label(row.dataset.workflowStatus);
      for (const [at, text] of [["[data-status-name]", `Status name: ${name}`], ["[data-status-completed]", `${name} completes a card`], ["[data-status-initial]", `${name} is for new cards`], [".board-menu > summary", `More for ${name}`]]) row.querySelector(at).setAttribute("aria-label", text);
    }
    for (const box of host.querySelectorAll("[data-status-target]")) box.setAttribute("aria-label", `${label(box.dataset.statusFrom)} to ${label(box.dataset.statusTarget)}`);
    for (const el of host.querySelectorAll("[data-status-label]")) el.textContent = label(el.dataset.statusLabel);
    for (const el of host.querySelectorAll("[data-status-moves]")) el.textContent = movesText(model, el.dataset.statusMoves);
    for (const el of host.querySelectorAll("[data-type-under]")) el.textContent = underText(model, el.dataset.typeUnder);
    diagrams();
    sync();
  }
  // Adds `to` to a list or takes it out.
  const toggled = (list, to) => (list.includes(to) ? list.filter((id) => id !== to) : [...list, to]);
  const toggleMove = (from, to) => (model.transitions[from] = toggled(model.transitions[from] || [], to));
  function toggleParent(parent, child) {
    const h = (model.hierarchy = structuredClone(hierarchyRules(model)));
    if (parent) h.children[parent] = toggled(h.children[parent] || [], child);
    else h.roots = toggled(h.roots, child);
  }
  function diagrams() {
    const draw = (id, options) => {
      const at = host.querySelector(`[data-diagram="${id}"]`);
      if (at && diagramUI[id].shown) ruleDiagram(at, { esc, icon, id, ui: diagramUI[id], editable: true, ...options });
    };
    draw("workflow", {
      title: "Possible moves",
      nodes: model.statuses.map((id) => ({ id, label: label(id), icon: model.done.includes(id) ? "check" : "status", done: model.done.includes(id), initial: model.initial_status === id })),
      links: Object.entries(model.transitions || {}).flatMap(([from, targets]) => targets.map((to) => ({ from, to }))),
      hint: "An arrow is a possible move.",
      toggle(from, to) {
        if (from === to) return;
        toggleMove(from, to);
        paint();
        changed();
      },
    });
    const h = hierarchyRules(model);
    draw("hierarchy", {
      title: "Parents and children",
      nodes: [{ id: "@root", label: "No parent", icon: "folder" }, ...model.types.map((id) => ({ id, label: typeName(id), icon: typeIconName(model, id) }))],
      links: [...h.roots.map((to) => ({ from: "@root", to })), ...model.types.flatMap((from) => (h.children[from] || []).map((to) => ({ from, to })))],
      hint: "An arrow goes from a parent to a type that can be under it.",
      toggle(from, to) {
        if (to === "@root") return;
        toggleParent(from === "@root" ? "" : from, to);
        paint();
        changed();
      },
    });
  }
  function paint() {
    // The rebuild keeps focus on the control that had it, in the row of the same status.
    const active = host.contains(document.activeElement) && document.activeElement;
    const data = active && [...active.attributes].find((a) => a.name.startsWith("data-"));
    const inRow = active && active.closest("[data-workflow-status]");
    const had = data && `${inRow ? `[data-workflow-status="${CSS.escape(inRow.dataset.workflowStatus)}"] ` : ""}[${data.name}="${CSS.escape(data.value)}"]`;
    const again = had && host.querySelectorAll(had).length === 1 && had;
    // WebKit lays the emptied editor out mid-rebuild (its diagrams come after), clamping the page or
    // dialog around it to the top: keep where each scroller was (F0.22-92).
    const restoreScroll = keepScrollAround(host);
    host.innerHTML = `<legend class="sr-only">${section === "hierarchy" ? "Card types" : section === "workflow" ? "Statuses" : "Card types and statuses"}</legend><input type="hidden" name="workflowSchema">${section === "workflow" ? "" : typesHTML()}${section === "hierarchy" ? "" : statusesHTML()}`;
    refresh();
    restoreScroll();
    if (again) host.querySelector(again)?.focus({ preventScroll: true });
  }
  function changed() {
    sync();
    form.elements.workflowSchema.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function refuse(kind, message) {
    const error = host.querySelector(`[data-${kind}-error]`);
    error.hidden = false;
    error.textContent = message;
  }
  host.addEventListener("input", (e) => {
    if (!e.target.hasAttribute("data-status-name")) return;
    model.status_labels[e.target.closest("[data-workflow-status]").dataset.workflowStatus] = e.target.value;
    refresh();
  });
  host.addEventListener("change", (e) => {
    const el = e.target, id = el.closest("[data-workflow-status]")?.dataset.workflowStatus;
    const [, dark, coloured] = /^type-(dark-)?color-(.+)$/.exec(el.name || "") || [];
    // These change in place: the row, or the menu that was used, stays.
    if (el.hasAttribute("data-status-name")) return changed();
    if (el.dataset.statusTarget || "hierarchyParent" in el.dataset) {
      if (el.dataset.statusTarget) toggleMove(el.dataset.statusFrom, el.dataset.statusTarget);
      else toggleParent(el.dataset.hierarchyParent, el.dataset.hierarchyChild);
      refresh();
      return changed();
    }
    if (el.dataset.typeStatus) {
      model.types_no_status = toggled(model.types_no_status || [], el.dataset.typeStatus);
      return changed();
    }
    if (coloured || el.dataset.typeIcon) {
      const type = coloured || el.dataset.typeIcon, row = el.closest("[data-card-type]");
      if (coloured) chooseTypeColor(model, type, !!dark, el.value);
      else chooseTypeIcon(model, type, el.value);
      row.querySelector("[data-select-symbol-preview]").innerHTML = typeIcon(icon, model, type);
      // The first colour also sets the other; the picker in use stays.
      const other = coloured && row.querySelector(`[name="type-${dark ? "" : "dark-"}color-${CSS.escape(type)}"]`).closest(".color-picker");
      if (other) other.outerHTML = typeColorHTML(model, type, !dark, { colorPicker });
      return changed();
    }
    if (el.hasAttribute("data-hierarchy-mode")) model.hierarchy = { ...structuredClone(hierarchyRules(model)), mode: el.value };
    else if (el.hasAttribute("data-workflow-rules")) model.transitions = el.checked ? Object.fromEntries(model.statuses.map((from) => [from, model.statuses.filter((to) => to !== from)])) : null;
    else if (el.hasAttribute("data-status-completed")) model.done = toggled(model.done, id);
    else if (el.hasAttribute("data-status-initial")) model.initial_status = id;
    else return;
    paint();
    changed();
  });
  // A new status can be moved to from no other one until the person allows it.
  function addStatus(name) {
    if (model.statuses.length >= LIMIT) return refuse("status", `A project has ${LIMIT} statuses at most.`);
    const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "status";
    let key = stem;
    for (let n = 2; model.statuses.includes(key); n++) key = `${stem}-${n}`;
    model.statuses.push(key);
    model.status_labels[key] = name;
    if (model.transitions) model.transitions[key] = [];
    return true;
  }
  function removeStatus(id) {
    model.statuses = model.statuses.filter((s) => s !== id);
    model.done = model.done.filter((s) => s !== id);
    delete model.status_labels[id];
    if (model.initial_status === id) model.initial_status = model.statuses[0];
    if (!model.transitions) return;
    delete model.transitions[id];
    for (const s of model.statuses) model.transitions[s] = (model.transitions[s] || []).filter((to) => to !== id);
  }
  // A new type needs no parent and can have each type under it. The other types keep their rules.
  function addType(name) {
    const type = name.toLowerCase().replace(/\s+/g, "-");
    if (model.types.includes(type)) return refuse("type", "This project has this type.");
    if (!/^[a-z0-9_-]+$/.test(type)) return refuse("type", "Use letters, numbers, hyphens or underscores.");
    if (model.types.length >= LIMIT) return refuse("type", `A project has ${LIMIT} types at most.`);
    const { mode, roots, children } = hierarchyRules(model);
    model.types = [...model.types, type];
    model.hierarchy = { mode, roots: [...roots, type], children: { ...children, [type]: [...model.types] } };
    return true;
  }
  function removeType(type) {
    const { mode, roots, children } = hierarchyRules(model), without = (list) => list.filter((t) => t !== type);
    model.types = without(model.types);
    model.hierarchy = { mode, roots: without(roots), children: Object.fromEntries(model.types.map((t) => [t, without(children[t] || [])])) };
    model.types_no_status = model.types_no_status?.filter((t) => t !== type);
    forgetTypeLook(model, type);
  }
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.closest("[data-workflow-status]")?.dataset.workflowStatus, i = model.statuses.indexOf(id);
    const kind = b.hasAttribute("data-status-add") ? "status" : b.hasAttribute("data-type-add") ? "type" : "";
    let focus;
    if (b.hasAttribute("data-diagram-toggle")) {
      const ui = diagramUI[b.dataset.diagramToggle];
      ui.shown = !ui.shown;
      return paint();
    }
    if (kind) {
      const input = host.querySelector(`[data-new-${kind}]`), name = input.value.trim();
      if (!name) return focusOnOpen(input, b);
      if (!(kind === "status" ? addStatus : addType)(name)) return;
      focus = `[data-${kind}-add]`;
    } else if (b.hasAttribute("data-type-remove")) {
      removeType(b.dataset.typeRemove);
      focus = "[data-type-add]";
    } else if (b.hasAttribute("data-status-remove")) {
      removeStatus(id);
      focus = "[data-status-add]";
    } else if (b.hasAttribute("data-status-up") || b.hasAttribute("data-status-down")) {
      const j = i + (b.hasAttribute("data-status-up") ? -1 : 1);
      [model.statuses[i], model.statuses[j]] = [model.statuses[j], model.statuses[i]];
      focus = `[data-workflow-status="${CSS.escape(id)}"] .board-menu > summary`;
    } else return;
    paint();
    changed();
    if (kind) focusOnOpen(host.querySelector(`[data-new-${kind}]`), host.querySelector(focus));
    else host.querySelector(focus)?.focus({ preventScroll: true });
  });
  host.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches("[data-new-status], [data-new-type]")) return;
    e.preventDefault();
    e.target.nextElementSibling.click();
  });
  paint();
  return () => {
    model = JSON.parse(form.elements.workflowSchema.value);
    paint();
  };
}
