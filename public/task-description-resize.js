// A grip between the text and the sections of the card editor: drag it (mouse, pen, touch) or press
// Arrow Up/Down. The sections take the height that it leaves them, in each card of this browser, and the
// text takes the rest (F0.21-99, F0.24-74). Until a person moves it, the sections have room for three files.
const KEY = "card-sections-height", MIN_TEXT = 180, MIN_SECTIONS = 72, STEP = 24;
// A size that this device keeps, also the width of the card (board-task-editor.js). In Obsidian the end of the name
// sends it to the other open tabs (plugin/src/tab.js).
export const readSize = (key) => { try { return Number(localStorage.getItem(`pencils:${key}`)) || 0; } catch { return 0; } };
export const writeSize = (key, value) => { try { localStorage.setItem(`pencils:${key}`, String(value)); } catch { /* kept for this card only */ } };

export function installDescriptionResize(section) {
  if (!section) return;
  const body = section.parentElement, grip = document.createElement("div");
  grip.className = "description-resize";
  grip.tabIndex = 0;
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-orientation", "horizontal");
  grip.setAttribute("aria-label", "Resize description");
  grip.innerHTML = "<span></span>";
  section.append(grip);
  const height = (el) => Math.round(el?.getBoundingClientRect().height || 0);
  const sections = () => body.querySelector(":scope > .task-sections");
  const apply = (value) => { body.style.setProperty("--sections-height", `${value}px`); body.toggleAttribute("data-sections-sized", true); };
  // Its value is the height of the text.
  const sync = () => {
    grip.setAttribute("aria-valuemin", MIN_TEXT);
    grip.setAttribute("aria-valuemax", Math.max(MIN_TEXT, height(section) + height(sections()) - MIN_SECTIONS));
    grip.setAttribute("aria-valuenow", height(section));
  };
  const set = (value) => {
    const room = height(section) + height(sections()) - MIN_TEXT, size = Math.round(Math.max(MIN_SECTIONS, Math.min(room, value)));
    apply(size);
    sync();
    return size;
  };
  const saved = readSize(KEY);
  if (saved) apply(saved);
  requestAnimationFrame(sync); // the sections are there then
  grip.addEventListener("focus", sync);
  let drag = null;
  grip.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    drag = { y: event.clientY, from: height(sections()) };
    grip.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  grip.addEventListener("pointermove", (event) => { if (drag) drag.size = set(drag.from + drag.y - event.clientY); });
  const end = () => { if (drag?.size) writeSize(KEY, drag.size); drag = null; };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
  grip.addEventListener("keydown", (event) => {
    const dir = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!dir) return;
    event.preventDefault();
    event.stopPropagation();
    writeSize(KEY, set(height(sections()) + dir * STEP * (event.shiftKey ? 4 : 1)));
  });
}
