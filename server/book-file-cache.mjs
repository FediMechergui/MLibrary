import { mkdtemp, open, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

// Whole-file-only publishers are streamed to temporary storage, never buffered
// in server memory. Cache budgets control retention, not accepted book sizes.
async function storeResponse(response, { format, size: expected, md5 } = {}) {
  if (!response.body) throw new Error("Incomplete publisher download");
  const directory = await mkdtemp(join(tmpdir(), "mlibrary-book-"));
  const path = join(directory, "book");
  const dispose = async () => {
    await unlink(path).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    await rmdir(directory).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  };
  let handle;
  try {
    handle = await open(path, "wx");
    const declared = response.headers.get("content-length");
    const length = declared === null ? undefined : Number(declared);
    if (length !== undefined && (!Number.isSafeInteger(length) || length <= 0))
      throw new Error("Invalid publisher file size");
    let size = 0;
    const prefix = Buffer.alloc(5);
    const digest = md5 ? createHash("md5") : undefined;
    for await (const value of response.body) {
      const chunk = Buffer.from(
        value.buffer,
        value.byteOffset,
        value.byteLength,
      );
      if (size < prefix.length)
        chunk.copy(prefix, size, 0, prefix.length - size);
      size += chunk.length;
      if (
        !Number.isSafeInteger(size) ||
        (length && size > length) ||
        (expected && size > expected)
      )
        throw new Error("Incomplete publisher download or mismatched edition");
      digest?.update(chunk);
      for (let offset = 0; offset < chunk.length; ) {
        const { bytesWritten } = await handle.write(
          chunk,
          offset,
          chunk.length - offset,
        );
        if (!bytesWritten)
          throw new Error("The publisher file could not be saved");
        offset += bytesWritten;
      }
    }
    if (!size || (length && size !== length) || (expected && size !== expected))
      throw new Error("Incomplete publisher download");
    if (digest && digest.digest("hex") !== md5)
      throw new Error(
        "Publisher download is incomplete or does not match this edition",
      );
    if (
      format === "pdf"
        ? prefix.toString() !== "%PDF-"
        : prefix.subarray(0, 4).toString("hex") !== "504b0304"
    )
      throw new Error("Publisher did not return a valid book file");
    await handle.close();
    handle = undefined;
    return {
      size,
      dispose,
      async read(start, end) {
        if (start >= size) throw new Error("Invalid reader file range");
        const file = await open(path, "r");
        try {
          const bytes = Buffer.alloc(Math.min(end + 1, size) - start);
          for (let offset = 0; offset < bytes.length; ) {
            const { bytesRead } = await file.read(
              bytes,
              offset,
              bytes.length - offset,
              start + offset,
            );
            if (!bytesRead) throw new Error("Incomplete cached publisher file");
            offset += bytesRead;
          }
          return { bytes, size };
        } finally {
          await file.close();
        }
      },
    };
  } catch (error) {
    await response.body?.cancel().catch(() => {});
    await handle?.close().catch(() => {});
    await dispose().catch(() => {});
    if (error.code === "ENOSPC")
      throw new Error(
        "The download service has insufficient temporary storage. Download this book from its source and import it on your device.",
      );
    throw error;
  }
}

export function createBookFileCache({
  ttl = 180000,
  maxEntries = 4,
  retainedBytes = 96 * 1024 * 1024,
} = {}) {
  const files = new Map(),
    pending = new Map();
  const retire = async (key, entry) => {
    if (files.get(key) === entry) files.delete(key);
    entry.retired = true;
    clearTimeout(entry.timer);
    if (!entry.readers) await entry.dispose();
  };
  const read = async (entry, start, end) => {
    entry.readers++;
    try {
      return await entry.read(start, end);
    } finally {
      entry.readers--;
      if (entry.retired && !entry.readers) await entry.dispose();
    }
  };
  const touch = (key, entry) => {
    entry.until = Date.now() + ttl;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      void retire(key, entry).catch(() => {});
    }, ttl);
    entry.timer.unref?.();
  };
  return {
    async cachedRange(key, start, end) {
      const entry = files.get(key);
      if (!entry) return null;
      if (entry.until <= Date.now()) {
        await retire(key, entry);
        return null;
      }
      touch(key, entry);
      return read(entry, start, end);
    },
    async range(key, start, end, fetchFile) {
      const cached = await this.cachedRange(key, start, end);
      if (cached) return cached;
      let job = pending.get(key);
      if (!job) {
        if (pending.size >= 2)
          throw Object.assign(
            new Error("Publisher download queue is busy. Retry shortly."),
            { status: 429 },
          );
        job = (async () => {
          const { response, ...options } = await fetchFile();
          const entry = {
            ...(await storeResponse(response, options)),
            readers: 0,
            retired: false,
            until: Date.now() + ttl,
          };
          let total = [...files.values()].reduce((n, f) => n + f.size, 0);
          for (const [oldKey, old] of files) {
            if (files.size < maxEntries && total + entry.size <= retainedBytes)
              break;
            total -= old.size;
            await retire(oldKey, old);
          }
          files.set(key, entry);
          touch(key, entry);
          return entry;
        })().finally(() => pending.delete(key));
        pending.set(key, job);
      }
      const entry = await job;
      if (entry.retired) return this.range(key, start, end, fetchFile);
      return read(entry, start, end);
    },
    async clear() {
      await Promise.allSettled([...pending.values()]);
      await Promise.all([...files].map(([key, value]) => retire(key, value)));
    },
  };
}
