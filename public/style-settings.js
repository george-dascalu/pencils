import { listCallouts } from "./document-list-callouts.js";
import { settingRow } from "./setting-rows.js";
import { settingsSaveState } from "./project-settings.js";

// Settings → You → Appearance (owner request, 29 Oct 2026, like Obsidian's Style Settings): fixed
// options that set CSS tokens through public/appearance.js and stay in this browser with the other
// appearance choices. Each shows its default and, once changed, resets on its own; Reset all restores
// them all.
// [option, label, the token it replaces, its default in words]. An unset colour's picker starts
// from what the token shows in the current theme.
const colours = [
  ["accent", "Accent colour", "--green", "the theme's colour"],
  ["headingColor", "Heading colour", "--ink", "text colour"],
  ["calloutColor", "Callout colour", "--line", "border grey"],
];
const listTints = { important: "red", question: "orange", bookmark: "gold", idea: "violet", person: "teal", cost: "the theme's colour", aside: "grey" };
const rendered = (token, attributes = {}) => {
  const probe = Object.assign(document.createElement("span"), { hidden: true });
  for (const [name, value] of Object.entries(attributes)) probe.setAttribute(name, value);
  document.body.append(probe);
  const value = getComputedStyle(probe).getPropertyValue(token).trim();
  probe.remove();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#808080";
};
const ranges = [["textSize", "Document text size"], ["lineWidth", "Readable line width"], ["lineHeight", "Line height"], ["roundness", "Corner roundness"]];
const codeFonts = [["", "Default"], ["system", "System monospace"], ["modern", "Modern monospace"], ["courier", "Courier"]];

const fontChoices = (prefs) => [["", "Default"], ["workspace", "Workspace font"], ...prefs.fonts.map(([id, name]) => [id, name])];

export function styleSettings({ esc, icon, colorPicker, toast, state }) {
  const prefs = window.PencilsAppearance;
  const shown = (name, value) => `${value}${prefs.styles[name].unit || (name === "roundness" ? "×" : "")}`;
  // The Reset button keeps its place while the option has its default, so nothing moves on a change.
  const row = (name, label, control, initial, { wide = false } = {}) =>
    settingRow(label, `${control}<button type="button" class="button small quiet" data-style-reset="${name}" aria-label="Reset ${label.toLowerCase()}">Reset</button>`, { wide, hint: `Default: ${esc(initial)}`, attributes: `data-style-row="${name}"${prefs.read().style[name] === undefined ? " data-default" : ""}` });
  const colour = (name, label, initial, described) => row(name, label, colorPicker({ value: prefs.read().style[name] || initial, name: `style-${name}`, label }), described);
  const select = (name, label, choices, described) => row(name, label, `<select aria-label="${label}" data-style-option="${name}">${choices.map(([value, text]) => `<option value="${esc(value)}" ${(prefs.read().style[name] || "") === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`, described);
  const range = (name, label) => {
    const r = prefs.styles[name], value = prefs.read().style[name] ?? r.initial;
    // Touch screens keep text you edit at 16px or more, so iOS doesn't zoom into it.
    return row(name, label, `<label class="style-range"><output>${shown(name, value)}</output><input type="range" data-style-option="${name}" aria-label="${label}" min="${r.min}" max="${r.max}" step="${r.step}" value="${value}"></label>`, shown(name, r.initial) + (name === "textSize" && matchMedia("(pointer: coarse)").matches ? ", never below 16px on this screen" : ""), { wide: true });
  };
  function option(name) {
    const color = colours.find(([id]) => id === name), slider = ranges.find(([id]) => id === name), callout = listCallouts.find((c) => `list-${c.name}` === name);
    if (color) return colour(name, color[1], rendered(color[2]), color[3]);
    if (slider) return range(...slider);
    if (callout) return colour(name, callout.label, rendered("--list-callout-color", { "data-list-callout": callout.name }), listTints[callout.name]);
    return name === "documentFont" ? select(name, "Document font", fontChoices(prefs), "the theme's font, or the workspace font") : select(name, "Code font", codeFonts, "the theme's font, or system monospace");
  }
  const rows = (...names) => names.map(option).join("");
  const callouts = () => `<details class="style-list-callouts"><summary>List callout colours${icon("chevron")}</summary>${rows(...listCallouts.map((c) => `list-${c.name}`))}</details>`;
  const save = (style) => {
    try {
      prefs.write({ style });
      settingsSaveState(state, "Saved in this browser");
    } catch {
      toast("Browser storage is unavailable. Your preference could not be saved.", true);
    }
  };
  const change = (target, name, value) => {
    const style = { ...prefs.read().style };
    if (value === "" || value === null) delete style[name];
    else style[name] = value;
    save(style);
    target.closest("[data-style-row]").toggleAttribute("data-default", prefs.read().style[name] === undefined);
  };
  const redraw = (el) => { el.outerHTML = option(el.dataset.styleRow); };
  document.addEventListener("input", (event) => {
    if (!event.target.matches('[data-style-row] input[type="range"]')) return;
    const { styleOption: name } = event.target.dataset;
    event.target.previousElementSibling.textContent = shown(name, event.target.value);
    change(event.target, name, Number(event.target.value));
  });
  document.addEventListener("change", (event) => {
    if (event.target.matches("[data-style-row] select")) change(event.target, event.target.dataset.styleOption, event.target.value);
    else if (event.target.name?.startsWith("style-") && event.target.closest("[data-style-row]")) change(event.target, event.target.name.slice(6), event.target.value);
  });
  document.addEventListener("click", (event) => {
    const one = event.target.closest("[data-style-reset]"), all = event.target.closest("[data-style-reset-all]");
    if (one) {
      const name = one.dataset.styleReset, focused = one === document.activeElement;
      change(one, name, null);
      redraw(one.closest("[data-style-row]"));
      if (focused) document.querySelector(`[data-style-row="${CSS.escape(name)}"] :is(summary, select, input)`)?.focus();
    } else if (all) {
      save({});
      document.querySelectorAll("[data-style-row]").forEach(redraw);
    }
  });
  return { rows, listCallouts: callouts };
}
