// @ts-check
/** @typedef {import("./model-types.js").ProjectConfig} ProjectConfig */
/** @param {ProjectConfig} config */
export function initialStatus(config) {
  return (
    config.initial_status ||
    (config.statuses.includes("todo") ? "todo" : config.statuses[0])
  );
}
// A card type can have no status (Settings → Card types). Its cards have "" here, and they are never open and never done.
/** @param {Partial<ProjectConfig> | null | undefined} config @param {string} type */
export const hasStatus = (config, type) => !config?.types_no_status?.includes(type);
/** @param {Partial<ProjectConfig>} config @param {{ status?: string } | null | undefined} card */
export const isDone = (config, card) => Boolean(card?.status && config.done?.includes(card.status));
/** @param {Partial<ProjectConfig>} config @param {{ status?: string } | null | undefined} card */
export const isOpen = (config, card) => Boolean(card?.status && !config.done?.includes(card.status));
/** @param {ProjectConfig} config @param {string} from @param {string} to */
export function canTransition(config, from, to) {
  return (
    Boolean(from) &&
    config.statuses.includes(to) &&
    (from === to ||
      !config.transitions ||
      (config.transitions[from] || []).includes(to))
  );
}
/** @param {ProjectConfig} config @param {string} current */
export function nextStatuses(config, current) {
  return config.statuses.filter((to) => canTransition(config, current, to));
}
/** @param {ProjectConfig} config @param {string} status */
export function statusLabel(config, status) {
  if (!status) return "No status";
  return (
    config.status_labels?.[status] ||
    /** @type {Record<string, string>} */ ({ todo: "To do", "in-progress": "In progress", review: "In review" })[
      status
    ] ||
    String(status)
      .replaceAll("-", " ")
      .replace(/^./, (c) => c.toUpperCase())
  );
}
/** @param {ProjectConfig} config @param {string} from @param {string} to */
export function transitionError(config, from, to) {
  if (!from || !to) return "The card type says if a card has a status. Change the type of the card.";
  return `The workflow has no move ${statusLabel(config, from)} → ${statusLabel(config, to)}. Possible next statuses: ${
    nextStatuses(config, from)
      .filter((s) => s !== from)
      .map((s) => statusLabel(config, s))
      .join(", ") || "none"
  }.`;
}

// Consistent hues for built-in statuses and a stable palette for custom workflows.
/** @param {ProjectConfig} config @param {string} status */
export function statusColor(config, status) {
  if (config.done.includes(status)) return "#648b50";
  /** @type {Record<string, string>} */
  const known = {
    backlog: "#89928b",
    todo: "#508fb6",
    "in-progress": "#bc9235",
    review: "#9a79b7",
  };
  if (known[status]) return known[status];
  const colors = ["#488caa", "#ac799d", "#b28a4e", "#6983af", "#629a92"];
  let hash = 0;
  for (const character of status)
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}
