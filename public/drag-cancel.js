// What cancels a drag that a pointer holds on a handle (F0.24-3): a cancelled pointer, lost capture,
// Escape and a window that loses focus. A drag that misses one of them can stay on the screen with
// no pointer on it. `pointer` gives the pointer ID of the drag in progress (nothing when there is no
// drag) and `cancel` ends that drag without a drop; `cancel` must do nothing when there is no drag.
// Escape stops there, so it does not also close what is behind the drag. Call it one time, where
// the view installs its other drag listeners. `capture` is for the two pointer events.
export function dragCancels(pointer, cancel, capture = true) {
  for (const type of ["pointercancel", "lostpointercapture"])
    document.addEventListener(type, (event) => { if (pointer() === event.pointerId) cancel(); }, capture);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || pointer() == null) return; // a pointer ID can be 0
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  }, true);
  window.addEventListener("blur", () => cancel());
}
