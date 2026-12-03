import type { ReaderSettings } from "../types";
import { Capacitor } from "@capacitor/core";
import { readerGestureInsets } from "./reader-fullscreen";
import { preparePageTurns, takePreparedTurn } from "./page-turn-previews";
import {
  readerCanInteract,
  readerActivityEpoch,
  watchReaderActivity,
} from "./reader-activity";
type Direction = "next" | "prev";
type Point = { x: number; y: number };
export type PagePreview = (
  direction: Direction,
  signal?: AbortSignal,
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
export async function capturePage(root: HTMLElement, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { default: snapshot } = await import("html2canvas");
  signal?.throwIfAborted();
  // The curl renderer paints at CSS resolution; keep full-quality pixels in the live reader.
  const scale = Math.min(
    1,
    Math.sqrt(1_000_000 / Math.max(1, root.clientWidth * root.clientHeight)),
  );
  const backgroundColor = getComputedStyle(
    root.closest(".reader") || root,
  ).backgroundColor;
  const frames = Array.from(root.querySelectorAll("iframe"));
  const frameImages = new Map<
    number,
    {
      canvas: HTMLCanvasElement;
      left: number;
      top: number;
      width: number;
      height: number;
      styles: [string, string][];
    }
  >();
  try {
    // epub.js writes into sandboxed iframes. Cloning the iframe alone loses its
    // document; capture only its visible columns, never a chapter-wide bitmap.
    const bounds = root.getBoundingClientRect();
    for (const [index, frame] of frames.entries()) {
      signal?.throwIfAborted();
      const box = frame.getBoundingClientRect();
      const left = Math.max(bounds.left, box.left),
        top = Math.max(bounds.top, box.top),
        width = Math.min(bounds.right, box.right) - left,
        height = Math.min(bounds.bottom, box.bottom) - top;
      if (width <= 0 || height <= 0) continue;
      const doc = frame.contentDocument;
      if (!doc?.body) throw new Error("Page frame is not ready");
      const css = getComputedStyle(frame);
      const styles: [string, string][] = Array.from(css, (property) => [
        property,
        css.getPropertyValue(property),
      ]);
      const canvas = await snapshot(doc.documentElement, {
        scale,
        width,
        height,
        x: left - box.left,
        y: top - box.top,
        logging: false,
        useCORS: true,
        imageTimeout: 1500,
        backgroundColor,
        ignoreElements: (el) =>
          el.tagName === "IFRAME" ||
          (el.tagName === "IMG" && !(el as HTMLImageElement).complete),
      });
      frameImages.set(index, {
        canvas,
        left: left - box.left,
        top: top - box.top,
        width,
        height,
        styles,
      });
    }
    signal?.throwIfAborted();
    return await snapshot(root, {
      scale,
      width: root.clientWidth,
      height: root.clientHeight,
      logging: false,
      useCORS: true,
      imageTimeout: 1500,
      backgroundColor,
      onclone: (_doc, clonedRoot) => {
        clonedRoot.querySelectorAll("iframe").forEach((frame, index) => {
          const picture = frameImages.get(index);
          const container = frame.ownerDocument.createElement("div");
          if (picture) {
            for (const [property, value] of picture.styles)
              container.style.setProperty(property, value);
            // An iframe is a replaced element: an ordinary inline div would
            // collapse despite the copied width/height, hiding its canvas.
            if (container.style.display === "inline")
              container.style.display = "inline-block";
            if (container.style.position === "static")
              container.style.position = "relative";
            const canvas = frame.ownerDocument.createElement("canvas");
            canvas.width = picture.canvas.width;
            canvas.height = picture.canvas.height;
            canvas.getContext("2d")!.drawImage(picture.canvas, 0, 0);
            Object.assign(canvas.style, {
              position: "absolute",
              left: `${picture.left}px`,
              top: `${picture.top}px`,
              width: `${picture.width}px`,
              height: `${picture.height}px`,
            });
            container.append(canvas);
          }
          frame.replaceWith(container);
        });
      },
      ignoreElements: (el) =>
        el.classList.contains("page-curl-edge") ||
        el.classList.contains("page-turn-overlay") ||
        (el.tagName === "IMG" && !(el as HTMLImageElement).complete) ||
        // html2canvas otherwise clones the whole app, including unrelated reader views.
        (el.ownerDocument === root.ownerDocument &&
          root.ownerDocument.body.contains(el) &&
          !el.contains(root) &&
          !root.contains(el)),
    });
  } finally {
    for (const { canvas } of frameImages.values())
      canvas.width = canvas.height = 0;
  }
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
export async function turnPage(
  root: HTMLElement | null,
  settings: ReaderSettings,
  direction: Direction,
  change: () => void | Promise<unknown>,
  rtl = false,
  preview?: PagePreview,
  gesture?: Gesture,
) {
  const started = readerActivityEpoch();
  if (!readerCanInteract(started)) return;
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
  const prepared = takePreparedTurn(root, direction);
  // A cold preview must never hold a page-navigation intent hostage.
  if (!prepared) {
    turning.add(root);
    if (!gesture) {
      try {
        await change();
      } finally {
        turning.delete(root);
      }
    } else {
      const stop = async () => {
        if (!gesture.released) return;
        gesture.stop = undefined;
        const delta = (gesture.point.x - gesture.start.x) * (rtl ? -1 : 1);
        try {
          if (
            !gesture.cancelled &&
            readerCanInteract(started) &&
            root.isConnected &&
            (direction === "next" ? -delta : delta) > root.clientWidth * 0.32
          )
            await change();
        } finally {
          turning.delete(root);
        }
      };
      gesture.stop = () => {
        void stop();
      };
      if (gesture.released) await stop();
    }
    return;
  }
  turning.add(root);
  let overlay: HTMLDivElement | undefined,
    flip: import("page-flip").PageFlip | undefined;
  let committed = false;
  const commit = async () => {
    if (!readerCanInteract(started) || gesture?.cancelled) return;
    committed = true;
    await change();
  };
  try {
    const { PageFlip } = await import("page-flip");
    if (!root.isConnected || gesture?.cancelled || !readerCanInteract(started))
      return;
    const bounds = root.getBoundingClientRect(),
      width = Math.round(bounds.width),
      height = Math.round(bounds.height);
    if (width < 100 || height < 100) {
      if (!gesture) await commit();
      return;
    }
    const before = prepared.before.image;
    const images = (
      direction === "next"
        ? [prepared.before, prepared.after]
        : [prepared.after, prepared.before]
    ).map((picture) => picture.url);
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
      flippingTime: 380,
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
        unwatch();
        resolve(completed);
      };
      const unwatch = watchReaderActivity((active) => {
        if (!active) settle();
      });
      if (!readerCanInteract(started)) {
        settle();
        return;
      }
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
            timeout = setTimeout(settle, 900);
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
          timeout = setTimeout(settle, 1100);
          direction === "next" ? flip!.flipNext() : flip!.flipPrev();
        }
      });
      flip!.loadFromImages(images);
    });
    // Commit only completed folds; cancellation never touches reading progress.
    if ((changed || !gesture) && root.isConnected) {
      await commit();
      await pageFrame();
    }
  } catch {
    if (!gesture && !committed && root.isConnected) await commit();
  } finally {
    if (gesture) {
      gesture.move = undefined;
      gesture.stop = undefined;
    }
    flip?.destroy();
    overlay?.remove();
    prepared.before.image.remove();
    prepared.release();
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
  if (
    !root ||
    settings.mode !== "flip" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return () => {};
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
  const cancel = () => {
    if (active) {
      active.cancelled = true;
      active.released = true;
      active.stop?.();
      active = undefined;
    }
  };
  const unwatch = watchReaderActivity((focused) => {
    if (!focused) cancel();
  });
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
        !readerCanInteract() ||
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
    edge.onpointercancel = cancel;
    edge.onlostpointercapture = () => {
      if (active && !active.released) cancel();
    };
  }
  placeEdges();
  void readerGestureInsets().then((value) => {
    insets = value;
    if (root.isConnected) placeEdges();
  });
  const resize = new ResizeObserver(placeEdges);
  resize.observe(root);
  const disposePreviews = preparePageTurns(
    root,
    (direction, signal) =>
      direction === "current"
        ? capturePage(root, signal)
        : preview(direction, signal),
    allowed,
    rtl,
  );
  return () => {
    disposePreviews();
    resize.disconnect();
    unwatch();
    if (active && !active.released) cancel();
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
