import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { createBookFileCache } from "../server/book-file-cache.mjs";
import { getReaderFileChunk } from "../server/reading.mjs";

test("PDF hashing preserves existing IDs while reading only bounded slices", async () => {
  const compiled = await build({
    entryPoints: ["src/lib/file-hash.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    define: { "process.versions.node": "false" },
  });
  const { hashBookFile } = await import(
    `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
  );
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 19, 123);
  const file = new Blob([bytes]);
  file.arrayBuffer = () => {
    throw new Error("Whole-file allocation");
  };
  const slice = file.slice.bind(file);
  let largest = 0;
  file.slice = (start, end) => {
    largest = Math.max(largest, end - start);
    return slice(start, end);
  };
  assert.equal(
    await hashBookFile(file),
    createHash("sha256").update(bytes).digest("hex"),
  );
  assert.equal(largest, 1024 * 1024);
  await assert.rejects(hashBookFile(file, AbortSignal.abort()), {
    name: "AbortError",
  });
});

test("whole-file publisher cache streams a book over 50 MiB and reuses exact ranges", async () => {
  const cache = createBookFileCache();
  const size = 52 * 1024 * 1024 + 13;
  let downloads = 0,
    sent = 0;
  const fetchFile = async () => {
    downloads++;
    return {
      format: "pdf",
      response: new Response(
        new ReadableStream({
          pull(controller) {
            if (sent === size) return controller.close();
            const bytes = Buffer.alloc(Math.min(65536, size - sent), 65);
            if (!sent) bytes.write("%PDF-");
            sent += bytes.length;
            controller.enqueue(bytes);
          },
        }),
        { headers: { "Content-Length": String(size) } },
      ),
    };
  };
  try {
    const [first, last] = await Promise.all([
      cache.range("large", 0, 1023, fetchFile),
      cache.range("large", size - 13, size - 1, fetchFile),
    ]);
    assert.equal(first.size, size);
    assert.equal(first.bytes.subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(last.bytes, Buffer.alloc(13, 65));
    assert.equal(downloads, 1);
    assert.equal(
      (await cache.cachedRange("large", 1024, 2047)).bytes.length,
      1024,
    );
  } finally {
    await cache.clear();
  }
});

test("failed and mismatched publisher files never become cached books", async () => {
  const cache = createBookFileCache();
  try {
    for (const [key, options, pattern] of [
      [
        "truncated",
        { size: 80, response: new Response("%PDF-short") },
        /Incomplete/,
      ],
      [
        "html",
        { response: new Response("<html>Challenge</html>") },
        /valid book/,
      ],
      [
        "digest",
        { md5: "0".repeat(32), response: new Response("%PDF-short") },
        /does not match/,
      ],
    ]) {
      await assert.rejects(
        cache.range(key, 0, 4, async () => ({ format: "pdf", ...options })),
        pattern,
      );
      assert.equal(await cache.cachedRange(key, 0, 4), null);
    }
    assert.equal(
      (
        await cache.range("truncated", 0, 4, async () => ({
          format: "pdf",
          response: new Response("%PDF-fixed"),
        }))
      ).bytes.toString(),
      "%PDF-",
    );
  } finally {
    await cache.clear();
  }
});

test("archive ranges accept multi-gigabyte files without downloading the full book", async (t) => {
  const size = 3 * 1024 * 1024 * 1024 + 10;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).includes("/metadata/"))
      return Response.json({
        metadata: { title: "Large original scan", rights: "Public Domain" },
        files: [{ name: "scan.pdf", format: "Text PDF", size: String(size) }],
      });
    assert.equal(options.headers.Range, `bytes=${size - 10}-${size - 1}`);
    return new Response(Buffer.alloc(10, 65), {
      status: 206,
      headers: { "Content-Range": `bytes ${size - 10}-${size - 1}/${size}` },
    });
  });
  const result = await getReaderFileChunk(
    "large-range-original",
    "scan.pdf",
    size - 10,
    size - 1,
  );
  assert.equal(result.size, size);
  assert.equal(result.bytes.length, 10);
});

test("active range requests extend cache retention without rejecting a file larger than its retention budget", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const cache = createBookFileCache({ ttl: 100, retainedBytes: 1 });
  try {
    await cache.range("active", 0, 4, async () => ({
      format: "pdf",
      response: new Response("%PDF-original"),
    }));
    t.mock.timers.tick(75);
    assert.equal(
      (await cache.cachedRange("active", 0, 4)).bytes.toString(),
      "%PDF-",
    );
    t.mock.timers.tick(75);
    assert.equal(
      (await cache.cachedRange("active", 5, 12)).bytes.toString(),
      "original",
    );
    t.mock.timers.tick(101);
    assert.equal(await cache.cachedRange("active", 0, 4), null);
  } finally {
    await cache.clear();
  }
});
