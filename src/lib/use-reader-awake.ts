import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { ReaderWindow } from "./reader-fullscreen";
import { readerCanInteract, watchReaderActivity } from "./reader-activity";

export function useReaderAwake(enabled = true) {
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void ReaderWindow.setKeepAwake({ enabled }).catch(() => {});
      return () => {
        void ReaderWindow.setKeepAwake({ enabled: false }).catch(() => {});
      };
    }
    if (!enabled || !navigator.wakeLock) return;
    let disposed = false,
      pending = false;
    let lock: WakeLockSentinel | undefined;
    const refresh = async () => {
      if (!readerCanInteract()) {
        const previous = lock;
        lock = undefined;
        await previous?.release().catch(() => {});
      } else if (!disposed && !lock && !pending) {
        pending = true;
        try {
          const acquired = await navigator.wakeLock.request("screen");
          if (disposed || !readerCanInteract()) await acquired.release();
          else {
            lock = acquired;
            acquired.addEventListener("release", () => {
              if (lock === acquired) lock = undefined;
            });
          }
        } catch {
          /* Browser policy or battery saving may deny the request. */
        } finally {
          pending = false;
        }
      }
    };
    const unwatch = watchReaderActivity(() => {
      void refresh();
    });
    void refresh();
    return () => {
      disposed = true;
      unwatch();
      void lock?.release().catch(() => {});
    };
  }, [enabled]);
}
