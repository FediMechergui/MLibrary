import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { ReaderWindow, type ComfortState } from "./reader-fullscreen";
export function useReaderComfort(brightness = -1) {
  const native = Capacitor.isNativePlatform();
  const [status, setStatus] = useState<ComfortState>({
    permission: false,
    enabled: false,
    active: false,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!native) return;
    let active = true;
    const changed = (value: ComfortState) => {
      if (active) setStatus(value);
    };
    void ReaderWindow.getComfortState()
      .then(changed)
      .catch(() => {});
    const listener = ReaderWindow.addListener("comfortChanged", changed);
    return () => {
      active = false;
      void listener.then((handle) => handle.remove()).catch(() => {});
      void ReaderWindow.endReading().catch(() => {});
    };
  }, [native]);
  useEffect(() => {
    if (!native) return;
    const timer = setTimeout(() => {
      void ReaderWindow.setBrightness({
        value:
          brightness < 0 ? -1 : Math.max(10, Math.min(100, brightness)) / 100,
      }).catch(() => setFailed(true));
    }, 60);
    return () => clearTimeout(timer);
  }, [brightness, native]);
  const toggle = async () => {
    if (!native || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (!status.permission) await ReaderWindow.requestDndAccess();
      else
        setStatus(
          await ReaderWindow.setDoNotDisturb({ enabled: !status.enabled }),
        );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { native, status, busy, failed, toggle };
}
