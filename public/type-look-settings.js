// Each card type's icon and colours, in Settings → Card types (F0.22-67): the icon from the shared
// select menu (each option shows its icon) and the shared colour picker, once for light mode and
// once for dark (F0.22-72). Only choices that differ from the type's own are kept, so the built-in
// colours can change later.
import { TYPE_ICONS, DEFAULT_TYPE_COLORS, typeIcon, typeIconName, typeColors, ownTypeIcon } from "./task-types.js";
import { themeMatch } from "./color-model.js";

// The muted text colour (appearance.css) that types without a colour of their own take, in each mode.
const MUTED = "#626b5e", MUTED_DARK = "#abb9ae";
const ownColors = (type) => (Object.hasOwn(DEFAULT_TYPE_COLORS, type) ? [DEFAULT_TYPE_COLORS[type], DEFAULT_TYPE_COLORS[type]] : [MUTED, MUTED_DARK]);
const shown = (config, type) => (typeColors(config, type).length ? typeColors(config, type) : ownColors(type));
export const typeName = (type) => type.charAt(0).toUpperCase() + type.slice(1).replace(/-/g, " ");

export const typeIconHTML = (config, type, { esc, icon }) =>
  `<span class="symbol-select type-icon-choice"><span data-select-symbol-preview aria-hidden="true">${typeIcon(icon, config, type)}</span>${icon("chevron")}<select data-type-icon="${esc(type)}" aria-label="${esc(typeName(type))} icon" title="Icon">${TYPE_ICONS.map((name) => `<option value="${name}" data-icon="${name}"${name === typeIconName(config, type) ? " selected" : ""}>${typeName(name)}</option>`).join("")}</select></span>`;
export const typeColorHTML = (config, type, dark, { colorPicker }) =>
  colorPicker({ label: `${typeName(type)} colour in ${dark ? "dark" : "light"} mode`, value: shown(config, type)[dark ? 1 : 0], name: `type-${dark ? "dark-" : ""}color-${type}` });

// A map of the schema with the value of a type set or, without a value, taken out.
function keep(config, key, type, value) {
  const { [type]: old, ...rest } = config[key] || {};
  if (value) rest[type] = value;
  if (Object.keys(rest).length) config[key] = rest;
  else delete config[key];
}
export const chooseTypeIcon = (config, type, icon) => keep(config, "type_icons", type, icon !== ownTypeIcon(type) && icon);
// A type's first colour picks the other to match. The two are kept together once either differs from
// the type's own, so neither is derived again.
export function chooseTypeColor(config, type, dark, color) {
  const own = ownColors(type), at = dark ? 1 : 0, colors = [...shown(config, type)];
  if (!typeColors(config, type).length && color !== own[at]) colors[1 - at] = themeMatch(color, !dark);
  colors[at] = color;
  const differs = colors.join() !== own.join();
  keep(config, "type_colors", type, differs && colors[0]);
  keep(config, "type_colors_dark", type, differs && colors[1]);
}
export function forgetTypeLook(config, type) {
  for (const key of ["type_icons", "type_colors", "type_colors_dark"]) keep(config, key, type);
}
