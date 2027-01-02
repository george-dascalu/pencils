import { taskHistoryHTML } from "./task-history.js";
import { historyPages } from "./history-pages.js";
import { formatDateTime, formatMonth } from "./format-date.js";
import { hasStatus, nextStatuses } from "./workflow-model.js";
import { positionPopover } from "./popover-position.js";
import { focusOnOpen } from "./open-focus.js";
import { taskColorAttributes, refreshTaskControlColors } from "./task-colors.js";
export function taskPickerHTML(
  { name, title, value, choices, iconOnly },
  { esc, icon, state },
) {
  const chosen = choices.find((c) => c.value === value) || choices[0];
  return `<div class="task-picker ${iconOnly ? "icon-only" : ""}" data-task-picker="${name}" ${taskColorAttributes(state, name, value)}>
    <select name="${name}" aria-label="${title}" hidden>${choices.map((c) => `<option value="${esc(c.value)}" data-icon="${esc(c.icon)}" ${c.value === value ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select>
    <button type="button" class="task-picker-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="${title}: ${esc(chosen.label)}" title="${title}: ${esc(chosen.label)}"><span data-picker-symbol>${icon(chosen.icon)}</span>${iconOnly ? "" : `<span data-picker-label>${esc(chosen.label)}</span>`}${iconOnly ? "" : icon("chevron")}</button>
    <div class="task-picker-popover selection-popover" hidden>${name === "parent" ? '<input type="search" placeholder="Find a parent card…" aria-label="Find a parent card">' : ""}<div role="listbox" aria-label="${title}">${choices.map((c) => `<button type="button" role="option" aria-selected="${c.value === chosen.value}" data-picker-value="${esc(c.value)}" ${taskColorAttributes(state, name, c.value)}>${icon(c.icon)}<span>${esc(c.label)}</span>${icon("check")}</button>`).join("")}</div></div>
  </div>`;
}

export function taskModalControls(ctx, form, restoreVersion) {
  const {
    state,
    esc,
    icon,
    api,
    task,
  } = ctx;
  const dialog = form.closest("dialog");
  let openPicker = null,
    disposed = false;
  const titleOf = (picker) =>
    picker.querySelector("select").getAttribute("aria-label");
  function closePicker(focus = false) {
    if (!openPicker) return;
    const trigger = openPicker.querySelector(".task-picker-trigger");
    openPicker.querySelector(".task-picker-popover").hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    openPicker = null;
    if (focus) trigger.focus();
  }
  function paintPickers() {
    const avatar = form.querySelector('[data-assignee-avatar]');
    if (avatar) avatar.innerHTML = ctx.assigneeHTML({ assignee: form.elements.assignee.value });
    refreshTaskControlColors(form, state);
    for (const picker of form.querySelectorAll("[data-task-picker]")) {
      const select = picker.querySelector("select"),
        option = select.selectedOptions[0];
      if (!option) continue;
      const trigger = picker.querySelector(".task-picker-trigger");
      trigger.setAttribute(
        "aria-label",
        `${titleOf(picker)}: ${option.textContent}`,
      );
      trigger.title = `${titleOf(picker)}: ${option.textContent}`;
      picker.querySelector("[data-picker-symbol]").innerHTML = icon(
        option.dataset.icon,
      );
      const label = picker.querySelector("[data-picker-label]");
      if (label) label.textContent = option.textContent;
      for (const button of picker.querySelectorAll("[data-picker-value]"))
        button.setAttribute(
          "aria-selected",
          String(button.dataset.pickerValue === select.value),
        );
    }
  }
  function positionPicker() {
    if (!openPicker) return;
    const r = openPicker
        .querySelector(".task-picker-trigger")
        .getBoundingClientRect(),
      panel = openPicker.querySelector(".task-picker-popover"),
      bounds = dialog.getBoundingClientRect();
    positionPopover(panel,r,{width:openPicker.dataset.taskPicker === "parent"?360:220,maxHeight:300,bounds});
  }
  function showPicker(picker) {
    if (openPicker === picker) {
      closePicker();
      return;
    }
    closePicker();
    openPicker = picker;
    picker.querySelector(".task-picker-popover").hidden = false;
    picker
      .querySelector(".task-picker-trigger")
      .setAttribute("aria-expanded", "true");
    const search = picker.querySelector("input[type=search]");
    if (search) {
      search.value = "";
      filterParents(search);
    }
    positionPicker();
    focusOnOpen(search || picker.querySelector("[aria-selected=true]"), picker.querySelector("[aria-selected=true], [data-picker-value]"));
  }
  function filterParents(input) {
    const needle = input.value.trim().toLowerCase();
    input
      .closest("[data-task-picker]")
      .querySelectorAll("[data-picker-value]")
      .forEach((button) => {
        button.hidden = !button.textContent.toLowerCase().includes(needle);
      });
  }
  const outside = (event) => {
    if (openPicker && !openPicker.contains(event.target)) closePicker();
  };
  dialog.addEventListener("pointerdown", outside, true);
  form.addEventListener("change", (event) => {
    if (event.target.closest("[data-task-picker]") || event.target.matches("[name=assignee]")) paintPickers();
  });
  form.addEventListener("input", (event) => {
    if (event.target.matches(".task-picker-popover input")) {
      event.stopPropagation();
      filterParents(event.target);
    }
  });
  form.addEventListener("click", async (event) => {
    const picker = event.target.closest("[data-task-picker]");
    if (picker) {
      if (event.target.closest(".task-picker-trigger")) showPicker(picker);
      const choice = event.target.closest("[data-picker-value]");
      if (choice) {
        const select = picker.querySelector("select");
        select.value = choice.dataset.pickerValue;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        closePicker(true);
      }
    }
    const button = event.target.closest("[data-task-modal]");
    if (!button) return;
    const action = button.dataset.taskModal;
    if (action === "history-close") {
      hideHistory();
      return;
    }
    if (action === "history-retry") {
      await history();
      return;
    }
    if (action === "history-restore") {
      button.disabled = true;
      try {
        await restoreVersion(button.dataset.version);
      } catch (error) {
        if (!disposed)
          form.querySelector("[data-history-error]").textContent =
            error.message;
      } finally {
        button.disabled = false;
      }
    }
  });
  let pickerQuery = "", pickerTypedAt = 0;
  form.addEventListener("keydown", (event) => {
    const picker = event.target.closest("[data-task-picker]");
    if (
      event.key === "Escape" &&
      (openPicker || !form.querySelector(".task-history-panel").hidden)
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (openPicker) closePicker(true);
      else hideHistory();
      return;
    }
    if (!picker) return;
    if (event.key === "Tab") {
      closePicker();
      return;
    }
    const typed = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.matches("input");
    if (typed && openPicker) {
      event.preventDefault();
      const now = Date.now();
      pickerQuery = (now - pickerTypedAt > 700 ? "" : pickerQuery) + event.key.toLocaleLowerCase();
      pickerTypedAt = now;
      const choices = [...picker.querySelectorAll("[data-picker-value]")].filter((el) => !el.hidden && !el.disabled);
      const active = choices.indexOf(document.activeElement);
      const ordered = [...choices.slice(active + 1), ...choices.slice(0, active + 1)];
      const needle = [...pickerQuery].every((c) => c === pickerQuery[0]) ? pickerQuery[0] : pickerQuery;
      ordered.find((el) => el.textContent.trim().toLocaleLowerCase().startsWith(needle))?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!openPicker) {
      event.preventDefault();
      showPicker(picker);
      return;
    }
    if (
      event.target.matches("input") &&
      !["ArrowDown", "ArrowUp"].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const choices = [...picker.querySelectorAll("[data-picker-value]")].filter(
      (el) => !el.hidden && !el.disabled,
    );
    if (!choices.length) return;
    const index = choices.indexOf(document.activeElement);
    choices[
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? choices.length - 1
          : (index + (event.key === "ArrowUp" ? -1 : 1) + choices.length) %
            choices.length
    ].focus();
  });
  window.addEventListener("resize", positionPicker);
  dialog.addEventListener("scroll", positionPicker, true);

  function hideHistory() {
    form.querySelector(".task-history-panel").hidden = true;
    dialog.classList.remove("with-task-history");
    const button = form.querySelector("[data-feature=task-history]");
    button?.setAttribute("aria-expanded", "false");
    if (button?.getClientRects().length) button.focus({ preventScroll: true });
  }
  async function history() {
    const target = task(form.dataset.id);
    if (!target) return;
    const panel = form.querySelector(".task-history-panel");
    panel.hidden = false;
    dialog.classList.add("with-task-history");
    form
      .querySelector("[data-feature=task-history]")
      .setAttribute("aria-expanded", "true");
    panel.innerHTML = `<div class="task-history-head"><h3 tabindex="-1">Version history</h3><button type="button" class="icon-button" data-task-modal="history-close" aria-label="Close version history">${icon("close")}</button></div><div data-history-content aria-live="polite">Loading history…</div><p data-history-error class="form-error" role="alert"></p>`;
    panel.querySelector(".task-history-head h3").focus({ preventScroll: true });
    try {
      const pages = historyPages(api, target.file), data = await pages.more();
      if (disposed || !panel.isConnected) return;
      const content = panel.querySelector("[data-history-content]");
      content.innerHTML = "";
      let month;
      const append = rows => {
        for (const row of rows) {
          if (!row.current && row.revision === target.revision) continue;
          const nextMonth = String(row.updated || "").slice(0, 7);
          if (month !== nextMonth) {
            const heading = document.createElement("h4"); heading.className = "task-history-month";
            heading.textContent = formatMonth(row.updated) || "Undated"; content.append(heading); month = nextMonth;
          }
          const details = document.createElement("details");
          details.className = "task-history-version recovery-item";
          details.innerHTML = `<summary><span class="task-history-date">${icon("clock")}<strong>${esc(row.current ? "Current version" : formatDateTime(row.updated))}</strong></span></summary><div role="status">Loading version…</div>${row.current ? "" : `<button type="button" class="button small" data-task-modal="history-restore" data-version="${esc(row.revision)}">Restore this version</button>`}`;
          let loaded = false;
          details.addEventListener("toggle", async () => {
            if (!details.open || loaded) return;
            loaded = true;
            try {
              const [version, previous] = await Promise.all([row.current ? target : pages.version(row.revision), row.previous ? pages.version(row.previous) : null]);
              const rendered = document.createElement("div");
              rendered.innerHTML = taskHistoryHTML(previous ? [previous] : [], { ...version, current: !!row.current }, ctx, true);
              details.innerHTML = rendered.querySelector("details").innerHTML;
            } catch (error) { loaded = false; details.querySelector('[role="status"]').textContent = error.message + " Close it and open it again to retry."; }
          });
          content.append(details);
          if (row.current) details.open = true;
        }
      };
      append([{ ...target, current: true, previous: data.versions.find(row => row.revision !== target.revision)?.revision }, ...data.versions]);
      const more = document.createElement("button"); more.type = "button"; more.className = "button small"; more.textContent = "Load older versions";
      panel.querySelector("[data-history-content]").after(more); more.hidden = !data.next;
      more.onclick = async () => { more.disabled = true; try { const next = await pages.more(); append(next.versions); more.hidden = !next.next; } catch (error) { panel.querySelector("[data-history-error]").textContent = error.message; } finally { more.disabled = false; } };
    } catch (error) {
      if (!disposed)
        panel.querySelector("[data-history-content]").innerHTML =
          `<p>${esc(error.message)}</p><button type="button" class="button small" data-task-modal="history-retry">Retry</button>`;
    }
  }
  paintPickers();
  // A type without a status takes the field out of the form, and the card keeps its status for a next type.
  // A card from a source has a hidden copy beside its locked type, so the name alone finds two fields.
  const status = form.querySelector('select[name="status"]'), kind = form.querySelector('select[name="type"]');
  function followType() {
    const off = !hasStatus(state.config, kind.value);
    if (off === form.hasAttribute("data-no-status")) return;
    form.toggleAttribute("data-no-status", off);
    status.disabled = off;
  }
  kind.addEventListener("change", followType);
  followType();
  return {
    history,
    hideHistory,
    refreshStatuses() {
      const saved = task(form.dataset.id),
        select = form.elements.status;
      if (!saved || (select.value && select.value !== saved.status)) return;
      select.innerHTML = nextStatuses(state.config, saved.status)
        .map(
          (s) =>
            `<option value="${esc(s)}" ${s === saved.status ? "selected" : ""}>${esc(ctx.statusNames[s] || ctx.label(s))}</option>`,
        )
        .join("");
    },
    reload() {
      paintPickers();
    },
    destroy() {
      disposed = true;
      closePicker();
      window.removeEventListener("resize", positionPicker);
      dialog.removeEventListener("scroll", positionPicker, true);
      dialog.removeEventListener("pointerdown", outside, true);
    },
  };
}
