import { useCallback, useEffect, useRef } from "react";
import type { Progress } from "../types";
import { watchReaderActivity } from "./reader-activity";
import { nativeLibrary } from "./device-library";
/** Keep the reader responsive; persist the final position on close/background. */
export function useBufferedProgress(save: (progress: Progress) => void) {
  const latest = useRef(save);
  latest.current = save;
  const pending = useRef<Progress | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (pending.current) {
      const value = pending.current;
      pending.current = null;
      latest.current(value);
    }
  }, []);
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    const unwatch = watchReaderActivity((active) => {
      if (!active) flush();
    });
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      unwatch();
    };
  }, [flush]);
  return useCallback(
    (progress: Progress) => {
      pending.current = progress;
      // A process kill does not guarantee a pause/visibility event. Submit
      // Android page changes immediately to the native transaction queue.
      if (nativeLibrary) flush();
      else if (!timer.current) timer.current = setTimeout(flush, 350);
    },
    [flush],
  );
}
