import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { searchCatalog, validateSearch } from "../server/catalog.mjs";
import { withUpstreamDeadline, upstreamFetch } from "../server/upstream.mjs";
async function module(path) {
  const b = await build({
    entryPoints: [path],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(b.outputFiles[0].text).toString("base64")}`
  );
}
test("a live-search budget cancels a slow provider without retrying or changing download defaults", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    calls++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Deadline did not abort request")),
        1500,
      );
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });
  });
  await assert.rejects(
    withUpstreamDeadline(40, () =>
      upstreamFetch("https://search-budget.example/data", {
        timeoutMs: 2000,
        retries: 1,
      }),
    ),
    (e) => e.name === "TimeoutError",
  );
  assert.equal(calls, 1);
});
const { cachedRequest, clearRequestCache } = await module(
  "src/lib/request-cache.ts",
);
const { remainingRanges } = await module("src/lib/range-download.ts");
test("shared metadata reads survive one consumer cancellation and failed reads remain retryable", async () => {
  clearRequestCache();
  let calls = 0,
    resolve;
  const loader = async (signal) => {
    calls++;
    await new Promise((done) => (resolve = done));
    signal.throwIfAborted();
    return { books: [1] };
  };
  const a = new AbortController(),
    b = new AbortController();
  const first = cachedRequest("shared", loader, a.signal),
    second = cachedRequest("shared", loader, b.signal);
  await Promise.resolve();
  a.abort();
  await assert.rejects(first);
  resolve();
  assert.deepEqual(await second, { books: [1] });
  await cachedRequest("shared", loader);
  assert.equal(calls, 1);
  await assert.rejects(
    cachedRequest("retry", async () => {
      throw Error("offline");
    }),
  );
  assert.equal(await cachedRequest("retry", async () => 42), 42);
});
test("parallel ranges preserve byte order, cap concurrency at two, and count completed bytes", async () => {
  const chunk = 1024 * 1024,
    total = chunk * 4 + 17;
  let running = 0,
    peak = 0;
  const progress = [];
  const parts = await remainingRanges(
    { bytes: new Uint8Array(chunk).fill(0), size: total },
    async (start, end) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, start === chunk ? 20 : 2));
      running--;
      return {
        bytes: new Uint8Array(end - start).fill(start / chunk),
        size: total,
      };
    },
    { onProgress: (n) => progress.push(n) },
  );
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  assert.equal(peak, 2);
  assert.equal(bytes.length, total);
  for (let i = 0; i < 5; i++) assert.equal(bytes[i * chunk], i);
  assert.equal(progress.at(-1), total);
  assert.ok(progress.every((n, i) => !i || n > progress[i - 1]));
});
test("a broken range cancels siblings and never produces a partial file", async () => {
  let cancelled = false;
  await assert.rejects(
    remainingRanges(
      { bytes: new Uint8Array(1024 * 1024), size: 4 * 1024 * 1024 },
      async (start, end, signal) => {
        if (start === 1024 * 1024) return { bytes: new Uint8Array(1), size: 1 };
        return new Promise((resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => {
              cancelled = true;
              reject(signal.reason);
            },
            { once: true },
          ),
        );
      },
    ),
    /changed|incomplete/,
  );
  assert.equal(cancelled, true);
});
test("indexed search never waits for live providers and keeps source selection validation", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("Live provider must not be called");
  });
  const result = await searchCatalog(
    validateSearch(
      new URLSearchParams("q=Austen&source=all&language=en&lane=indexed"),
    ),
  );
  assert.ok(result.books.some((b) => b.source === "gutenberg"));
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  if (result.index)
    assert.ok(
      result.sources.some((s) => s.source === "openlibrary" && s.count > 0),
    );
  assert.throws(
    () => validateSearch(new URLSearchParams("lane=unknown")),
    /Invalid/,
  );
});
