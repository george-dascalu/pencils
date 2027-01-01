import { canvasRichText, richToolbar } from "./canvas-rich-text.js";
import { installDescriptionResize } from "./task-description-resize.js";
import { taskAttachmentContent, retainTaskAttachments } from "./task-attachment-model.js";

export function taskDescriptionHTML(body, { esc, icon }) {
  return `<section class="task-description" aria-label="Description"><div class="inline-rich canvas-markdown" role="textbox" aria-label="Card description" aria-multiline="true" contenteditable="true" data-placeholder="Add a description…" spellcheck="true"></div><textarea class="markdown-source hidden" name="body" aria-label="Card description in Markdown">${esc(body)}</textarea><div class="inline-preview canvas-markdown hidden"></div><div class="task-rich-tools" role="toolbar" aria-label="Format description">${richToolbar(icon, { alignment: null, preview: false })}<button type="button" class="icon-button" data-description-expand aria-pressed="false" aria-label="Expand description" title="Expand description">${icon("fullscreen")}</button></div></section>`;
}
export function taskDescription(form, markdown, icon, project) {
  const controls = form.querySelector(".task-rich-tools");
  const editor = canvasRichText(form, markdown, {
    controls,
    sourceName: "body",
    readSource: value => taskAttachmentContent(value, project).description,
    writeSource: (value, original) => retainTaskAttachments(value, original, project),
  });
  installDescriptionResize(form.querySelector(".task-description"));
  form.addEventListener("submit", () => editor.flush(), true);
  form.addEventListener(
    "invalid",
    (event) => {
      const section = event.target.closest("details");
      if (section) section.open = true;
    },
    true,
  );
  const dialog = form.closest("dialog");
  const section = form.querySelector(".task-description");
  // At rest it is only its text and Expand, and its tools show while a person writes in it or uses them (F0.24-96).
  const life = new AbortController(), until = { capture: true, signal: life.signal };
  const inside = (target) => section.contains(target.closest?.(".inline-rich, .markdown-source, .task-rich-tools, .description-resize") ?? null);
  const edit = ({ target }) => {
    if (!inside(target)) section.removeAttribute("data-editing");
    else if (!target.closest("[data-description-expand], .description-resize")) section.setAttribute("data-editing", "");
  };
  for (const type of ["focusin", "beforeinput"]) document.addEventListener(type, edit, until);
  // A press on an empty place ends the edit when it takes the focus away. A swipe does not, and Safari gives a pressed tool no focus.
  let pressed = null;
  const leave = () => { if (pressed && !inside(pressed) && !section.contains(document.activeElement)) section.removeAttribute("data-editing"); };
  document.addEventListener("pointerdown", ({ target }) => { pressed = target; leave(); }, until);
  section.addEventListener("focusout", () => setTimeout(leave), until);
  // The keyboard of a phone makes the page low (board-task-editor.js): the line with the caret stays in view.
  window.visualViewport?.addEventListener("resize", () => requestAnimationFrame(() => {
    const at = getSelection()?.anchorNode, line = at?.nodeType === Node.TEXT_NODE ? at.parentElement : at;
    if (section.hasAttribute("data-editing") && section.contains(line)) line.scrollIntoView({ block: "nearest" });
  }), { signal: life.signal });
  const expand = section.querySelector("[data-description-expand]");
  // Expanding only toggles layout classes, so the editor, caret and unsaved text stay as they are.
  const setExpanded = (on) => {
    const name = on ? "Restore description" : "Expand description";
    section.toggleAttribute("data-expanded", on);
    dialog.toggleAttribute("data-description-expanded", on);
    expand.setAttribute("aria-pressed", on);
    expand.title = name; // the accessible name stays "Expand description"; aria-pressed carries the state
    expand.replaceChild(Object.assign(document.createElement("span"), { innerHTML: icon(on ? "shrink" : "fullscreen") }).firstChild, expand.querySelector(".icon"));
  };
  expand.addEventListener("mousedown", (event) => event.preventDefault()); // the text keeps its caret
  expand.addEventListener("click", () => setExpanded(!section.hasAttribute("data-expanded")));
  const escape = (event) => {
    if (event.key !== "Escape") return;
    const popup = editor.escape();
    if (popup || section.hasAttribute("data-expanded")) {
      if (!popup) setExpanded(false);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  dialog.addEventListener("keydown", escape, true);
  return {
    ...editor,
    destroy() {
      dialog.removeEventListener("keydown", escape, true);
      life.abort();
      editor.destroy();
    },
    reload() {
      editor.reload();
      form.dispatchEvent(new Event("task-description-reloaded"));
    },
  };
}
