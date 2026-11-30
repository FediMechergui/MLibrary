import test from "node:test";
import assert from "node:assert/strict";
import { upstreamFetch, retryAfterMs } from "../server/upstream.mjs";
import { cachedSearch } from "../server/storage.mjs";
import { sourceFromUrl } from "../server/source-policy.mjs";
import { coverOptions, coverOptionsInput } from "../server/covers.mjs";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

test("concurrent searches share one request and partial results retain their warning", async () => {
  let calls = 0;
  const options = { q: "coalescing-update-17", page: 1 };
  const fetcher = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    return {
      sources: [{ source: "gutenberg" }],
      books: [{ id: "one" }],
      errors: [{ source: "archive", message: "offline" }],
    };
  };
  const results = await Promise.all(
    Array.from({ length: 8 }, () => cachedSearch(options, fetcher)),
  );
  assert.equal(calls, 1);
  assert.ok(results.every((r) => r.errors.length === 1));
  assert.equal((await cachedSearch(options, fetcher)).cached, true);
  assert.equal(calls, 1);
});

test("a failed source refresh preserves every existing edition and reports the failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mlibrary-refresh-"));
  try {
    await mkdir(join(dir, "server/data"), { recursive: true });
    const original = {
      cursor: 20,
      records: [
        { id: "fadedpage:old", source: "fadedpage", title: "Keep me" },
        { id: "unglue:old", source: "unglue", title: "Keep me too" },
      ],
      report: { fadedpage: { records: 1 }, unglue: { records: 1 } },
    };
    await writeFile(
      join(dir, "server/data/community.json.gz"),
      gzipSync(JSON.stringify(original)),
    );
    await writeFile(
      join(dir, "mock.mjs"),
      'globalThis.fetch=async()=>new Response("verification",{status:403});',
    );
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        [
          "--import",
          "./mock.mjs",
          fileURLToPath(
            new URL("../scripts/seed-community.mjs", import.meta.url),
          ),
          "--source=fadedpage",
        ],
        { cwd: dir, timeout: 10000 },
      ),
      (e) => e.code === 1,
    );
    const saved = JSON.parse(
      gunzipSync(await readFile(join(dir, "server/data/community.json.gz"))),
    );
    assert.deepEqual(
      saved.records.sort((a, b) => a.id.localeCompare(b.id)),
      original.records,
    );
    assert.equal(saved.cursor, 20);
    assert.equal(saved.report.fadedpage.status, "error");
    assert.match(saved.report.fadedpage.error, /403/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a failed editions lookup preserves valid search covers with a short partial cache", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    return String(url).includes("search.json")
      ? Response.json({
          docs: [
            {
              key: "/works/OL7788W",
              title: "Partial cover example",
              cover_i: 7788,
            },
          ],
        })
      : new Response("maintenance", { status: 503 });
  });
  const data = await coverOptions({
    title: "Partial cover example",
    author: "",
    work: "",
    language: "en",
  });
  assert.equal(data.partial, true);
  assert.equal(data.options[0].id, "7788");
  assert.equal(calls, 2);
});
test("a caller cancellation signal does not remove the upstream timeout", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async (_url, options) =>
      new Promise((_resolve, reject) =>
        options.signal.addEventListener(
          "abort",
          () => reject(options.signal.reason),
          { once: true },
        ),
      ),
  );
  const keepAlive = setTimeout(() => {}, 200);
  try {
    await assert.rejects(
      upstreamFetch("https://deadline.example/test", {
        timeoutMs: 25,
        retries: 0,
        signal: new AbortController().signal,
      }),
      { name: "TimeoutError" },
    );
  } finally {
    clearTimeout(keepAlive);
  }
});
test("transient 503 retries once, while access denial is never retried", async (t) => {
  let calls = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("response", { status: ++calls === 1 ? 503 : 200 }),
  );
  assert.equal(
    (await upstreamFetch("https://retry.example/test", { retries: 1 })).status,
    200,
  );
  assert.equal(calls, 2);
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("verification", { status: 403 });
  });
  assert.equal(
    (await upstreamFetch("https://denied.example/test", { retries: 1 })).status,
    403,
  );
  assert.equal(calls, 3);
});
test("rate limits stop repeat requests and accept numeric or HTTP-date Retry-After", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("slow down", {
      status: 429,
      headers: { "retry-after": "45" },
    });
  });
  await upstreamFetch("https://throttled.example/test", { retries: 1 });
  await assert.rejects(
    upstreamFetch("https://throttled.example/test"),
    (e) => e.status === 429 && e.retryAfter > 0,
  );
  assert.equal(calls, 1);
  assert.equal(retryAfterMs("45"), 45000);
  assert.equal(retryAfterMs(new Date(60000).toUTCString(), 0), 60000);
  assert.equal(sourceFromUrl("https://evil-gutenberg.org/"), "directory");
  assert.equal(sourceFromUrl("https://files.unglue.it/test"), "unglue");
});
test("cover choices use edition cover IDs, deduplicate and cache matching results", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(String(url));
    return Response.json(
      String(url).includes("search.json")
        ? {
            docs: [
              { key: "/works/OL1717W", title: "The Test Book", cover_i: 17 },
              {
                key: "/works/OL999W",
                title: "Unrelated anthology",
                cover_i: 99,
              },
            ],
          }
        : {
            entries: [
              {
                key: "/books/OL22M",
                title: "The Test Book",
                covers: [17, 18, -1],
              },
              { key: "/books/OL23M", title: "The Test Book", covers: [19] },
            ],
          },
    );
  });
  const input = coverOptionsInput(
    new URLSearchParams("title=The+Test+Book&author=Test+Author&language=fr"),
  );
  const data = await coverOptions(input);
  assert.deepEqual(
    data.options.map((c) => c.id),
    ["17", "18", "19"],
  );
  assert.ok(
    data.options.every(
      (c) =>
        c.url.startsWith("https://covers.openlibrary.org/b/id/") &&
        c.url.endsWith("?default=false"),
    ),
  );
  assert.equal((await coverOptions(input)).cached, true);
  assert.equal(calls.length, 2);
  assert.throws(
    () =>
      coverOptionsInput(
        new URLSearchParams("title=Test&work=https://evil.test"),
      ),
    /Invalid/,
  );
});
