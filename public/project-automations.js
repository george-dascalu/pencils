import { priorityOptions, priorityLabel, defaultPriority } from "./task-priority.js";
import { randomUUID } from "./uuid.js";
import { projectPeople } from "./teams.js";
import { statusLabel } from "./workflow-model.js";
import { formatDateTime } from "./format-date.js";
import { settingMenu, settingRow, settingSwitch } from "./setting-rows.js";
// A rule as a sentence.
export function ruleSentence(rule, config) {
  const status = (id) => statusLabel(config, id);
  const when = rule.trigger === "due" ? "When a card is due today or overdue"
    : rule.trigger !== "status" ? "When you run it"
    : rule.from && rule.to ? `When Status changes from ${status(rule.from)} to ${status(rule.to)}`
    : rule.to ? `When Status becomes ${status(rule.to)}`
    : rule.from ? `When Status changes from ${status(rule.from)}` : "When Status changes";
  const then = rule.field === "priority" ? `set Priority to ${priorityLabel(rule.value)}`
    : rule.field === "status" ? `set Status to ${status(rule.value)}`
    : rule.field === "tag" ? `add the tag ${rule.value}`
    : rule.value ? `set Assignee to ${rule.value}` : "remove the assignee";
  return `${when}, ${then}.`;
}
export function projectAutomations(ctx) {
  const {
    api,
    route,
    esc,
    icon,
    showDialog: modal,
    dialogHead,
    toast,
    state,
    refresh,
  } = ctx;
  const showDialog = (html, kind) =>
    ctx.settingsCurrent?.() && ["automations", "automation-edit"].includes(kind)
      ? ctx.presentSettings(html, kind)
      : modal(html, kind);
  let rules = [],
    project;
  const row = (rule) => {
    const name = esc(rule.name), at = (action) => `data-automation="${action}" data-id="${esc(rule.id)}"`;
    return settingRow(name, (field) => settingSwitch(`${field} ${at("toggle")} ${rule.enabled ? "checked" : ""}`)
      + settingMenu(`rule-${esc(rule.id)}`, name, icon, [[at("edit"), "pencil", "Edit rule"], [at("preview"), "preview", "Preview run"], [at("remove"), "trash", "Remove"]]),
    { hint: esc(ruleSentence(rule, state.config)), id: `rule-${esc(rule.id)}` });
  };
  async function open(detail = "", valid = () => true) {
    project = state.project.id;
    const data = await api(route("automations"));
    if (!valid()) return;
    rules = data.rules;
    if (detail) {
      if (detail !== "new" && !rules.some((r) => r.id === detail))
        throw new Error("This rule no longer exists.");
      add(detail === "new" ? undefined : detail);
      return;
    }
    showDialog(
      `<dialog class="dialog wide-dialog">${dialogHead("Project automation")}<div class="dialog-body"><div class="setting-group">${rules.map(row).join("") || '<p class="setting-note">This project has no rules.</p>'}</div><button type="button" class="button setting-add" data-automation="add">${icon("plus")}Add a rule</button><p class="setting-note">A rule for due dates runs each minute and uses the UTC date of the server. A rule does not change a field that a data source owns.</p>${data.logs.length ? `<details class="settings-log"><summary>Run history (${data.logs.length})</summary>${data.logs.map((l) => `<p>${esc(l.name)} · ${esc(formatDateTime(l.at))} · ${l.changed} ${l.changed === 1 ? "change" : "changes"} · ${l.errors.length} ${l.errors.length === 1 ? "error" : "errors"}</p>${l.errors.map((e) => `<p>${esc(e.task)}: ${esc(e.error)}</p>`).join("")}`).join("")}</details>` : ""}</div></dialog>`,
      "automations",
    );
  }
  function add(id) {
    const existing = rules.find((r) => r.id === id);
    showDialog(
      `<dialog class="dialog"><form id="automation-form">${dialogHead(existing ? "Edit automation" : "Add automation")}<div class="dialog-body"><label class="field">Name<input name="name" required maxlength="100"></label><label class="field">Trigger<select name="trigger"><option value="manual">Manual</option><option value="status">Status changes</option><option value="due">Due today or overdue</option></select></label><label class="field">From status<select name="from"><option value="">Any</option>${state.config.statuses.map((s) => `<option value="${esc(s)}">${esc(statusLabel(state.config, s))}</option>`).join("")}</select></label><label class="field">To status<select name="to"><option value="">Any</option>${state.config.statuses.map((s) => `<option value="${esc(s)}">${esc(statusLabel(state.config, s))}</option>`).join("")}</select></label><label class="field">Action<select name="field"><option value="priority">Set priority</option><option value="status">Set status</option><option value="assignee">Assign person</option><option value="tag">Add tag</option></select></label><label class="field" data-automation-value>Value<input name="value" required maxlength="100"></label><p>Pencils saves new and changed rules as off. Preview the affected cards before you turn on a rule.</p><p class="form-error" role="alert"></p></div><div class="dialog-foot"><button type="submit" class="button primary">Save rule as off</button></div></form></dialog>`,
      "automation-edit",
    );
    const form = document.querySelector("#automation-form");
    if (existing)
      for (const key of ["name", "trigger", "from", "to", "field"])
        if (form.elements[key]) form.elements[key].value = existing[key] || "";
    function controls(value = "") {
      for (const key of ["from", "to"]) {
        const input = form.elements[key];
        input.closest("label").hidden =
          form.elements.trigger.value !== "status";
        input.disabled = form.elements.trigger.value !== "status";
      }
      const field = form.elements.field.value;
      const choices =
        field === "priority"
          ? priorityOptions.map((v) => [
              v,
              priorityLabel(v),
            ])
          : field === "status"
            ? state.config.statuses.map((v) => [
                v,
                statusLabel(state.config, v),
              ])
            : field === "assignee"
              ? [
                  ["", "Unassigned"],
                  ...projectPeople(state).map((p) => [p.name, p.name]),
                ]
              : null;
      form.querySelector("[data-automation-value]").innerHTML =
        `${field === "priority" ? "Priority" : field === "status" ? "Status" : field === "assignee" ? "Assignee" : "Tag"}${choices ? `<select name="value">${choices.map(([v, label]) => `<option value="${esc(v)}" ${v === (value || (field === "priority" ? defaultPriority : "")) ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>` : `<input name="value" value="${esc(value)}" required maxlength="100">`}`;
    }
    controls(existing?.value || "");
    form.elements.trigger.addEventListener("change", () =>
      controls(form.elements.value.value),
    );
    form.elements.field.addEventListener("change", () => controls());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const submit = form.querySelector(
        '[type="submit"], .dialog-foot button:last-child',
      );
      if (submit.disabled) return;
      submit.disabled = true;
      state.settingsSaving = !!ctx.settingsCurrent?.();
      try {
        const r = {
          ...Object.fromEntries(new FormData(form)),
          id: existing?.id || randomUUID(),
          enabled: false,
        };
        await api(`/projects/${project}/automations`, {
          method: "POST",
          body: {
            rules: existing
              ? rules.map((rule) => (rule.id === existing.id ? r : rule))
              : [...rules, r],
          },
        });
        ctx.settingsSaved?.();
        if (ctx.settingsCurrent?.()) ctx.openSettings("", { force: true });
        else await open();
      } catch (error) {
        form.querySelector(".form-error").textContent = error.message;
      } finally {
        state.settingsSaving = false;
        submit.disabled = false;
      }
    });
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-automation]");
    if (!b) return;
    const controls = [...(b.closest(".setting-row")?.querySelectorAll("[data-automation]") || [b])];
    e.preventDefault();
    try {
      if (b.dataset.automation === "open")
        return ctx.openSettings ? ctx.openSettings() : await open();
      if (["add", "edit"].includes(b.dataset.automation))
        return ctx.openSettings
          ? ctx.openSettings(b.dataset.id || "new")
          : add(b.dataset.id);
      const r = rules.find((r) => r.id === b.dataset.id);
      if (!r) return;
      controls.forEach(control => { control.disabled = true; });
      state.settingsSaving = !!ctx.settingsCurrent?.();
      if (["toggle", "remove"].includes(b.dataset.automation)) {
        await api(`/projects/${project}/automations`, {
          method: "POST",
          body: {
            rules:
              b.dataset.automation === "remove"
                ? rules.filter((x) => x !== r)
                : rules.map((x) =>
                    x === r ? { ...x, enabled: !x.enabled } : x,
                  ),
          },
        });
        await open();
        document.querySelector(b.dataset.automation === "toggle" ? `[data-automation="toggle"][data-id="${CSS.escape(r.id)}"]` : '[data-automation="add"]')?.focus({ preventScroll: true });
        return;
      }
      if (b.dataset.automation === "preview") {
        const data = await api(`/projects/${project}/automations/${r.id}`, {
          method: "POST",
          body: { preview: true },
        });
        showDialog(
          `<dialog class="dialog">${dialogHead("Automation preview")}<div class="dialog-body"><p>Changes that match: ${data.changes.length}. ${r.trigger === "status" ? "A rule with a status trigger waits until the status of a card changes." : ""}</p>${data.changes.map((c) => `<p>${esc(c.key)} · ${esc(c.title)}: ${esc(JSON.stringify(c.before))} → ${esc(JSON.stringify(c.patch))}${c.sourceOwned ? " · Skipped: source-owned" : ""}</p>`).join("")}<button type="button" class="button primary" id="automation-apply" ${!r.enabled || !data.changes.length ? "disabled" : ""}>Apply ${data.changes.length} changes</button><p class="form-error" role="alert"></p></div></dialog>`,
          "automation-preview",
        );
        document.querySelector("#automation-apply").onclick = async () => {
          try {
            await api(`/projects/${project}/automations/${r.id}`, {
              method: "POST",
              body: {
                preview: false,
                revisions: Object.fromEntries(
                  data.changes.map((c) => [c.id, c.revision]),
                ),
              },
            });
            await refresh(false);
            await open();
          } catch (error) {
            document.querySelector(".form-error").textContent = error.message;
          }
        };
      }
    } catch (error) {
      toast(error.message, true);
    } finally {
      state.settingsSaving = false;
      controls.forEach(control => { control.disabled = false; });
    }
  });
  return { open, renderPage: open };
}
