// Settings → Find a setting (F0.24-17). The index is read from the markup that the sections are
// made of, so a new row is found with no list to keep: its name, its help and its choices.

// Words that people use for a section, for the parts of it that are not in its first markup.
export const SECTION_WORDS = {
  personal: "theme look dark light",
  hotkeys: "shortcut key binding",
  account: "sign out log out token shortcut iphone",
  teams: "members assignee team",
  workflow: "workflow column completed default restrict status changes allowed moves",
  hierarchy: "hierarchy parent child icon colour add a type",
  tags: "label colour",
  automation: "rule trigger",
  sources: "obsidian jira excel sharepoint sync calendar link markdown",
  trash: "restore deleted",
  audit: "history changes who",
  advanced: "remove version history",
  "data-sources": "calendar ics ical google outlook jira query token obsidian notes folder tag add delete",
  "project-sources": "calendar jira notes another project show cards",
  organisation: "teams hours capacity short name time off working days",
  backups: "restore recovery users password access",
  diagnostics: "error problem log search index",
};
// What a result can be on the page of its section.
const PLACES = ".setting-row:not([hidden]), .setting-group > h3, fieldset > legend, .setting-table tbody tr";
const nameOf = (el) => (el.querySelector(".setting-name > :first-child, th") || el).textContent.trim();

// [{ section, name, group, text }] for `pages` (settings-sections.js); html(id) is a section's markup.
export function settingEntries(pages, html) {
  const entries = [];
  for (const [section, title, , , description] of pages) {
    entries.push({ section, name: title, group: "", text: `${description} ${SECTION_WORDS[section] || ""}` });
    const template = document.createElement("template");
    template.innerHTML = html(section);
    for (const el of template.content.querySelectorAll(PLACES)) {
      const name = nameOf(el), heading = el.closest(".setting-group")?.querySelector("h3")?.textContent.trim() || "";
      if (name && !entries.some((e) => e.section === section && e.name === name))
        entries.push({ section, name, group: heading === name ? "" : heading, text: [...el.querySelectorAll(".setting-name small, option, .setting-segments label")].map((part) => part.textContent).join(" ") });
    }
  }
  return entries;
}

// The entries that have every word of `query`: those whose name starts with it first, then those
// with it in the name, then those with it in the help or the choices.
export function findSettings(entries, query) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const rank = ({ name, text }) => {
    const title = name.toLowerCase();
    if (words.every((word) => title.includes(word))) return title.startsWith(words[0]) ? 0 : 1;
    return words.every((word) => `${title} ${text.toLowerCase()}`.includes(word)) ? 2 : 3;
  };
  return entries.map((entry) => [rank(entry), entry]).filter(([r]) => r < 3).sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
}

// The name with the words of the query marked.
export function markWords(name, query, esc) {
  const words = query.trim().split(/\s+/).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return words.length ? name.split(new RegExp(`(${words.join("|")})`, "gi")).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join("") : esc(name);
}

// The place of a result in its section, open and on the screen.
export function showSetting(panel, name) {
  const found = [...panel.querySelectorAll(PLACES)].find((el) => nameOf(el) === name);
  if (!found) return null;
  const details = found.closest("details");
  if (details) details.open = true;
  found.setAttribute("data-settings-found-here", "");
  found.scrollIntoView({ block: "center" });
  return found;
}
