// On a phone the search and the filters of a view with a period row wait behind this button, so the view has one bar
// (F0.24-85). On a phone in Obsidian, the header has the button. Both set data-tools; the styles are in calendar.css.
const shown = () => document.documentElement.hasAttribute("data-tools");
const button = () => document.querySelector("[data-view-tools]");
export const viewToolsButton = (icon) => `<button type="button" class="icon-button" data-view-tools aria-label="Search and filter" title="Search and filter" aria-expanded="${shown()}">${icon("search")}</button>`;
export function showViewTools(on = true) {
  if (!button()) return;
  document.documentElement.toggleAttribute("data-tools", on);
  button().setAttribute("aria-expanded", String(on));
}
export function installViewTools() {
  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-view-tools]")) return;
    showViewTools(!shown());
    if (shown() && matchMedia("(pointer: fine)").matches) document.querySelector("#search")?.focus(); // on touch this opens the keyboard
  });
  // Work in the row keeps it open. Without this, a row that is there for a search goes with its last letter.
  for (const type of ["focusin", "pointerdown"]) document.addEventListener(type, (event) => {
    if (!shown() && event.target.closest?.("#view-toolbar .toolbar-left")) showViewTools();
  }, true);
}
