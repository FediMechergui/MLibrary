import { useEffect } from "react";

// A notification's inline reply can take Android window focus without pausing
// the Activity or hiding the WebView. DOM visibility alone is insufficient.
const host = window as Window & { __mlibraryReaderActive?: boolean };
let focused = true;
let epoch = 0;
const listeners = new Set<(active: boolean) => void>();
export const readerActivityEpoch = () => epoch;
export const readerCanInteract = (started = epoch) =>
  started === epoch &&
  focused &&
  !document.hidden &&
  host.__mlibraryReaderActive !== false;

function changed() {
  const active = !document.hidden && host.__mlibraryReaderActive !== false;
  publish(active);
}
function publish(active: boolean) {
  focused = active;
  if (!active) epoch++;
  for (const listener of listeners) listener(active);
}
function blur() {
  // Moving focus into an EPUB iframe is still focus inside this window.
  if (!document.hasFocus()) publish(false);
}
export function watchReaderActivity(listener: (active: boolean) => void) {
  if (!listeners.size) {
    window.addEventListener("mlibrary-reader-focus", changed);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", changed);
    document.addEventListener("visibilitychange", changed);
    focused = !document.hidden && host.__mlibraryReaderActive !== false;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("mlibrary-reader-focus", changed);
    window.removeEventListener("blur", blur);
    window.removeEventListener("focus", changed);
    document.removeEventListener("visibilitychange", changed);
  };
}
export function useReaderActivity() {
  useEffect(() => watchReaderActivity(() => {}), []);
}

/** Ignore system-keyboard sizes and measure once focus and layout settle. */
export function observeReaderSize(root: HTMLElement, measure: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    if (readerCanInteract())
      timer = setTimeout(() => {
        if (readerCanInteract()) measure();
      }, 180);
  };
  const observer = new ResizeObserver(schedule);
  const unwatch = watchReaderActivity(schedule);
  // Establish the first layout before a user can select text. Only subsequent
  // changes need settling; deferring this first measure discards early selections.
  if (readerCanInteract()) measure();
  observer.observe(root);
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    unwatch();
  };
}
