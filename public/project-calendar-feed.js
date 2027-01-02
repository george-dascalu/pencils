import { confirmAction } from "./confirm-popover.js";
import { settingGroup, settingRow } from "./setting-rows.js";

// Settings → Connections → Calendar feed (server/calendar-feed.js): makes, copies and cancels the
// project's calendar link. The server keeps only its hash, so a link shows until the page reloads.
export function projectCalendarFeed({ state, api, esc, toast }) {
  const made = new Map();
  const button = (action, name) => `<button type="button" class="button" data-calendar-feed-action="${action}">${name}</button>`;
  const html = () => settingGroup("Calendar feed", settingRow("Link for your calendar app", '<div class="settings-buttons" data-calendar-feed>Loading…</div>', { wide: true, hint: "Anyone with this link can read this project's card titles, dates and times." })
    + settingRow("New link, shown once", (at) => `<input ${at} readonly data-settings-readonly data-calendar-feed-link spellcheck="false" autocomplete="off">`, { wide: true, attributes: "hidden" }));
  async function mount(host) {
    const box = host.querySelector("[data-calendar-feed]"), field = host.querySelector("[data-calendar-feed-link]");
    const project = state.project.id, url = `/projects/${project}/calendar-feed`;
    const draw = (created) => {
      const link = made.get(project)?.created === created ? made.get(project)?.link : "";
      field.value = link || "";
      field.closest(".setting-row").hidden = !link;
      box.innerHTML = created ? `${link ? button("copy", "Copy link") : ""}${button("create", "New link")}${button("cancel", "Cancel link")}` : button("create", "Create link");
    };
    box.addEventListener("click", async (event) => {
      const target = event.target.closest("[data-calendar-feed-action]");
      if (!target) return;
      const action = target.dataset.calendarFeedAction;
      if (action === "copy") {
        try {
          await navigator.clipboard.writeText(field.value);
          toast("Link copied.");
        } catch {
          field.select();
          toast("Copy the selected link.");
        }
        return;
      }
      const replaces = action === "create" && !!box.querySelector('[data-calendar-feed-action="cancel"]');
      if ((replaces || action === "cancel") && !(await confirmAction({ anchor: target, title: replaces ? "Make a new link?" : "Cancel the calendar link?", message: "Calendar apps that use the current link no longer get this project's cards.", confirmLabel: replaces ? "Make a new link" : "Cancel the link", cancelLabel: "Keep it", danger: true }))) return;
      target.disabled = true;
      try {
        if (action === "create") {
          const { link, created } = await api(url, { method: "POST", body: {} });
          made.set(project, { link: new URL(link, location.origin).href, created });
          draw(created);
        } else {
          await api(url, { method: "DELETE", body: {} });
          draw(null);
          toast("Calendar link cancelled.");
        }
        box.querySelector("button").focus();
      } catch (error) {
        target.disabled = false;
        toast(error.message, true);
      }
    });
    try {
      draw((await api(url)).created);
    } catch (error) {
      box.innerHTML = `<span class="field-hint">${esc(error.message)}</span>`;
    }
  }
  return { html, mount };
}
