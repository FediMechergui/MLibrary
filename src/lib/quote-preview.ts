import type { QuoteDesign, ReadingMark } from "../types";
import { renderQuote } from "./quote-design";
import { canvasBlob } from "./canvas-blob";

// One preview render at a time. Aborted queued work is removed immediately,
// instead of retaining whole quotes/background images behind obsolete renders.
type Job = { run: () => Promise<void>; cancel: () => void };
const queue: Job[] = [];
let running = false;
function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  void job.run().finally(() => {
    running = false;
    pump();
  });
}
export function renderQuotePreview(
  mark: ReadingMark,
  design: QuoteDesign,
  part: number,
  maxWidth: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  return new Promise<{ blob: Blob; total: number }>((resolve, reject) => {
    const job: Job = {
      cancel: () => {
        const index = queue.indexOf(job);
        if (index >= 0) queue.splice(index, 1);
        reject(signal.reason);
      },
      run: async () => {
        let canvas: HTMLCanvasElement | undefined;
        try {
          signal.throwIfAborted();
          const result = await renderQuote(mark, design, part, {
            maxWidth,
            signal,
          });
          canvas = result.canvas;
          signal.throwIfAborted();
          const blob = await canvasBlob(canvas);
          signal.throwIfAborted();
          resolve({ blob, total: result.pages.length });
        } catch (error) {
          reject(error);
        } finally {
          signal.removeEventListener("abort", job.cancel);
          if (canvas) canvas.width = canvas.height = 0;
        }
      },
    };
    signal.addEventListener("abort", job.cancel, { once: true });
    queue.push(job);
    pump();
  });
}
