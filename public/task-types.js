// @ts-check
// Shared by new-project defaults, task editors and the Markdown schema.
import { fieldOn } from "./card-fields.js";
import { themeMatch, validColor } from "./color-model.js";
import { esc } from "./escape.js";
import { configOf } from "./source-join.js";
export const DEFAULT_TASK_TYPES = Object.freeze([
  "epic", "milestone", "story", "task", "activity", "bug",
]);

// The icons a card type can take (F0.22-67), by name in the app's icon set: the built-in types' own
// first.
export const TYPE_ICONS = Object.freeze([
  "task", "story", "epic", "milestone", "bug", "activity", "check", "checklist", "flag", "star", "idea", "leaf",
  "meal", "exercise", "home", "person", "people", "calendar", "clock", "sun", "tag", "file", "link", "comment", "cost", "folder", "repeat", "archive",
]);
// The built-in types' colours (styles.css); other types take the text's muted colour.
export const DEFAULT_TYPE_COLORS = Object.freeze({ epic: "#958258", bug: "#b87969", milestone: "#8780ad", story: "#789180" });
// A project's choice for a type, its own key only: a type may be named like an object's built-in one.
/** @param {any} map @param {string | undefined} type */
const chosen = (map, type) => (map && type && Object.hasOwn(map, type) ? map[type] : undefined);
// A type's own icon: its name, where the app offers that icon, as Settings shows it.
/** @param {string | undefined} type */
export const ownTypeIcon = (type) => (type && TYPE_ICONS.includes(type) ? type : "task");
/** @param {any} config @param {string | undefined} type */
export const typeIconName = (config, type) => chosen(config?.type_icons, type) || ownTypeIcon(type);
/**
 * A card type's icon, the one its project chose or its own, in the project's colour for it. It stays
 * the plain `.icon` svg, so the rules that hide or size it still apply.
 * @param {(name: string) => string} icon @param {any} config @param {string | undefined} type
 */
export function typeIcon(icon, config, type) {
  const svg = icon(typeIconName(config, type)), [light, dark] = typeColors(config, type);
  // light-dark() follows the theme's color-scheme (appearance.js); the plain colour serves engines without it.
  return light ? svg.replace("<svg ", `<svg style="color:${light};color:light-dark(${light}, ${dark})" `) : svg;
}
/** The open project or the project of the card can have the field Type off. @param {any} config @param {any} card */
export const typeShown = (config, card) => [config, configOf(config, card)].every((one) => fieldOn(one, "type"));
// The name of a type where the Calendar and the Timeline say what a card is (F0.25-30). The plain type says nothing, as in List on
// a phone, so the other types are easy to find.
/** @param {any} config @param {any} card */
export const typeWord = (config, card) => (!card.type || card.type === "task" || !typeShown(config, card) ? "" : card.type.replace(/^./, (/** @type {string} */ c) => c.toUpperCase()));
/** That word as an icon before the name of the card. @param {(name: string) => string} icon @param {any} config @param {any} card */
export function typeMark(icon, config, card) {
  const { type } = card, word = esc(typeWord(config, card)), own = type && Object.hasOwn(DEFAULT_TYPE_COLORS, type) ? /** @type {Record<string, string>} */ (DEFAULT_TYPE_COLORS)[type] : "";
  return word && `<span class="type-mark" role="img" aria-label="${word}" title="${word}"${own ? ` style="color:${own}"` : ""}>${typeIcon(icon, configOf(config, card), type)}</span>`;
}
/**
 * A type's light- and dark-mode colours (F0.22-72), only valid #rrggbb ones; one chosen for one mode
 * alone gets its match in the other. Empty when the project chose none.
 * @param {any} config @param {string | undefined} type @returns {string[]}
 */
export function typeColors(config, type) {
  /** @param {any} map */
  const own = (map) => { const color = chosen(map, type); return validColor(color) ? color : undefined; };
  const light = own(config?.type_colors), dark = own(config?.type_colors_dark);
  return light ? [light, dark || themeMatch(light, true)] : dark ? [themeMatch(dark, false), dark] : [];
}
