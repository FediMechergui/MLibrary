import { canvasBlob } from "./canvas-blob";

type Direction = "next" | "prev";
type Picture = {
  url: string;
  image: HTMLImageElement;
  users: number;
  retired: boolean;
};
type Lease = { before: Picture; after: Picture; release: () => void };
const prepared = new WeakMap<
  HTMLElement,
  { take: (direction: Direction) => Lease | undefined }
>();

// Only one screenshot job runs at a time, including obsolete readers still finishing.
const jobs: {
  run: () => Promise<void>;
  signal: AbortSignal;
  cancel: () => void;
}[] = [];
let running = false;
function pump() {
  if (running) return;
  const job = jobs.shift();
  if (!job) return;
  job.signal.removeEventListener("abort", job.cancel);
  running = true;
  void job
    .run()
    .catch(() => {})
    .finally(() => {
      running = false;
      pump();
    });
}
function enqueue(run: () => Promise<void>, signal: AbortSignal) {
  if (signal.aborted) return;
  const job = {
    run,
    signal,
    cancel: () => {
      const index = jobs.indexOf(job);
      if (index >= 0) jobs.splice(index, 1);
    },
  };
  signal.addEventListener("abort", job.cancel, { once: true });
  jobs.push(job);
  pump();
}
function release(picture: Picture) {
  if (picture.retired && picture.users === 0) {
    URL.revokeObjectURL(picture.url);
    picture.image.removeAttribute("src");
  }
}
async function pictureOf(
  canvas: HTMLCanvasElement,
  rtl: boolean,
  signal: AbortSignal,
): Promise<Picture> {
  let imageCanvas = canvas;
  let url = "";
  try {
    signal.throwIfAborted();
    if (rtl) {
      imageCanvas = document.createElement("canvas");
      imageCanvas.width = canvas.width;
      imageCanvas.height = canvas.height;
      const context = imageCanvas.getContext("2d")!;
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
      context.drawImage(canvas, 0, 0);
    }
    const blob = await canvasBlob(imageCanvas);
    signal.throwIfAborted();
    url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    return { url, image, users: 0, retired: false };
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
    if (imageCanvas !== canvas) imageCanvas.width = imageCanvas.height = 0;
  }
}

export const takePreparedTurn = (root: HTMLElement, direction: Direction) =>
  prepared.get(root)?.take(direction);

/** At most the current page and its two neighbours; invalidate instead of showing stale text. */
export function preparePageTurns(
  root: HTMLElement,
  capture: (
    direction: Direction | "current",
    signal: AbortSignal,
  ) => Promise<HTMLCanvasElement | null>,
  allowed: (direction: Direction) => boolean,
  rtl: boolean,
) {
  let controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let disposed = false;
  let dimensions = "";
  const pictures = new Map<Direction | "current", Picture>();
  const size = () => `${root.clientWidth}:${root.clientHeight}`;
  const clear = () => {
    for (const picture of pictures.values()) {
      picture.retired = true;
      release(picture);
    }
    pictures.clear();
    root.dataset.curlReady = "";
  };
  const invalidate = () => {
    controller.abort();
    clearTimeout(timer);
    clear();
    if (disposed || document.hidden || !root.isConnected) return;
    controller = new AbortController();
    const signal = controller.signal;
    dimensions = size();
    timer = setTimeout(
      () =>
        enqueue(async () => {
          await import("page-flip");
          for (const direction of ["current", "next", "prev"] as const) {
            if (signal.aborted || !root.isConnected) return;
            if (direction !== "current" && !allowed(direction)) continue;
            try {
              const canvas = await capture(direction, signal);
              if (!canvas) continue;
              const picture = await pictureOf(canvas, rtl, signal);
              if (signal.aborted) {
                picture.retired = true;
                release(picture);
                return;
              }
              pictures.set(direction, picture);
            } catch {
              if (direction === "current" || signal.aborted) return;
            }
          }
          if (!signal.aborted && pictures.has("current"))
            root.dataset.curlReady = ["next", "prev"]
              .filter((direction) => pictures.has(direction as Direction))
              .join(" ");
        }, signal),
      140,
    );
  };
  const manager = {
    take(direction: Direction): Lease | undefined {
      if (dimensions !== size()) {
        invalidate();
        return;
      }
      // Do not compete with unfinished preparation when the user starts turning.
      if (!root.dataset.curlReady?.split(" ").includes(direction)) return;
      const before = pictures.get("current"),
        after = pictures.get(direction);
      if (!before || !after) return;
      controller.abort();
      before.users++;
      after.users++;
      let released = false;
      return {
        before,
        after,
        release: () => {
          if (released) return;
          released = true;
          before.users--;
          after.users--;
          release(before);
          release(after);
        },
      };
    },
  };
  prepared.set(root, manager);
  const changes = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          !(
            record.target instanceof Element
              ? record.target
              : record.target.parentElement
          )?.closest(".page-curl-edge"),
      )
    )
      invalidate();
  });
  changes.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "class",
      "style",
      "src",
      "width",
      "height",
      "data-render-source",
    ],
  });
  const palette = new MutationObserver(invalidate);
  palette.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-palette"],
  });
  const resize = new ResizeObserver(() => {
    if (size() !== dimensions) invalidate();
  });
  resize.observe(root);
  root.addEventListener("load", invalidate, true);
  root.addEventListener("scroll", invalidate, { passive: true });
  document.addEventListener("visibilitychange", invalidate);
  invalidate();
  return () => {
    disposed = true;
    controller.abort();
    clearTimeout(timer);
    changes.disconnect();
    palette.disconnect();
    resize.disconnect();
    root.removeEventListener("load", invalidate, true);
    root.removeEventListener("scroll", invalidate);
    document.removeEventListener("visibilitychange", invalidate);
    clear();
    delete root.dataset.curlReady;
    if (prepared.get(root) === manager) prepared.delete(root);
  };
}
