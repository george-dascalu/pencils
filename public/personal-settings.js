import { gestureSettingsHTML, installGestureSettings } from "./drawing-gestures.js";
import { captureSettings } from "./capture-settings.js";
import { styleSettings } from "./style-settings.js";
import { settingGroup, settingRow, settingSwitch } from "./setting-rows.js";
import { settingsSaveState } from "./project-settings.js";

// Settings → You: what a person chose, most of it in this browser (public/appearance.js), and
// Settings → Workspace → Backups & accounts.
export function personalSettings(ctx) {
  const { state, $, esc, toast } = ctx;
  installGestureSettings((text) => settingsSaveState(state, text));
  const prefs = window.PencilsAppearance;
  const capture = captureSettings(ctx);
  const style = styleSettings(ctx);
  function render() {
    const sidebar = $(".sidebar");
    if (sidebar) sidebar.inert = !state.menu;
    const main = $(".main");
    if (main) main.inert = !!state.menu;
  }
  const choose = (name, choices, value) => (at) => `<select ${at} name="personal-${name}">${choices.map(([id, text]) => `<option value="${id}" ${value === id ? "selected" : ""}>${text}</option>`).join("")}</select>`;
  function appearance() {
    const value = prefs.read();
    return settingGroup("", settingRow("Colour mode", `<div class="setting-segments" role="radiogroup" aria-label="Colour mode">${["light", "dark", "system"].map((theme) => `<label><input type="radio" name="personal-theme" value="${theme}" ${value.theme === theme ? "checked" : ""}><span>${theme[0].toUpperCase() + theme.slice(1)}</span></label>`).join("")}</div>`, { wide: true })
      + settingRow("Theme", choose("look", prefs.looks, value.look))
      + style.rows("accent")
      + settingRow("Spacing", choose("density", [["comfortable", "Comfortable"], ["compact", "Compact"]], value.density), { hint: "Compact puts more rows on the screen." })
      + settingRow("Workspace font", (at) => `<select ${at} name="personal-font">${prefs.fonts.map(([id, name, look]) => `<option value="${id}" data-select-font="${name}" data-select-description="${look}" ${value.font === id ? "selected" : ""}>${name}</option>`).join("")}</select>`, { hint: "All eight fonts work without the internet." }))
      + settingGroup("Documents", style.rows("textSize", "lineWidth", "lineHeight", "documentFont", "codeFont", "headingColor", "calloutColor") + style.listCallouts())
      + settingGroup("Corners and headings", style.rows("roundness")
        + settingRow("Rainbow headings", (at) => settingSwitch(`${at} name="personal-rainbow" ${value.rainbow ? "checked" : ""}`), { hint: "For the Catppuccin theme." })
        + settingRow("All style options", '<button type="button" class="button" data-style-reset-all aria-label="Reset all style options">Reset all</button>', { hint: "Sets the accent, the documents and the corners back to their defaults." }));
  }
  function boards() {
    const value = prefs.read();
    return settingGroup("Move and zoom", settingRow("Navigation", choose("navigation", [["mouse", "Mouse: wheel to zoom"], ["trackpad", "Trackpad: scroll to pan, pinch to zoom"]], value.navigation), { hint: "What the wheel or the trackpad does on a board." })
      + settingRow("Single-letter shortcuts", (at) => settingSwitch(`${at} name="personal-singleKeys" ${value.singleKeys ? "checked" : ""}`), { hint: "For example, V selects and P draws." }), { note: "Tab moves between objects. After the last object, Tab leaves the board. Alt + Up/Down moves to a parent or a child. Alt + Shift + arrows changes the size by 10 pixels." })
      + gestureSettingsHTML();
  }
  const bars = () => settingGroup("Bottom bar", ctx.bottomBar.editorHTML(), { note: "Your own buttons between the views and Search on phones and iPad. They are the same on each device. A long press on the bar changes them too." })
    + ctx.searchItems.settingsHTML()
    + settingGroup("Projects list", settingRow("Archived projects", (at) => settingSwitch(`${at} id="show-archived-projects" ${state.showArchived ? "checked" : ""}`), { hint: "Shows them in the Projects list." }));
  function account() {
    const { required, user, automatic } = state.session || {};
    return (required && user ? settingGroup("Account", `<div data-current-user>${settingRow(esc(user.username), automatic ? "" : '<button type="button" class="button" data-feature="logout">Sign out</button>', { hint: `${user.admin ? "Administrator" : "Member"}${automatic ? " · Automatic sign-in" : ""}` })}</div>`) : "")
      + capture.html();
  }
  const workspace = () => settingGroup("", settingRow("Recovery and backups", '<button type="button" class="button" data-feature="recovery">Recovery &amp; backups</button>', { hint: "Unsaved edits, saved versions of the whole workspace and deleted projects." })
    + (state.session?.required && !state.session.automatic && state.session.user?.admin ? settingRow("Accounts and access", '<button type="button" class="button" data-feature="accounts">Accounts &amp; access</button>', { hint: "Who can sign in. For administrators." }) : ""));
  // The sections of the group You, by their ID (settings-sections.js), and Backups & accounts.
  const sections = { personal: appearance, boards, bars, account, backups: workspace };
  document.addEventListener("change", (event) => {
    const name = event.target.name;
    if (
      ![
        "personal-theme",
        "personal-density",
        "personal-font",
        "personal-navigation",
        "personal-singleKeys",
        "personal-look",
        "personal-rainbow",
      ].includes(name)
    )
      return;
    try {
      prefs.write({
        [name.slice(9)]:
          event.target.type === "checkbox"
            ? event.target.checked
            : event.target.value,
      });
      settingsSaveState(state, "Saved in this browser");
    } catch {
      toast(
        "Browser storage is not available. Pencils did not save your preference.",
        true,
      );
    }
    state.dirty = false;
  });
  window.addEventListener("pencils-appearance", render);
  // Called once a section is on the page, for the parts loaded from the server.
  const mounted = (host, section) => {
    if (section === "account") capture.load(host);
    if (section !== "bars") return;
    ctx.bottomBar.mountEditor();
    ctx.searchItems.mountSettings();
  };
  return { render, sections, mounted };
}
