// A rebuild keeps its scrollers where they were (F0.23-98). Call one of these before the rebuild,
// and call the function it returns after. test/keep-scroll.test.js lists every other write of a
// scroll position in public/.
const MARK = "[data-keep-scroll]";

// The scrollers under `root` that are rebuilt: each carries data-keep-scroll="<name>", and goes back
// on the element that carries the same name after. A name that changes with what is shown (a
// board's ID, the grouping) starts from the top when that changes. Scrollers that share a name go
// back in their order.
export function keepScroll(root) {
  const kept = [...root.querySelectorAll(MARK)].map((el) => [el.dataset.keepScroll, el.scrollLeft, el.scrollTop]);
  return () => {
    const now = [...root.querySelectorAll(MARK)];
    for (const [name, left, top] of kept) {
      const index = now.findIndex((el) => el.dataset.keepScroll === name);
      if (index >= 0) now.splice(index, 1)[0].scrollTo(left, top);
    }
  };
}

// The scrollers around a part that is rebuilt. They stay the same elements, so they need no mark.
// WebKit lays out the emptied part mid-rebuild and moves the page or dialog around it to the top
// (F0.22-92).
export function keepScrollAround(part) {
  const kept = [];
  for (let el = part.parentElement; el; el = el.parentElement) if (el.scrollTop || el.scrollLeft) kept.push([el, el.scrollLeft, el.scrollTop]);
  return () => { for (const [el, left, top] of kept) el.scrollTo(left, top); };
}
