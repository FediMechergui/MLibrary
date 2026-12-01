import type { ReaderSettings } from "../types";
import { Capacitor } from "@capacitor/core";
import { readerGestureInsets } from "./reader-fullscreen";
import { canvasBlob } from "./canvas-blob";
type Direction = "next" | "prev";
type Point = { x: number; y: number };
export type PagePreview = (
  direction: Direction,
) => Promise<HTMLCanvasElement | null>;
type Gesture = {
  point: Point;
  start: Point;
  released: boolean;
  cancelled: boolean;
  move?: () => void;
  stop?: () => void;
};
const turning = new WeakSet<HTMLElement>();
export const pageFrame = () =>
  new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  );
export async function capturePage(root: HTMLElement) {
  const { default: snapshot } = await import("html2canvas");
  return snapshot(root, {
    scale: Math.min(1.5, devicePixelRatio || 1),
    width: root.clientWidth,
    height: root.clientHeight,
    logging: false,
    useCORS: true,
    backgroundColor: getComputedStyle(root.closest(".reader") || root)
      .backgroundColor,
    ignoreElements: (el) =>
      el.classList.contains("page-curl-edge") ||
      el.classList.contains("page-turn-overlay"),
  });
}
export function previewStage(root: HTMLElement) {
  const stage = root.cloneNode(false) as HTMLElement;
  stage.removeAttribute("id");
  stage.setAttribute("aria-hidden", "true");
  stage.dataset.pagePreview = "true";
  const style = getComputedStyle(root);
  for (const property of [
    "font-family",
    "font-size",
    "line-height",
    "color",
    "background-color",
    "padding",
    "box-sizing",
  ])
    stage.style.setProperty(property, style.getPropertyValue(property));
  // Keep the hidden rendition separate from the live EPUB iframe, including
  // accessibility, selection and DOM integrations that target the reader.
  if (stage.classList.contains("epub-reader"))
    stage.classList.replace("epub-reader", "epub-page-preview");
  Object.assign(stage.style, {
    position: "fixed",
    left: "-20000px",
    top: "0",
    width: `${root.clientWidth}px`,
    height: `${root.clientHeight}px`,
    maxWidth: "none",
    overflow: "hidden",
    pointerEvents: "none",
  });
  root.closest(".reader")!.append(stage);
  return stage;
}
function mirrored(canvas: HTMLCanvasElement) {
  const result = document.createElement("canvas");
  result.width = canvas.width;
  result.height = canvas.height;
  const ctx = result.getContext("2d")!;
  ctx.translate(result.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(canvas, 0, 0);
  return result;
}
export async function turnPage(
  root: HTMLElement | null,
  settings: ReaderSettings,
  direction: Direction,
  change: () => void | Promise<unknown>,
  rtl = false,
  preview?: PagePreview,
  gesture?: Gesture,
) {
  if (
    !root ||
    settings.mode !== "flip" ||
    !preview ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    if (!gesture?.cancelled) await change();
    return;
  }
  if (turning.has(root)) return;
  turning.add(root);
  let overlay: HTMLDivElement | undefined,
    flip: import("page-flip").PageFlip | undefined;
  const canvases = new Set<HTMLCanvasElement>(),
    urls: string[] = [];
  let disposed = false;
  const keep = (canvas: HTMLCanvasElement | null) => {
    if (canvas) {
      if (disposed) canvas.width = canvas.height = 0;
      else canvases.add(canvas);
    }
    return canvas;
  };
  let committed = false;
  const commit = async () => {
    committed = true;
    await change();
  };
  try {
    const [beforeRaw, afterRaw, { PageFlip }] = await Promise.all([
      capturePage(root).then((canvas) => keep(canvas)!),
      preview(direction).then(keep),
      import("page-flip"),
    ]);
    if (!root.isConnected || !afterRaw || gesture?.cancelled) return;
    const bounds = root.getBoundingClientRect(),
      width = Math.round(bounds.width),
      height = Math.round(bounds.height);
    if (width < 100 || height < 100) {
      if (!gesture) await commit();
      return;
    }
    const before = rtl ? keep(mirrored(beforeRaw))! : beforeRaw,
      after = rtl ? keep(mirrored(afterRaw))! : afterRaw;
    const images = await Promise.all(
      (direction === "next" ? [before, after] : [after, before]).map(
        async (canvas) => {
          const url = URL.createObjectURL(await canvasBlob(canvas));
          if (disposed) URL.revokeObjectURL(url);
          else urls.push(url);
          return url;
        },
      ),
    );
    await Promise.all(
      images.map(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
      }),
    );
    if (!root.isConnected || gesture?.cancelled) return;
    overlay = document.createElement("div");
    overlay.className = "page-turn-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.dataset.phase = "preparing";
    Object.assign(overlay.style, {
      left: `${bounds.left}px`,
      top: `${bounds.top}px`,
      width: `${width}px`,
      height: `${height}px`,
      transform: rtl ? "scaleX(-1)" : "none",
    });
    Object.assign(before.style, {
      width: "100%",
      height: "100%",
      position: "absolute",
      inset: "0",
    });
    overlay.append(before);
    document.body.append(overlay);
    const host = document.createElement("div");
    Object.assign(host.style, { width: "100%", height: "100%" });
    overlay.append(host);
    flip = new PageFlip(host, {
      width,
      height,
      size: "fixed",
      startPage: direction === "next" ? 0 : 1,
      usePortrait: true,
      autoSize: false,
      drawShadow: true,
      maxShadowOpacity: 0.32,
      flippingTime: 550,
      useMouseEvents: false,
      mobileScrollSupport: false,
      showPageCorners: false,
      disableFlipByClick: false,
    });
    const changed = await new Promise<boolean>((resolve) => {
      let initialized = false,
        moved = false,
        completed = false,
        settled = false,
        timeout: ReturnType<typeof setTimeout> | undefined;
      const settle = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(completed);
      };
      const point = (p: Point) => ({
        x: rtl ? width - (p.x - bounds.left) : p.x - bounds.left,
        y: Math.max(2, Math.min(height - 2, p.y - bounds.top)),
      });
      const stop = () => {
        if (settled || !gesture) return;
        overlay!.dataset.phase = "settling";
        const start = point(gesture.start),
          from = point(gesture.point);
        const distance =
          direction === "next" ? start.x - from.x : from.x - start.x;
        const commit = !gesture.cancelled && distance > width * 0.32;
        const to = {
          x: commit
            ? direction === "next"
              ? -width
              : 2 * width
            : direction === "next"
              ? width - 1
              : 1,
          y: from.y,
        };
        const began = performance.now();
        const animate = (now: number) => {
          if (settled) return;
          const t = Math.min(1, (now - began) / 220),
            ease = 1 - Math.pow(1 - t, 3);
          flip!.userMove({ x: from.x + (to.x - from.x) * ease, y: to.y }, true);
          if (t < 1) requestAnimationFrame(animate);
          else {
            flip!.userStop(to);
            timeout = setTimeout(settle, 1300);
          }
        };
        requestAnimationFrame(animate);
      };
      flip!.on("flip", (e) => {
        if (initialized && Number(e.data) === (direction === "next" ? 1 : 0))
          completed = true;
      });
      flip!.on("changeState", (e) => {
        if (e.data !== "read") moved = true;
        else if (moved) settle();
      });
      flip!.on("init", () => {
        initialized = true;
        // Older Android WebViews need a frame to paint the decoded page images.
        void pageFrame().then(() => before.remove());
        if (gesture) {
          overlay!.dataset.phase = "dragging";
          const start = point(gesture.start);
          start.x = direction === "next" ? width - 2 : 2;
          flip!.startUserTouch(start);
          flip!.userMove(
            { x: start.x + (direction === "next" ? -6 : 6), y: start.y },
            true,
          );
          gesture.move = () => flip?.userMove(point(gesture.point), true);
          gesture.stop = stop;
          gesture.move();
          if (gesture.released) stop();
        } else {
          overlay!.dataset.phase = "settling";
          timeout = setTimeout(settle, 2500);
          direction === "next" ? flip!.flipNext() : flip!.flipPrev();
        }
      });
      flip!.loadFromImages(images);
    });
    // Commit only completed folds; cancellation never touches reading progress.
    if (changed && root.isConnected) {
      await commit();
      await pageFrame();
    }
  } catch {
    if (!gesture && !committed && root.isConnected) await commit();
  } finally {
    disposed = true;
    if (gesture) {
      gesture.move = undefined;
      gesture.stop = undefined;
    }
    flip?.destroy();
    overlay?.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
    canvases.forEach((canvas) => {
      canvas.width = canvas.height = 0;
    });
    turning.delete(root);
  }
}
export function installPageGestures(
  root: HTMLElement | null,
  settings: ReaderSettings,
  rtl: boolean,
  preview: PagePreview,
  commit: (direction: Direction) => void | Promise<unknown>,
  allowed: (direction: Direction) => boolean,
) {
  if (!root || settings.mode !== "flip") return () => {};
  const edges: HTMLDivElement[] = [];
  const native = Capacitor.isNativePlatform();
  let insets = native ? { left: 24, right: 24 } : { left: 0, right: 0 };
  const placeEdges = () => {
    const bounds = root.getBoundingClientRect();
    for (const edge of edges) {
      const right = (edge.dataset.direction === "next") !== rtl;
      const offset = right
        ? Math.max(
            0,
            insets.right + (native ? 6 : 0) - (innerWidth - bounds.right),
          )
        : Math.max(0, insets.left + (native ? 6 : 0) - bounds.left);
      edge.style[right ? "right" : "left"] = `${offset}px`;
    }
  };
  let active: Gesture | undefined;
  for (const direction of ["prev", "next"] as const) {
    const edge = document.createElement("div");
    edge.className = "page-curl-edge";
    edge.dataset.direction = direction;
    edge.dataset.native = String(native);
    edge.setAttribute("aria-hidden", "true");
    root.append(edge);
    edges.push(edge);
    edge.onpointerdown = (e) => {
      if (
        !allowed(direction) ||
        turning.has(root) ||
        window.getSelection()?.toString() ||
        e.button !== 0
      )
        return;
      e.preventDefault();
      edge.setPointerCapture(e.pointerId);
      const gesture: Gesture = {
        point: { x: e.clientX, y: e.clientY },
        start: { x: e.clientX, y: e.clientY },
        released: false,
        cancelled: false,
      };
      active = gesture;
      void turnPage(
        root,
        settings,
        direction,
        () => commit(direction),
        rtl,
        preview,
        gesture,
      );
    };
    edge.onpointermove = (e) => {
      if (active && !active.released) {
        active.point = { x: e.clientX, y: e.clientY };
        active.move?.();
      }
    };
    edge.onpointerup = (e) => {
      if (active && !active.released) {
        active.point = { x: e.clientX, y: e.clientY };
        active.released = true;
        active.stop?.();
      }
    };
    edge.onpointercancel = () => {
      if (active) {
        active.cancelled = true;
        active.released = true;
        active.stop?.();
      }
    };
  }
  placeEdges();
  void readerGestureInsets().then((value) => {
    insets = value;
    if (root.isConnected) placeEdges();
  });
  const resize = new ResizeObserver(placeEdges);
  resize.observe(root);
  return () => {
    resize.disconnect();
    if (active && !active.released) {
      active.cancelled = true;
      active.released = true;
      active.stop?.();
    }
    edges.forEach((e) => e.remove());
  };
}
export async function waitForPage(
  ready: () => boolean,
  root: HTMLElement | null,
) {
  const deadline = Date.now() + 10000;
  while (!ready() && root?.isConnected && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 30));
}
