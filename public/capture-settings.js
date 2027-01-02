// Settings → Account & phone → "Capture from your phone" (server/capture.js): make, copy and revoke the tokens
// an iPhone Shortcut uses to send text to a project as a card tagged "inbox". A new token is shown
// once, in this page only.
import { settingGroup, settingRow } from "./setting-rows.js";

// Tokens a person may hold at once (server/capture.js).
const LIMIT = 10;

export function captureSettings({ state, api, esc, toast }) {
  const projects = () => (state.projects || []).filter((p) => !p.personal && !p.archived);
  const projectTitle = (id) => projects().find((p) => p.id === id)?.title || "A project you cannot open";
  function html() {
    const choices = projects();
    return settingGroup("Capture from your phone", `${choices.length
      ? settingRow("Project", (at) => `<select ${at} data-capture-project>${choices.map((p) => `<option value="${esc(p.id)}" ${p.id === state.project?.id ? "selected" : ""}>${esc(p.title)}</option>`).join("")}</select>`, { hint: "The project that gets the cards." })
        + settingRow("Capture tokens", '<button type="button" class="button" data-capture-action="create">Make a capture token</button>', { hint: "The Shortcut uses a token to sign in." })
      : '<p class="setting-note">Make a team project first.</p>'}<div class="capture-token" hidden>${settingRow("New token, shown once", (at) => `<input ${at} readonly data-capture-token spellcheck="false" autocomplete="off"><button type="button" class="button" data-capture-action="copy">Copy</button>`, { wide: true })}</div><ul class="capture-tokens" data-capture-tokens aria-label="Capture tokens"><li class="field-hint">Loading…</li></ul><details class="capture-steps"><summary>Set up the Shortcut</summary><ol><li>In Shortcuts, make a shortcut that starts with <strong>Ask for Input</strong>, or turn on <strong>Show in Share Sheet</strong>.</li><li>Add <strong>Get Contents of URL</strong> with <code>${esc(location.origin)}/api/capture</code>, and method <strong>POST</strong>. Set the header <code>Authorization</code> to <code>Bearer</code>, a space and the token. Add a JSON body with a text field <code>text</code> set to the input. For the correct time of an entry, add a text field <code>at</code> set to the Current Date in the format ISO 8601, with its time.</li><li>Run it, or share text to it. The card appears in the project, tagged inbox.</li></ol></details>`,
      { note: "An iPhone Shortcut sends text to a project and makes a card. The first line is the title, the rest is the description, and #words are the tags, with “inbox”. The first line can have a type, a date and a time too: “Bug: Fix the gate tomorrow 14:00”. A line such as “Weight: 71.4 kg” goes into the tracker with that name.", className: "capture-settings", attributes: "data-capture-settings" });
  }
  async function load(host) {
    const list = host.querySelector("[data-capture-tokens]");
    if (!list) return;
    try {
      const { tokens } = await api("/capture-tokens");
      const box = list.closest("[data-capture-settings]");
      box.dataset.captureFull = String(tokens.length >= LIMIT);
      const create = box.querySelector('[data-capture-action="create"]');
      if (create) create.disabled = tokens.length >= LIMIT;
      if (list.isConnected)
        list.innerHTML = tokens.map((t) => `<li><span>${esc(projectTitle(t.project))}<span class="field-hint"> · made ${esc(new Date(t.created).toLocaleDateString())}</span></span><button type="button" class="button small" data-capture-action="revoke" data-capture-id="${esc(t.id)}" aria-label="Revoke the token for ${esc(projectTitle(t.project))}">Revoke</button></li>`).join("") || '<li class="field-hint">No capture tokens yet.</li>';
    } catch (error) {
      list.innerHTML = `<li class="field-hint">${esc(error.message)}</li>`;
    }
  }
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-capture-action]");
    if (!button) return;
    const box = button.closest("[data-capture-settings]"), field = box.querySelector("[data-capture-token]");
    try {
      button.disabled = true;
      if (button.dataset.captureAction === "create") {
        field.value = (await api("/capture-tokens", { method: "POST", body: { project: box.querySelector("[data-capture-project]").value } })).token;
        field.closest(".capture-token").hidden = false;
        box.querySelector('[data-capture-action="copy"]').focus();
        await load(box);
      } else if (button.dataset.captureAction === "copy") {
        try {
          await navigator.clipboard.writeText(field.value);
          toast("Token copied.");
        } catch {
          field.select();
          toast("Copy the selected token.");
        }
      } else if (button.dataset.captureAction === "revoke") {
        await api(`/capture-tokens/${encodeURIComponent(button.dataset.captureId)}`, { method: "DELETE", body: {} });
        await load(box);
        toast("Token revoked.");
      }
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = button.dataset.captureAction === "create" && box.dataset.captureFull === "true";
    }
  });
  return { html, load };
}
