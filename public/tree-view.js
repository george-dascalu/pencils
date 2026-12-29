// Tree's nested rows and the viewport they scroll in. renderView in app.js calls these in turn when it draws the view.
export function taskTree({ state, icon, taskRow }) {
  function treeView(tasks) {
    const map = new Map(tasks.map((t) => [t.id, t])),
      seen = new Set();
    const childMap = new Map();
    for (const t of tasks) {
      if (!childMap.has(t.parent)) childMap.set(t.parent, []);
      childMap.get(t.parent).push(t);
    }
    const children = (id) => childMap.get(id) || [];
    // With no subtasks in the project there's nothing to expand, and the rows line up with List's.
    const ids = new Set(state.tasks.map((t) => t.id)), flat = !state.tasks.some((t) => t.parent && ids.has(t.parent));
    function walk(t, depth) {
      if (seen.has(t.id)) return "";
      seen.add(t.id);
      const subs = children(t.id);
      let out = taskRow(t, depth, !!subs.length, flat);
      if (!state.collapsed.has(t.id))
        out += subs.map((s) => walk(s, depth + 1)).join("");
      else {
        const mark = (id) => {
          for (const sub of children(id))
            if (!seen.has(sub.id)) {
              seen.add(sub.id);
              mark(sub.id);
            }
        };
        mark(t.id);
      }
      return out;
    }
    let html = tasks
      .filter((t) => !t.parent || !map.has(t.parent))
      .map((t) => walk(t, 0))
      .join("");
    html += tasks
      .filter((t) => !seen.has(t.id))
      .map((t) => walk(t, 0))
      .join("");
    const [glyph, name] = { normal: ["tree", "normal"], expanded: ["expand", "all expanded"], collapsed: ["shrink", "all collapsed"] }[state.treeMode];
    // No title above the tree (F0.22-24): the row holds only the Subtasks button, when there is one.
    return `${flat ? "" : `<div class="section-title"><span class="line"></span><button type="button" class="icon-button" data-action="tree-cycle" aria-label="Subtasks: ${name}" title="Subtasks: ${name}">${icon(glyph)}</button></div>`}<div class="tree-wrapper">${html}</div>`;
  }
  function scroll(content) {
    const previousTree = content.querySelector(".tree-wrapper");
    return previousTree && {
      left: previousTree.scrollLeft,
      top: previousTree.scrollTop,
    };
  }
  function frame(content) {
    let tree = content.querySelector(".tree-wrapper");
    if (!tree) {
      // Empty and filtered trees use the same full-height viewport.
      tree = document.createElement("div");
      tree.className = "tree-wrapper";
      tree.append(...content.childNodes);
      content.append(tree);
    }
    tree.setAttribute("role", "region");
    tree.setAttribute("aria-label", "Card hierarchy");
    tree.tabIndex = 0;
  }
  return { html: treeView, scroll, frame };
}
