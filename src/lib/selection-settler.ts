import { readerCanInteract, watchReaderActivity } from "./reader-activity";
/** Give native selection handles time to settle; never open tools during a drag. */
export const SELECTION_SETTLE_MS = 3000;
export function watchReadingSelection(doc: Document, capture: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false,
    dirty = false,
    touches = 0;
  const host = window as Window & { __mlibraryNativeTouchActive?: boolean };
  let nativeContact = !!host.__mlibraryNativeTouchActive;
  const pointers = new Set<number>();
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (
      disposed ||
      !dirty ||
      nativeContact ||
      touches ||
      pointers.size ||
      !readerCanInteract()
    )
      return;
    timer = setTimeout(() => {
      timer = undefined;
      if (
        disposed ||
        nativeContact ||
        touches ||
        pointers.size ||
        !readerCanInteract()
      )
        return;
      dirty = false;
      const selection = doc.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim())
        capture();
    }, SELECTION_SETTLE_MS);
  };
  const changed = () => {
    dirty = true;
    schedule();
  };
  const down = (e: PointerEvent) => {
    pointers.add(e.pointerId);
    clear();
  };
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    schedule();
  };
  const touch = (e: TouchEvent) => {
    touches = e.touches.length;
    touches ? clear() : schedule();
  };
  const nativeTouch = (event: Event) => {
    nativeContact = (event as CustomEvent<boolean>).detail === true;
    nativeContact ? clear() : schedule();
  };
  const hidden = () => {
    if (doc.hidden || !readerCanInteract()) {
      dirty = false;
      pointers.clear();
      touches = 0;
      nativeContact = false;
      clear();
    }
  };
  const unwatch = watchReaderActivity(hidden);
  doc.addEventListener("selectionchange", changed);
  doc.addEventListener("pointerdown", down, true);
  doc.addEventListener("pointerup", up, true);
  doc.addEventListener("pointercancel", up, true);
  for (const name of [
    "touchstart",
    "touchmove",
    "touchend",
    "touchcancel",
  ] as const)
    doc.addEventListener(name, touch, { passive: true, capture: true });
  doc.addEventListener("visibilitychange", hidden);
  host.addEventListener("mlibrary-reader-contact", nativeTouch);
  return {
    schedule: changed,
    dispose() {
      disposed = true;
      clear();
      unwatch();
      pointers.clear();
      doc.removeEventListener("selectionchange", changed);
      doc.removeEventListener("pointerdown", down, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      for (const name of [
        "touchstart",
        "touchmove",
        "touchend",
        "touchcancel",
      ] as const)
        doc.removeEventListener(name, touch, true);
      doc.removeEventListener("visibilitychange", hidden);
      host.removeEventListener("mlibrary-reader-contact", nativeTouch);
    },
  };
}
