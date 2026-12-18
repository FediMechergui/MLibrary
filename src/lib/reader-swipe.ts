import { readerActivityEpoch, readerCanInteract } from "./reader-activity";

export function installReaderSwipe(
  element: HTMLElement | null,
  direction: "rtl" | "ltr",
  move: (action: "next" | "prev") => void,
  allow: () => boolean = () => true,
) {
  if (!element) return () => {};
  const doc = element.ownerDocument;
  let start: { id: number; x: number; y: number; epoch: number } | undefined;
  const reset = () => {
    start = undefined;
  };
  const selecting = () => doc.getSelection()?.isCollapsed === false;
  const begin = (event: TouchEvent) => {
    reset();
    if (
      event.touches.length !== 1 ||
      !readerCanInteract() ||
      !allow() ||
      selecting() ||
      (event.target as Element | null)?.closest?.(
        'a, button, input, textarea, select, [contenteditable="true"], [role="slider"], mark, [data-highlight]',
      )
    )
      return;
    const t = event.touches[0];
    start = {
      id: t.identifier,
      x: t.clientX,
      y: t.clientY,
      epoch: readerActivityEpoch(),
    };
  };
  const end = (event: TouchEvent) => {
    const origin = start;
    reset();
    const t = event.changedTouches[0];
    if (
      !origin ||
      !t ||
      t.identifier !== origin.id ||
      event.touches.length ||
      !readerCanInteract(origin.epoch) ||
      !allow() ||
      selecting()
    )
      return;
    const dx = t.clientX - origin.x;
    const dy = t.clientY - origin.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    move(dx > 0 === (direction === "rtl") ? "next" : "prev");
  };
  element.addEventListener("touchstart", begin, { passive: true });
  element.addEventListener("touchcancel", reset, { passive: true });
  element.addEventListener("touchend", end, { passive: true });
  return () => {
    element.removeEventListener("touchstart", begin);
    element.removeEventListener("touchcancel", reset);
    element.removeEventListener("touchend", end);
  };
}
