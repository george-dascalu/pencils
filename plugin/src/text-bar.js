// Obsidian's own toolbar for the texts of a card on a phone and an iPad: the owner's choice, 2 January 2027 (F0.25-33). The toolbar
// works on the "active editor". A text of Pencils is in a closed frame, so a small editor stands for it here, and the commands of the
// toolbar go to the tools of that text (frame-host.js). Little of this is in the published API. So each part is looked at
// before its use, and a toolbar that does not come gives the row of Pencils back.
import { Notice, Platform } from "obsidian";
import { Pick } from "./pick.js";

// The commands of Obsidian that a text of a card has, with the tool of Pencils (command() in public/canvas-rich-text.js).
const TOOLS = {
  "toggle-bold": ["bold"], "toggle-italics": ["italic"], "toggle-strikethrough": ["strikeThrough"], "toggle-highlight": ["highlight"], "toggle-code": ["inlineCode"],
  "toggle-bullet-list": ["insertUnorderedList"], "toggle-numbered-list": ["insertOrderedList"], "toggle-checklist-status": ["checklist"], "cycle-list-checklist": ["checklist"],
  "indent-list": ["indent"], "unindent-list": ["outdent"], "insert-codeblock": ["codeBlock"], "insert-horizontal-rule": ["divider"], "toggle-blockquote": ["formatBlock", "blockquote"],
  "set-heading-0": ["formatBlock", "p"], ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((level) => [`set-heading-${level}`, ["formatBlock", `h${level}`]])),
};
const OWN = ["undo", "redo", "set-heading", "toggle-keyboard", "configure-toolbar"]; // these run as they are, with the editor below

export function textBar(plugin) {
  const { app } = plugin, { commands, workspace, mobileToolbar: bar } = app;
  if (!Platform.isMobile || ![bar?.update, commands?.executeCommand].every((one) => typeof one === "function")) return null;
  let view, text, timer; // the tab of the text, and what the page says about the text
  const run = (...tool) => view.send({ tool }), nothing = () => null;
  const editor = {
    hasFocus: () => Boolean(text && view.frame && view.frame.ownerDocument.activeElement === view.frame),
    focus() { view.frame?.focus(); run("restore"); }, // no tool has this name, so the text only gets its cursor back
    blur: () => view.send({ blur: true }),
    undo: () => run("undo"), redo: () => run("redo"), canUndo: () => Boolean(text?.undo), canRedo: () => Boolean(text?.redo),
    setHeading: (level) => run(...TOOLS[`set-heading-${level}`]), getSelectionHeadingLevel: () => Number(/^h(\d)$/.exec(text?.block)?.[1] || 0),
    exec: (motion) => view.send({ caret: motion }), // the arrows of the Aa keyboard
    // What the toolbar asks about a note. A text of a card has none of it.
    inTableCell: false, somethingSelected: () => false, getSelection: () => "", canMoveLine: () => false, getCursor: () => ({ line: 0, ch: 0 }), getLine: () => "", lineCount: () => 1, posToOffset: () => 0,
    coordsAtPos: nothing, getCodeBlockLanguage: nothing, setCodeBlockLanguage: nothing, getCodeFence: nothing, getCalloutType: nothing, setCalloutType: nothing, getCallout: nothing,
  };
  const context = { app, editor, file: null, hoverPopover: null, getMode: () => "source" };
  const ours = () => workspace.activeEditor === context;
  const link = () => new Pick(app, "Link to a note", app.vault.getMarkdownFiles().sort((a, b) => b.stat.mtime - a.stat.mtime), ({ path }) => path.replace(/\.md$/, ""),
    (file) => view.send({ paste: { text: `[[${app.metadataCache.fileToLinktext(file, "", true)}]]` } })).open();
  const on = ([tool, value]) => (value ? text?.block === value : Boolean(text?.on.includes(tool)));
  // What a command does in a text of a card. undefined: it is no command for a text. null: a card does not have this tool.
  const work = ({ id, editorCallback, editorCheckCallback }) => {
    const name = id.replace(/^editor:/, ""), tool = TOOLS[name];
    if (!ours() || !(editorCallback || editorCheckCallback) || OWN.includes(name) || (name === "attach-file" && bar.keyboard)) return undefined;
    if (name === "insert-wikilink") return link;
    if (name === "insert-link") return () => view.send({ tool: "[data-rich-link]" });
    return tool ? () => (name === "toggle-blockquote" && on(tool) ? run("formatBlock", "p") : run(...tool)) : null;
  };
  // Other plugins can change these functions too, so the old one comes back only if ours is still there.
  const change = (owner, name, make) => {
    const old = owner[name], own = owner[name] = make(old);
    plugin.register(() => { if (owner[name] === own) owner[name] = old; });
  };
  if (commands.canExecute) change(commands, "canExecute", (old) => function (command) { const does = work(command); return does === undefined ? old.call(this, command) : Boolean(does); });
  change(commands, "executeCommand", (old) => function (command, event) {
    const does = work(command);
    if (does === undefined) return old.call(this, command, event);
    does?.();
    return Boolean(does);
  });
  for (const [name, tool] of Object.entries(TOOLS)) { // a button is pressed while the cursor is in such a text
    const command = commands.findCommand?.(`editor:${name}`);
    if (command?.editorIsActive) change(command, "editorIsActive", (old) => (of, ...rest) => (of === editor ? on(tool) : old(of, ...rest)));
  }
  // The paperclip: iOS gives the files to this function, and it puts them only into a note.
  if (bar.keyboard?.insertPickedFiles) change(bar.keyboard, "insertPickedFiles", (old) => async function (files, ...rest) {
    if (!ours()) return old.call(this, files, ...rest);
    this.setMode?.("none");
    if (!text?.files) return void new Notice("This text takes no files. Add the file to the card.");
    try {
      const read = async ({ url, name }) => ({ name, data: await (await fetch(window.Capacitor?.convertFileSrc?.(url) ?? url)).arrayBuffer() });
      view.send({ paste: { files: await Promise.all(files.map(read)) } });
    } catch ({ message }) { new Notice(`Obsidian did not read this file: ${message}`); }
  });
  for (const [id, name, tool] of [["text-markdown", "Edit this text as Markdown", "[data-rich-mode]"], ["text-preview", "Preview this comment", "[data-rich-preview]"]]) {
    plugin.addCommand({ id, name, checkCallback: (asks) => { const can = ours() && (id !== "text-preview" || text?.preview); if (can && !asks) view.send({ tool }); return Boolean(can); } });
  }
  const close = (from) => {
    if (from !== view || !text) return;
    text = null;
    if (ours()) workspace.activeEditor = null;
    bar.update();
  };
  plugin.registerEvent(workspace.on("active-leaf-change", (leaf) => { if (leaf !== view?.leaf) close(view); }));
  plugin.register(() => close(view));
  return {
    close,
    open(from, now) {
      const first = !ours();
      view = from;
      text = now;
      workspace.activeEditor = context;
      bar.update();
      if (!first) return;
      clearTimeout(timer); // on Android the toolbar comes after the keyboard
      timer = setTimeout(() => { if (editor.hasFocus()) from.send({ bar: Boolean(bar.isVisible) }); }, 1000);
    },
  };
}
