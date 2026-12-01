import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
type Rendered = {
  canvas: HTMLCanvasElement;
  viewport: ReturnType<PDFPageProxy["getViewport"]>;
  text: Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
  ratio: number;
  bytes: number;
};
type State = {
  entries: Map<string, Rendered>;
  running: number;
  queue: (() => void)[];
  bytes: number;
  disposed: boolean;
};
const documents = new WeakMap<PDFDocumentProxy, State>();
function stateFor(pdf: PDFDocumentProxy) {
  let state = documents.get(pdf);
  if (!state) {
    state = {
      entries: new Map(),
      running: 0,
      queue: [],
      bytes: 0,
      disposed: false,
    };
    documents.set(pdf, state);
  }
  return state;
}
async function acquire(state: State, signal: AbortSignal) {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      const i = state.queue.indexOf(start);
      if (i >= 0) state.queue.splice(i, 1);
      reject(signal.reason);
    };
    const start = () => {
      signal.removeEventListener("abort", abort);
      state.running++;
      resolve();
    };
    if (state.running < 2) start();
    else {
      state.queue.push(start);
      signal.addEventListener("abort", abort, { once: true });
    }
  });
  return () => {
    state.running--;
    state.queue.shift()?.();
  };
}
export async function renderPdfPage(
  pdf: PDFDocumentProxy,
  page: number,
  width: number,
  height: number,
  fit: boolean,
  zoom: number,
  signal: AbortSignal,
) {
  const state = stateFor(pdf),
    dpr = Math.min(devicePixelRatio || 1, 2);
  const key = [
    page,
    Math.round(width),
    fit ? Math.round(height) : 0,
    fit,
    zoom,
    dpr,
  ].join(":");
  const hit = state.entries.get(key);
  if (hit) {
    signal.throwIfAborted();
    state.entries.delete(key);
    state.entries.set(key, hit);
    return { ...hit, cached: true };
  }
  const release = await acquire(state, signal);
  let canvas: HTMLCanvasElement | undefined;
  try {
    signal.throwIfAborted();
    // A queued request may have been completed by the idle prefetch.
    const warmed = state.entries.get(key);
    if (warmed) {
      state.entries.delete(key);
      state.entries.set(key, warmed);
      return { ...warmed, cached: true };
    }
    const source = await pdf.getPage(page + 1),
      base = source.getViewport({ scale: 1 });
    const viewport = source.getViewport({
      scale:
        zoom *
        Math.min(2, width / base.width, fit ? height / base.height : Infinity),
    });
    const ratio = Math.min(
      dpr,
      Math.sqrt(4_000_000 / (viewport.width * viewport.height)),
    );
    signal.throwIfAborted();
    canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width * ratio);
    canvas.height = Math.ceil(viewport.height * ratio);
    const task = source.render({
      canvas,
      viewport,
      transform: [ratio, 0, 0, ratio, 0, 0],
    });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    let text;
    try {
      await task.promise;
      signal.throwIfAborted();
      text = await source.getTextContent();
      signal.throwIfAborted();
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    const result = {
      canvas,
      viewport,
      ratio,
      text,
      bytes: canvas.width * canvas.height * 4,
    };
    if (!state.disposed) {
      const previous = state.entries.get(key);
      if (previous) {
        state.bytes -= previous.bytes;
        state.entries.delete(key);
        // Another caller may still be copying this bitmap. Let GC reclaim it.
      }
      while (
        state.entries.size &&
        (state.entries.size >= 4 ||
          state.bytes + result.bytes > 24 * 1024 * 1024)
      ) {
        const oldest = state.entries.keys().next().value!,
          old = state.entries.get(oldest)!;
        state.entries.delete(oldest);
        state.bytes -= old.bytes;
        // A resolved caller may still be copying this canvas. Dropping the
        // cache reference lets GC reclaim it after that caller releases it.
      }
      state.entries.set(key, result);
      state.bytes += result.bytes;
    }
    return { ...result, cached: false };
  } catch (error) {
    if (canvas) canvas.width = canvas.height = 0;
    throw error;
  } finally {
    release();
  }
}
export function releasePdfCache(pdf: PDFDocumentProxy) {
  const state = documents.get(pdf);
  if (!state) return;
  state.disposed = true;
  for (const entry of state.entries.values())
    entry.canvas.width = entry.canvas.height = 0;
  state.entries.clear();
  state.bytes = 0;
  documents.delete(pdf);
}
