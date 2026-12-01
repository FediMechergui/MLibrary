/** Fetch at most two ranges concurrently; keep file order and cancel siblings on failure. */
export async function remainingRanges(
  first: { bytes: Uint8Array<ArrayBuffer>; size: number },
  fetchRange: (
    start: number,
    end: number,
    signal: AbortSignal,
  ) => Promise<{ bytes: Uint8Array<ArrayBuffer>; size: number }>,
  options: {
    signal?: AbortSignal;
    concurrency?: number;
    onProgress?: (received: number) => void;
  } = {},
) {
  const chunkSize = 1024 * 1024,
    parts: Blob[] = [new Blob([first.bytes])],
    controller = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  let next = first.bytes.length,
    received = first.bytes.length;
  const jobs = Array.from(
    { length: Math.min(2, options.concurrency || 2) },
    async () => {
      while (next < first.size) {
        signal.throwIfAborted();
        const start = next;
        next += chunkSize;
        const index = 1 + Math.floor((start - first.bytes.length) / chunkSize),
          end = Math.min(start + chunkSize, first.size);
        const result = await fetchRange(start, end, signal);
        signal.throwIfAborted();
        if (result.size !== first.size || result.bytes.length !== end - start)
          throw new Error(
            "The source file changed or returned an incomplete range. Please try again.",
          );
        parts[index] = new Blob([result.bytes]);
        received += result.bytes.length;
        options.onProgress?.(received);
      }
    },
  );
  try {
    await Promise.all(jobs);
    signal.throwIfAborted();
    return parts;
  } catch (error) {
    controller.abort();
    await Promise.allSettled(jobs);
    throw error;
  }
}
