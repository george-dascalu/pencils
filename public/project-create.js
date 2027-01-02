import { focusOnOpen } from "./open-focus.js";
import { sourceChoice } from "./source-join.js";
import { projectSourcesHTML } from "./source-settings.js";

export function projectCreateHTML({ state, esc, icon, colorPicker, dialogHead }) {
  return `<dialog class="dialog project-create-dialog"><form id="project-form" data-edit="false" data-step="1" novalidate>
    ${dialogHead("New project")}
    <nav class="project-steps" aria-label="Project setup"><ol>${["Details", "Data sources", "Card types", "Statuses"].map((name, i) => `<li><button type="button" class="button" data-project-goto="${i + 1}" ${i ? "disabled" : 'aria-current="step"'}><span>${i + 1}</span> ${name}</button></li>`).join("")}</ol></nav>
    <div class="dialog-body"><div class="form-error hidden" role="alert"></div>
      <section data-project-step="1" class="project-create-details" aria-labelledby="project-step-1"><h3 id="project-step-1" class="sr-only" tabindex="-1">Project details</h3>
        <label class="field">Project name<input name="title" placeholder="What do we work on?" maxlength="300" required autofocus></label>
        <label class="field">Project key<input name="key" aria-label="Project key" placeholder="Automatic, for example WEB" pattern="[A-Za-z][A-Za-z0-9]{1,11}" maxlength="12" aria-describedby="project-key-status" autocapitalize="characters" spellcheck="false"><span id="project-key-status" class="field-hint project-key-status" data-key-status aria-live="polite"></span></label>
        <label class="field">Organisation<select name="organisation" required>${state.organisations.map(o => `<option value="${esc(o.id)}" ${o.id === state.organisation.id ? "selected" : ""}>${esc(o.title)}</option>`).join("")}</select></label>
        <label class="field">Description<textarea name="body" rows="2" placeholder="What is this project for?"></textarea></label>
        <div class="field">Project colour${colorPicker({ label: "Project colour", value: "#66856f" })}</div>
      </section>
      <section data-project-step="2" class="project-create-sources" aria-labelledby="project-step-2" hidden><h3 id="project-step-2" tabindex="-1">Data sources</h3>
        <p class="setting-note">A project can show the cards and the events of other places beside its own cards. You can change this later in its settings.</p>
        <input type="hidden" name="data_sources" value="[]"><div data-project-sources></div></section>
      <section data-project-step="3" aria-labelledby="project-step-3" hidden><h3 id="project-step-3" tabindex="-1">Card types</h3></section>
      <section data-project-step="4" aria-labelledby="project-step-4" hidden><h3 id="project-step-4" tabindex="-1">Statuses</h3></section>
    </div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="button" class="button" data-project-back hidden>Back</button><button type="submit" class="button primary">Next ${icon("arrow")}</button></div>
  </form></dialog>`;
}

// The key is checked as it's typed (F0.22-93): its format here, whether it's taken on the server, which
// names the project using it. A taken key holds the step like any invalid field.
function keyCheck(input, status, api) {
  let timer, asked = "";
  const show = (message) => {
    input.setCustomValidity(message);
    status.textContent = message;
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const key = input.value.trim().toUpperCase();
    asked = key;
    if (!key) return show("");
    if (!/^[A-Z][A-Z0-9]{1,11}$/.test(key)) return show("Use 2–12 letters or digits. Start with a letter.");
    show("");
    timer = setTimeout(async () => {
      const result = await api(`/project-key?key=${encodeURIComponent(key)}`).catch(() => null);
      // A reply for a key since changed, or a failed check (the server checks again on create), is ignored.
      if (result && asked === key) show(result.available ? "" : result.error);
    }, 250);
  });
}

const LAST = 4;
export function projectCreateSteps(form, ctx) {
  const { icon, api, state } = ctx;
  let step = 1, visited = 1;
  const body = form.querySelector(".dialog-body"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  keyCheck(form.elements.key, form.querySelector("[data-key-status]"), api);
  const fieldStep = el => Number(el.closest("[data-project-step]")?.dataset.projectStep || (el.closest("[data-types-section]") ? 3 : 4));
  // The data sources of the organisation that the form names. The hidden field keeps the choice, also in a browser draft.
  const kept = form.elements.data_sources, host = form.querySelector("[data-project-sources]");
  function sources() {
    const organisation = state.organisations.find(({ id }) => id === form.elements.organisation.value), has = ({ id }) => !id.startsWith("ds-") || organisation?.data_sources?.some((one) => one.id === id);
    const chosen = JSON.parse(kept.value || "[]").filter(has);
    kept.value = JSON.stringify(chosen);
    host.innerHTML = projectSourcesHTML(ctx, { organisation, chosen });
  }
  // Before the draft of the form reads its fields.
  form.addEventListener("change", ({ target }) => {
    if (target.matches("[data-source-choice]")) kept.value = JSON.stringify(sourceChoice(form, JSON.parse(kept.value)));
    if (target === form.elements.organisation) sources();
  }, true);
  function show(next, focus = true) {
    step = next;
    visited = Math.max(visited, step);
    form.dataset.step = step;
    for (const panel of form.querySelectorAll("[data-project-step]")) panel.hidden = Number(panel.dataset.projectStep) !== step;
    form.querySelector("[data-project-back]").hidden = step === 1;
    for (const button of form.querySelectorAll("[data-project-goto]")) {
      button.disabled = Number(button.dataset.projectGoto) > visited;
      if (Number(button.dataset.projectGoto) === step) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    submit.innerHTML = `${step === LAST ? "Create project" : "Next"} ${icon("arrow")}`;
    body.scrollTop = 0;
    if (focus) focusOnOpen(form.querySelector(`#project-step-${step}`));
  }
  function fail(at, message, field) {
    show(at);
    error.textContent = message;
    error.classList.remove("hidden");
    for (let parent = field?.parentElement; parent && parent !== form; parent = parent.parentElement)
      if (parent.tagName === "DETAILS") parent.open = true;
    if (field) focusOnOpen(field, form.querySelector(`#project-step-${step}`));
    return false;
  }
  function valid(at) {
    const invalid = [...form.elements].find(el => fieldStep(el) === at && el.willValidate && !el.checkValidity());
    if (invalid) return fail(at, invalid.validationMessage, invalid);
    if (at === 1 && !form.elements.title.value.trim()) return fail(at, "Enter a project name.", form.elements.title);
    if (at === LAST && !JSON.parse(form.elements.workflowSchema.value).done.length)
      return fail(at, "Choose at least one completed status.", form.querySelector("[data-status-completed]"));
    return true;
  }
  form.addEventListener("invalid", event => event.preventDefault(), true);
  form.addEventListener("click", event => {
    const button = event.target.closest("[data-project-back], [data-project-goto]");
    if (!button) return;
    const next = button.hasAttribute("data-project-back") ? step - 1 : Number(button.dataset.projectGoto);
    for (let at = step; at < next; at++) if (!valid(at)) return;
    error.classList.add("hidden");
    show(next);
  });
  form.addEventListener("submit", event => {
    const last = step === LAST;
    error.classList.add("hidden");
    const okay = (last ? [1, 2, 3, 4] : [step]).every(valid);
    if (!last || !okay) {
      event.preventDefault();
      event.stopPropagation();
      if (okay) show(step + 1);
    }
  });
  sources();
  show(1, false);
  return () => { sources(); show(1); };
}
