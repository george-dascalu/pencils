// Runs first in the frame. It gives the page what a closed frame does not have. page.js puts the text
// of this function in the document, so it uses nothing from outside itself.
export function frameHost({ hash, off, phone, tab }) {
  // (a) Each call to /api/ goes to the host through the message port. Calls wait until the port comes.
  let port, count = 0;
  const waiting = new Map(), early = [];
  const send = (message) => (port ? port.postMessage(message) : early.push(message));
  addEventListener("message", (event) => {
    // The plugin runs in the main window. That is the opener of a tab in its own window and of each drawer on an iPhone.
    const host = event.source && [parent, parent.opener].includes(event.source);
    if (!event.data?.pencilsPort || port || !host) return; // a page in this frame, such as a video on a board, can send a message too
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (data.measure) return measure();
      if (tab && !data.id) return fromHost(data);
      if ("bottom" in data) return document.documentElement.style.setProperty("--inset-bottom", `${data.bottom}px`);
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    for (const message of early.splice(0)) port.postMessage(message);
  });
  // What a closed frame says about the insets of the device. The page does not use them: build.mjs replaces env().
  const measure = () => {
    const test = document.body.appendChild(document.createElement("div"));
    test.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(test);
    test.remove();
    send({ insets: [paddingTop, paddingRight, paddingBottom, paddingLeft].map(parseFloat).join(" ") });
  };
  // The place of "Install Pencils" in the bar gives Obsidian's bars back. Any other work in the page hides them.
  // After the click, because the page moves when the bars go.
  if (phone && !off.includes("fit")) {
    addEventListener("click", (event) => {
      const button = event.target.closest?.(".tab-install");
      if (button) event.stopImmediatePropagation();
      setTimeout(() => send({ bars: button ? "change" : "hide" }));
    }, true);
    new MutationObserver(() => { // the page draws its bar again and again
      document.documentElement.toggleAttribute("data-installable", true);
      const button = document.querySelector(".tab-install");
      if (!button || button.dataset.host) return;
      button.dataset.host = "obsidian";
      button.title = "Show Obsidian";
      button.setAttribute("aria-label", "Show Obsidian");
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/></svg>';
      ground();
    }).observe(document.documentElement, { childList: true, subtree: true });
    // The space of the clock is not in the frame. It gets the colour that the page has at its top.
    const ground = () => {
      for (let one = document.elementFromPoint(innerWidth / 2, 1); one; one = one.parentElement) {
        const { backgroundColor } = getComputedStyle(one);
        if (backgroundColor.startsWith("rgb(")) return send({ ground: backgroundColor });
      }
    };
    new MutationObserver(ground).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-look"] });
  }
  // A closed frame makes no request, so a picture with an address of the server gets its bytes from the host.
  const pictures = new Map();
  const picture = (url) => {
    if (!pictures.has(url)) pictures.set(url, fetch(url).then(async (answer) => (answer.ok ? URL.createObjectURL(await answer.blob()) : Promise.reject(new Error(url)))).catch((error) => { pictures.delete(url); throw error; }));
    return pictures.get(url);
  };
  const fill = (image) => {
    const url = image.getAttribute("src");
    if (url?.startsWith("/api/")) picture(url).then((own) => { if (image.getAttribute("src") === url) image.src = own; }, () => {});
  };
  new MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      if (target.nodeName === "IMG") fill(target);
      for (const node of addedNodes) if (node.nodeType === 1) for (const image of node.nodeName === "IMG" ? [node] : node.getElementsByTagName("img")) fill(image);
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  const direct = window.fetch.bind(window);
  window.fetch = (input, options = {}) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith("/api/")) return direct(input, options);
    // One person uses a tab. A board asks who is here again only after an answer, so it gets none.
    if (tab && url.endsWith("/presence")) return new Promise(() => {});
    return new Promise((resolve, reject) => {
      const id = ++count;
      waiting.set(id, ({ status, type, body }) => resolve(new Response([204, 304].includes(status) ? null : body, { status, headers: { "Content-Type": type } })));
      options.signal?.addEventListener("abort", () => { waiting.delete(id); reject(options.signal.reason); });
      send({ id, method: options.method || "GET", url, body: options.body });
    });
  };
  // (b) A tab gets its live events from the host. Recorded answers have none.
  const streams = new Set();
  let latest; // the page closes its stream in the background, and a new stream starts with the last version
  window.EventSource = class { readyState = 1; constructor() { streams.add(this); setTimeout(() => latest && this.onmessage?.(latest)); } close() { this.readyState = 2; streams.delete(this); } };
  // (c) The address of a frame from text is about:srcdoc. The page writes "srcdoc#project/…", which
  // resolves against the address of Obsidian and is refused. The same place, written in full, is permitted.
  if (!off.includes("route")) for (const name of ["pushState", "replaceState"]) {
    const original = history[name].bind(history);
    history[name] = (state, title, url) => {
      const place = url == null ? "" : /#.*/.exec(url)?.[0] ?? "";
      original(state, title, url == null ? url : "about:srcdoc" + place);
      if (tab && name === "pushState") send({ went: place }); // the page went to another view by itself
    };
    if (name === "replaceState" && hash) history.replaceState(null, "", hash);
  }
  // (d) A closed frame has no storage. These two last as long as the frame, and the host keeps a copy of the
  // local one. Each item is a property of the object, because sync.js reads Object.keys(localStorage).
  if (!off.includes("storage")) for (const name of ["localStorage", "sessionStorage"]) {
    const keep = name === "localStorage" ? (key, value) => send({ keep: [String(key), value] }) : () => {};
    class Items {
      getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
      setItem(key, value) { this[key] = String(value); keep(key, this[key]); }
      removeItem(key) { delete this[key]; keep(key, null); }
      clear() { for (const key of Object.keys(this)) this.removeItem(key); }
      key(index) { return Object.keys(this)[index] ?? null; }
      get length() { return Object.keys(this).length; }
    }
    const items = new Items();
    if (name === "localStorage") Object.assign(items, tab?.saved);
    Object.defineProperty(window, name, { configurable: true, value: items });
  }
  if (!tab) return;
  // (e) A tab: Obsidian has the navigation, the colours and the bars.
  const root = document.documentElement;
  root.dataset.tab = tab.kind || "";
  root.toggleAttribute("data-phone", Boolean(tab.phone)); // the header of a phone has the button of the search, also for the views with a period
  if (tab.kind === "new") { // the person closed the form
    let open = false;
    new MutationObserver(() => { const now = Boolean(document.querySelector("dialog")); if (open && !now) send({ closed: true }); open = now; }).observe(root, { childList: true, subtree: true });
  }
  else if (tab.kind === "card") { // the buttons that manage the card are lines of a menu of Obsidian, with their names
    new MutationObserver(() => {
      const row = document.querySelector(".task-editor-header-row");
      if (!row || row.querySelector("[data-host=more]")) return;
      const more = document.createElement("button");
      Object.assign(more, { type: "button", className: "icon-button", title: "More actions", innerHTML: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>' });
      more.dataset.host = "more";
      more.setAttribute("aria-label", "More actions");
      more.setAttribute("aria-haspopup", "menu");
      more.addEventListener("click", () => {
        const { right, bottom } = more.getBoundingClientRect();
        send({ more: { x: right, y: bottom, actions: [...row.querySelectorAll(".task-secondary-actions > button")].map((one) => ({ name: one.getAttribute("aria-label"), press: one.dataset.feature || one.dataset.action })) } });
      });
      row.append(more);
    }).observe(root, { childList: true, subtree: true });
  } else { // a card and the form of a new one have the full page on a phone, so the header has their name
    let open = null;
    new MutationObserver(() => { const now = document.querySelector("dialog .task-create-form") ? "New card" : document.querySelector("dialog .task-edit-form") ? "Card" : null; if (open !== now) send({ form: (open = now) }); }).observe(root, { childList: true, subtree: true });
  }
  const dress = ({ theme, vars }) => {
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    localStorage.setItem("pencils:appearance", JSON.stringify({ theme }));
    window.PencilsAppearance?.apply(); // appearance.js runs after this script and reads the storage itself
  };
  dress(tab.look);
  // A closed frame may not write the clipboard, so the host does it.
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => send({ copy: String(text) }) } });
  let { panel } = tab; // the choice of the person: a card opens in the editor of the page
  const keeps = (project) => panel && project && !/^ds-/.test(project); // the host has the answer for a note of a data source, and for a card that the page does not know
  // (f) On a phone and an iPad the toolbar of Obsidian has the tools of a text (text-bar.js). The page says in which text a person writes.
  // A tool goes to the last text, because the list of a tool can take the focus away first.
  const useTool = tab.bar && (() => {
    root.toggleAttribute("data-host-bar", true);
    let area = null, last = null, told = "null";
    const rich = (one) => one.querySelector(":scope .inline-rich"), row = (one) => one.querySelector(":scope .task-rich-tools");
    // Undo and Redo: each text has its own steps. The list of the browser also has the title and the other fields (in WebKit perhaps
    // a note of Obsidian), and after a tool that changes the text by itself it writes words twice.
    const past = new WeakMap();
    const keep = (one, change) => { // change: "tool", "typed", or none when the page drew the text again, as after an upload
      const html = one.innerHTML, words = one.textContent.replace(/\s/g, ""), selection = getSelection();
      let steps = past.get(one), now = steps?.list[steps.at];
      if (!now || (!change && now.words && !words)) past.set(one, steps = { list: [now = { html, words, nodes: one.cloneNode(true) }], at: 0, time: 0 }); // also after a comment went
      else if (now.html !== html) {
        const next = { html, words, nodes: one.cloneNode(true) };
        if (!change && now.words === words) Object.assign(now, next);
        else {
          if (change !== "typed" || !steps.at || Date.now() - steps.time > 800) steps.at++; // the words up to a pause are one step
          steps.list.splice(steps.at, Infinity, now = next);
          steps.time = change === "typed" ? Date.now() : 0;
          if (steps.list.length > 100) { steps.list.shift(); steps.at--; }
        }
      }
      if (selection.rangeCount && one.contains(selection.anchorNode) && one.contains(selection.focusNode)) {
        const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0);
        now.last = [[startContainer, startOffset], [endContainer, endOffset]].map(([node, offset]) => {
          const way = [];
          for (; node !== one; node = node.parentNode) way.unshift([...node.parentNode.childNodes].indexOf(node));
          return [way, offset];
        });
        now.first ||= now.last; // Redo puts the cursor where the change left it, and Undo where it was before the next change
      }
      return steps;
    };
    const step = (one, by) => {
      const steps = keep(one), to = steps.list[steps.at + by];
      if (!to) return;
      steps.at += by;
      steps.time = 0;
      one.replaceChildren(...to.nodes.cloneNode(true).childNodes);
      one.focus({ preventScroll: true });
      const [from, until] = ((by > 0 ? to.first : to.last) || [[[], 0], [[], 0]]).map(([way, offset]) => {
        const node = way.reduce((at, index) => at.childNodes[index] || at, one);
        return [node, Math.min(offset, node.length ?? node.childNodes.length)];
      });
      getSelection().setBaseAndExtent(...from, ...until);
      busy = true;
      one.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: by < 0 ? "historyUndo" : "historyRedo" })); // the page saves it
      busy = false;
      to.html = one.innerHTML;
      tell();
    };
    for (const name of ["keydown", "beforeinput"]) addEventListener(name, (event) => { // also ⌘Z, and the gestures of iOS
      const { key, inputType, shiftKey } = event, one = event.target.closest?.(".inline-rich");
      const by = inputType === "historyUndo" ? -1 : inputType === "historyRedo" ? 1 : !(event.ctrlKey || event.metaKey) || event.altKey ? 0 : /^z$/i.test(key) ? (shiftKey ? 1 : -1) : /^y$/i.test(key) ? 1 : 0;
      if (!by || !area || one !== rich(area)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      step(one, by);
    }, true);
    let ids = Date.now(), busy = false; // a file that comes late can have the number of a text of the page before
    for (const name of ["input", "change"]) addEventListener(name, ({ target, inputType }) => { // at once: a selection can follow before the next frame
      if (!busy && area && rich(area).contains(target)) keep(rich(area), /^(insertText|insertComposition|insertFromComposition|deleteContent|deleteComposition)/.test(inputType) ? "typed" : "tool");
    });
    const tell = () => {
      if (!area?.isConnected || rich(area).classList.contains("hidden")) area = null;
      const steps = area && keep(rich(area));
      const at = getSelection()?.anchorNode, here = (at?.nodeType === 1 ? at : at?.parentElement), now = JSON.stringify(area && {
        on: [...row(area).querySelectorAll('[data-rich-command][aria-pressed="true"]')].map((one) => one.dataset.richCommand),
        block: here?.closest("h1, h2, h3, h4, h5, h6")?.localName || "p", quote: Boolean(here?.closest("blockquote")),
        id: (area.dataset.hostText ||= String(++ids)), undo: steps.at > 0, redo: steps.at < steps.list.length - 1, preview: Boolean(row(area).querySelector("[data-rich-preview]")),
        files: area.matches(".task-note-card, .task-description") && !area.matches('.task-create-form[data-create-off~="attachments"] .task-description'),
      });
      if (now !== told) send({ text: JSON.parse(told = now) });
    };
    addEventListener("focusin", ({ target }) => {
      const one = target.closest?.(".inline-rich, .task-rich-tools")?.closest(".task-description, .task-note-card, #board-comment-form");
      area = one || null;
      if (one) last = one;
      told = ""; // the toolbar can be away although the text is the same: its last button takes the focus from this frame
      tell();
    });
    addEventListener("focusout", () => setTimeout(() => { // a window of Obsidian can have the focus for a moment, such as the list of the commands
      if (document.hasFocus() && !area?.contains(document.activeElement)) { area = null; tell(); }
    }));
    document.addEventListener("selectionchange", () => requestAnimationFrame(tell)); // after the page marks its own tools
    const command = (name, value = "") => { // the page runs a tool for each button with these names, also for one that its row does not have
      const button = document.createElement("button");
      Object.assign(button, { type: "button", hidden: true });
      Object.assign(button.dataset, { richCommand: name, value });
      row(last).append(button);
      button.click();
      button.remove();
    };
    return ({ tool, paste, caret, blur }) => {
      if (blur) document.activeElement?.blur();
      const to = paste?.to ? document.querySelector(`[data-host-text="${paste.to}"]`) : last;
      if (paste?.files && (!to?.isConnected || to.closest("dialog:not([open])"))) return send({ lost: paste.files[0].name }); // the form of a closed card can stay in the page
      if (!last?.isConnected) return;
      if (typeof tool === "string") row(last).querySelector(tool)?.click();
      else if (tool?.[0] === "undo" || tool?.[0] === "redo") step(rich(last), tool[0] === "undo" ? -1 : 1);
      else if (tool) { // one step, also when the tool changes the text two times
        keep(rich(last));
        busy = true;
        command(...tool);
        busy = false;
        keep(rich(last), "tool");
      }
      if (caret) getSelection().modify("move", /Left|Up/.test(caret) ? "backward" : "forward", /Left|Right/.test(caret) ? "character" : "line");
      if (paste) { // the page knows what to do with a text and with files that a person pastes
        const data = new DataTransfer();
        if (paste.text) data.setData("text/plain", paste.text);
        for (const { name, data: bytes } of paste.files || []) data.items.add(new File([bytes], name));
        if (to === last) command("restore"); // no tool has this name: the text only gets its cursor back
        rich(to).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }
      tell();
    };
  })();
  function fromHost({ look, saved, panel: choice = panel, insets, changed, tools, sort, scroll, press, leave, bar, ...text }) {
    if (bar !== undefined) root.toggleAttribute("data-host-bar", bar);
    if (useTool) useTool(text);
    if (leave) { // the host closes this page. A field saves its text when it loses the focus, and an editor 450 ms after the last key
      document.activeElement?.blur();
      const until = performance.now() + 5000, go = () => {
        if (waiting.size && performance.now() < until) return setTimeout(go, 100);
        const unsaved = !dispatchEvent(new Event("beforeunload", { cancelable: true })); // as a browser asks a page
        send({ typed: Boolean(window.pencilsHost.typed?.(unsaved)), unsaved }); // public/app.js
      };
      setTimeout(go, 600);
    }
    if (press) { // a button of Obsidian that does the work of one in the page, also of one that is not on the screen
      const until = performance.now() + 5000, go = () => {
        const button = document.querySelector(press);
        if (button) button.click(); else if (performance.now() < until) requestAnimationFrame(go);
      };
      go();
    }
    if (look) dress(look);
    panel = choice;
    if (saved) Object.assign(localStorage, saved);
    if (insets) for (const side of ["top", "bottom"]) root.style.setProperty(`--inset-${side}`, insets[side]);
    if (changed !== undefined) {
      latest = { data: JSON.stringify({ version: changed }) };
      for (const stream of streams) stream.onmessage?.(latest);
    }
    if (tools && root.toggleAttribute("data-tools") && matchMedia("(pointer: fine)").matches) document.querySelector("#search")?.focus();
    if (sort) { // on a phone, the sort of a Table is inside View options
      root.toggleAttribute("data-tools", true);
      const button = document.querySelector('#view-toolbar :is(#sort-button, [data-board-menu="table-sorts"] > summary)');
      (button?.closest(".mobile-view-options:not([open])")?.querySelector("summary") || button)?.click();
    }
    if (scroll) { // the rows come later than this message
      const until = performance.now() + 5000, go = () => {
        const one = document.querySelector("#view-content");
        if (one) one.scrollTop = scroll;
        if (Math.abs((one?.scrollTop ?? 0) - scroll) > 1 && performance.now() < until) requestAnimationFrame(go);
      };
      go();
    }
  }
  // public/app.js calls openCard where the page opens a card. The panel "Card details" is the editor of one card.
  window.pencilsHost = { ...(tab.card && { window: `?window=card&card=${tab.card}` }), openCard: (card, project) => (card === tab.card || keeps(project) ? false : send({ card, project })) };
  // A download: the host has the files. The page makes most of them as a blob and presses a link that is not in the document.
  const blobs = new Map(), make = URL.createObjectURL.bind(URL), drop = URL.revokeObjectURL.bind(URL), realClick = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = (blob) => { const url = make(blob); blobs.set(url, blob); return url; };
  URL.revokeObjectURL = (url) => { blobs.delete(url); drop(url); };
  const save = async (link) => {
    const url = link.getAttribute("href"), blob = blobs.get(url);
    if (blob) send({ save: [link.download || "file", await blob.arrayBuffer()] }); else send({ file: url });
  };
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute("download")) save(this); else realClick.call(this); };
  addEventListener("click", (event) => {
    const { target } = event, file = target.closest?.("a[download]"), note = target.closest?.('[data-action="note-open"], [data-feature="global-open"]');
    const { kind, id, project } = note?.dataset || {};
    if (note && (kind === "document" || !keeps(project))) { // a link in a text, or a card in Capacity: it can be a document, or in another project
      event.stopImmediatePropagation();
      return send({ [kind === "document" ? "document" : "card"]: id, project });
    }
    if (file) { event.preventDefault(); return void save(file); }
    // Another page in this frame would get the files of the vault.
    const link = target.closest?.("a[href]");
    if (link && !link.getAttribute("href").startsWith("#")) link.target = "_blank";
  }, true);
  addEventListener("focus", () => send({ focus: true }));
  addEventListener("scroll", ({ target }) => { if (target.id === "view-content" && !root.hasAttribute("data-tools")) send({ scroll: target.scrollTop }); }, true);
  // The keys with Ctrl or ⌘ belong to Obsidian, but not the keys that edit a text. In a text Pencils has keys of its own,
  // so Obsidian gets only those that Pencils leaves. A board has keys of its own too, but not Ctrl K, which is the search of the app.
  const text = ({ target }) => target.closest?.("input, textarea, select, [contenteditable]"), ours = (event) => text(event) || (!/^k$/i.test(event.key) && document.querySelector("#canvas"));
  const pass = (event) => {
    const { key, code, ctrlKey, metaKey, shiftKey, altKey } = event;
    if (event.defaultPrevented || !(ctrlKey || metaKey) || ["Control", "Meta"].includes(key) || /^[acvxyz]$/i.test(key)) return;
    if (event.getModifierState("AltGraph") || (text(event) && /^(Backspace|Delete|Arrow.*|Home|End)$/.test(key))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send({ key: { key, code, ctrlKey, metaKey, shiftKey, altKey } });
  };
  addEventListener("keydown", (event) => { if (!ours(event)) pass(event); }, true);
  addEventListener("keydown", (event) => { if (ours(event)) pass(event); });
}
