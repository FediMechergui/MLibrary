import { useEffect, useRef } from "react";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
export type ComfortState = {
  permission: boolean;
  enabled: boolean;
  active: boolean;
};
export const ReaderWindow = registerPlugin<{
  setFullscreen(options: { enabled: boolean }): Promise<void>;
  gestureInsets(): Promise<{ left: number; right: number }>;
  getComfortState(): Promise<ComfortState>;
  requestDndAccess(): Promise<void>;
  setDoNotDisturb(options: { enabled: boolean }): Promise<ComfortState>;
  setBrightness(options: { value: number }): Promise<void>;
  setKeepAwake(options: { enabled: boolean }): Promise<void>;
  endReading(): Promise<void>;
  addListener(
    event: "comfortChanged",
    listener: (state: ComfortState) => void,
  ): Promise<PluginListenerHandle>;
}>("ReaderWindow");
export async function readerGestureInsets() {
  if (!Capacitor.isNativePlatform()) return { left: 0, right: 0 };
  const value = await ReaderWindow.gestureInsets().catch(() => null);
  return value && Number.isFinite(value.left) && Number.isFinite(value.right)
    ? { left: Math.max(0, value.left), right: Math.max(0, value.right) }
    : { left: 24, right: 24 };
}
export async function setReaderFullscreen(enabled: boolean) {
  if (Capacitor.isNativePlatform())
    return ReaderWindow.setFullscreen({ enabled });
  if (
    enabled &&
    !document.fullscreenElement &&
    document.documentElement.requestFullscreen
  )
    await document.documentElement.requestFullscreen();
  else if (!enabled && document.fullscreenElement)
    await document.exitFullscreen();
}
export function useReaderFullscreen(active: boolean, onExit: () => void) {
  const exit = useRef(onExit);
  exit.current = onExit;
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      void setReaderFullscreen(active).catch(() => {});
    else if (!active) void setReaderFullscreen(false).catch(() => {});
    const changed = () => {
      if (!document.fullscreenElement) exit.current();
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, [active]);
  useEffect(
    () => () => {
      void setReaderFullscreen(false).catch(() => {});
    },
    [],
  );
}
