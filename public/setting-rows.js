// The parts every Settings section is made of (F0.24-14): a group under a heading with a line, and
// a row with its name, a help text below the name and its control. All controls start on one line
// (project-settings.css). A name is unique in its section, so it also names the row's control. A
// part that a dialog over Settings can show too gives its own `id`.
const key = (name) => `setting-${name.toLowerCase().replace(/<[^>]*>|&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

export const settingGroup = (title, body, { note = "", className = "", attributes = "", id = key(title) } = {}) =>
  `<section class="setting-group${className ? ` ${className}` : ""}" ${title ? `role="group" aria-labelledby="${id}-group"` : ""} ${attributes}>${title ? `<h3 id="${id}-group">${title}</h3>` : ""}${note ? `<p class="setting-note">${note}</p>` : ""}${body}</section>`;

// `control` is markup, or a function that puts the attributes it gets (the id its name points to)
// on the one field of the row. `wide` puts the control below the name on a phone.
// `id` replaces the one made from the name where names can repeat.
export function settingRow(name, control, { hint = "", wide = false, className = "", attributes = "", id = key(name) } = {}) {
  const field = typeof control === "function";
  return `<div class="setting-row${wide ? " wide" : ""}${className ? ` ${className}` : ""}" ${attributes}><div class="setting-name">${field ? `<label for="${id}">${name}</label>` : `<span>${name}</span>`}${hint ? `<small id="${id}-hint">${hint}</small>` : ""}</div><div class="setting-control">${field ? control(`id="${id}"${hint ? ` aria-describedby="${id}-hint"` : ""}`) : control}</div></div>`;
}

// On or off.
export const settingSwitch = (attributes) => `<input type="checkbox" role="switch" class="setting-switch" ${attributes}>`;

// The other actions of a row, behind its ⋯. An item is [attributes, icon, name, disabled].
export const settingMenu = (id, name, icon, items) =>
  `<details class="board-menu" data-board-menu="${id}"><summary class="icon-button" aria-label="More for ${name}" title="More">${icon("more")}</summary><div class="board-menu-panel">${items.map(([attributes, glyph, text, off]) => `<button type="button" ${attributes} ${off ? "disabled" : ""}>${icon(glyph)}${text}</button>`).join("")}</div></details>`;
