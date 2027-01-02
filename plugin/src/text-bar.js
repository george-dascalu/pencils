// Obsidian's own toolbar for the texts of a card on a phone and an iPad: the owner's choice, 2 January 2027 (F0.25-33). The toolbar
// works on the "active editor". A text of Pencils is in a closed frame, so a small editor stands for it here, and the commands of the
// toolbar go to the tools of that text (frame-host.js). Little of this is in the published API. So each part is looked at
// before its use, and a toolbar that does not come gives the row of Pencils back.
import { Notice, Platform } from "obsidian";
import { Pick } from "./pick.js";

// The commands of Obsidian that a text of a card has, with the tool of Pencils (command() in public/canvas-rich-text.js).
const TOOLS = {
  "toggle-bold": ["bold"], "toggle-italics": ["italic"], "toggle-strikethrough": ["strikeThrough"], "toggle-highlight": ["highlight"], "toggle-code": ["inlineCode"],
  "toggle-bullet-list": ["insertUnorderedList"], "toggle-numbered-list": ["insertOrderedList"], "toggle-checklist-status": ["tick"], "cycle-list-checklist": ["checklist"],
  "indent-list": ["indent"], "unindent-list": ["outdent"], "insert-codeblock": ["codeBlock"], "insert-horizontal-rule": ["divider"], "toggle-blockquote": ["formatBlock", "blockquote"],
  "set-heading-0": ["formatBlock", "p"], ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((level) => [`set-heading-${level}`, ["formatBlock", `h${level}`]])),
};
const OWN = ["undo", "redo", "set-heading", "toggle-keyboard", "configure-toolbar"]; // these run as they are, with the editor below
const NOTE = ["editor:open-search-replace", "editor:follow-link", "editor:open-link-in-new-leaf", "editor:open-link-in-new-window", "editor:open-link-in-new-split", "insert-template", "markdown:toggle-preview", "editor:toggle-fold-properties"]; // only for a note, but these do not say it

export function textBar(plugin) {
  const { app } = plugin, { commands, workspace, mobileToolbar: bar } = app;
  if (!Platform.isMobile || Platform.isAndroidApp || ![bar?.update, commands?.executeCommand].every((one) => typeof one === "function")) return null;
  let view, text, last, timer; // the tab of the text, what the page says about the text, and the same after its end
  const run = (...tool) => { view.frame?.focus(); view.send({ tool }); }, nothing = () => null; // a menu of Obsidian can have the focus
  const editor = {
    hasFocus: () => Boolean(text && view.frame && view.frame.ownerDocument.activeElement === view.frame),
    focus: () => run("restore"), // no tool has this name, so the text only gets its cursor back
    blur: () => view.send({ blur: true }),
    undo: () => run("undo"), redo: () => run("redo"), canUndo: () => Boolean(text?.undo), canRedo: () => Boolean(text?.redo),
    setHeading: (level) => { if (level || last.block !== "p") run(...TOOLS[`set-heading-${level}`]); }, getSelectionHeadingLevel: () => Number(/^h(\d)$/.exec(text?.block)?.[1] || 0),
    exec: (motion) => view.send({ caret: motion }), // the arrows of the Aa keyboard
    // What the toolbar asks about a note. A text of a card has none of it.
    inTableCell: false, somethingSelected: () => false, getSelection: () => "", canMoveLine: () => false, getCursor: () => ({ line: 0, ch: 0 }), getLine: () => "", lineCount: () => 1, posToOffset: () => 0,
    coordsAtPos: () => { const { left, bottom } = view.frame.getBoundingClientRect(); return { left, top: bottom, bottom }; }, // the menu of the headings opens here
    getCodeBlockLanguage: () => (text?.on.includes("codeBlock") ? "" : null), setCodeBlockLanguage: nothing, getClickableTokenAt: nothing, getCodeFence: nothing, getCalloutType: nothing, setCalloutType: nothing, getCallout: nothing,
  };
  const context = { app, editor, file: null, hoverPopover: null, getMode: () => "source" };
  const ours = () => workspace.activeEditor === context;
  const lost = (name) => new Notice(`The card is closed, so the file ${name} is not in it. Open the card and add the file again.`);
  const link = () => new Pick(app, "Link to a note", app.vault.getMarkdownFiles().sort((a, b) => b.stat.mtime - a.stat.mtime), ({ path }) => path.replace(/\.md$/, ""),
    (file) => view.send({ paste: { text: `[[${app.metadataCache.fileToLinktext(file, "", true)}]]` } })).open();
  const on = ([tool, value]) => Boolean(value === "blockquote" ? text?.quote : value ? text?.block === value : text?.on.includes(tool));
  // What a command does in a text of a card. undefined: it is no command for a text. null: a card does not have this tool.
  const work = ({ id, editorCallback, editorCheckCallback }) => {
    const name = id.replace(/^editor:/, ""), tool = TOOLS[name];
    if (!ours()) return undefined;
    if (NOTE.includes(id)) return null;
    if (!(editorCallback || editorCheckCallback) || OWN.includes(name) || (name === "attach-file" && bar.keyboard)) return undefined;
    if (name === "insert-wikilink") return link;
    if (name === "insert-link") return () => view.send({ tool: "[data-rich-link]" });
    if (!tool) return null;
    return () => { if (tool[0] !== "formatBlock" || !on(tool)) run(...tool); else if (name === "toggle-blockquote") run("unquote"); }; // a second press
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
  // A button is pressed while the cursor is in such a text. Each of them, because one that fails takes the toolbar away.
  for (const command of Object.values(commands.commands || {})) {
    const tool = TOOLS[command.id.replace(/^editor:/, "")], mine = command.id === "editor:set-heading" ? () => editor.getSelectionHeadingLevel() > 0 : () => Boolean(tool && on(tool));
    if (command.editorIsActive) change(command, "editorIsActive", (old) => (of, ...rest) => (of === editor ? mine() : old(of, ...rest)));
  }
  // The paperclip: iOS gives the files to this function, and it puts them only into a note.
  if (bar.keyboard?.insertPickedFiles) change(bar.keyboard, "insertPickedFiles", (old) => async function (files, of = workspace.activeEditor?.editor, ...rest) {
    if (of !== editor && (of || !last?.view.frame?.isConnected)) return old.call(this, files, of, ...rest); // the picker of iOS can take the focus, and no text is active then
    this.setMode?.("none");
    const { view: to, id, files: takes } = last; // a large file takes time, and the person can go to another card
    if (!takes) return void new Notice("This text takes no files. Add the file to the card.");
    for (const { url, name } of files) { // one after the other: each can have 10 MB
      try {
        const answer = await fetch(window.Capacitor?.convertFileSrc?.(url) ?? url);
        if (!answer.ok && answer.status) throw new Error(`error ${answer.status}`);
        const blob = await answer.blob();
        if (blob.size > 10000000) throw new Error("use a file under 10 MB"); // as public/task-attachments.js, before the copy for the page
        const data = await blob.arrayBuffer();
        if (to.frame?.isConnected) to.send({ paste: { to: id, files: [{ name, data }] } }); else lost(name);
      } catch ({ message }) { new Notice(`Obsidian did not add ${name}: ${message}.`); }
    }
  });
  for (const [id, name, tool] of [["text-markdown", "Edit this text as Markdown", "[data-rich-mode]"], ["text-preview", "Preview this comment", "[data-rich-preview]"]]) {
    plugin.addCommand({ id, name, checkCallback: (asks) => { const can = ours() && (id !== "text-preview" || text?.preview); if (can && !asks) view.send({ tool }); return Boolean(can); } });
  }
  const shown = () => Boolean(bar.wrapperEl?.isConnected); // isVisible is true also when the toolbar stopped before its end
  const check = () => { // again until the toolbar is there: on a slow device it can come late, and the row goes away then
    timer = 0;
    if (!editor.hasFocus()) return;
    view.send({ bar: shown() });
    if (!shown()) timer = setTimeout(check, 1000);
  };
  const close = (from) => {
    if (from !== view || !text) return;
    text = null;
    if (ours()) workspace.activeEditor = null;
    bar.update();
  };
  plugin.registerEvent(workspace.on("active-leaf-change", (leaf) => { if (leaf !== view?.leaf) close(view); }));
  plugin.register(() => close(view));
  return {
    close, lost,
    open(from, now) {
      if ((from !== view || !ours()) && from.frame?.ownerDocument.activeElement !== from.frame) return; // the person writes somewhere else
      view = from;
      text = now;
      last = { view, ...text };
      workspace.activeEditor = context;
      bar.update();
      timer ||= setTimeout(check, 1000);
    },
  };
}
