import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { build } from "esbuild";

// Exercise the actual reader paths with an in-memory stand-in for IndexedDB.
const bundle = await build({
  stdin: {
    contents: `export { loadBook, warmReaderManifest } from "./api";
      export { saved } from "./offline-books";`,
    resolveDir: "src/lib",
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  external: ["jszip", "./book-import", "@capacitor/inappbrowser"],
  define: { "import.meta.env.VITE_API_BASE_URL": '""' },
  plugins: [
    {
      name: "offline-store",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/offline-books$/ }, () => ({
          path: "offline-books",
          namespace: "mock",
        }));
        builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents: `export const saved = new Map();
          export const offlineBook = async id => saved.get(id);
          export const offlineFormat = async id => saved.get(id)?.type;
          export const saveOffline = async (book, data) => saved.set(book.id, data);`,
        }));
      },
    },
  ],
});
const { loadBook, warmReaderManifest, saved } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

const book = (id, format = "PDF") => ({
  id,
  source: id.split(":")[0],
  language: "en",
  formats: [format],
  access: "read",
});
const chapter = (text) => ({
  type: "text",
  text,
  chapters: [{ title: "Chapter", url: "https://example.org/book" }],
  sourceUrl: "https://example.org",
  attribution: "Fixture",
});
const manifest = (id) =>
  Response.json({
    type: "remote",
    format: "pdf",
    url: "https://www.wellcomecollection.org/book.pdf",
    file: { source: "wellcome", id, format: "pdf" },
  });
const pdf = () => {
  const body = "%PDF-1.5\nA file";
  return new Response(body, {
    headers: { "X-Book-Length": String(body.length) },
  });
};

test("only explicit public file metadata may be warmed, never full text, local files or archived records", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    manifest("unused"),
  );
  for (const id of [
    "local:123",
    "annas:123",
    "wikisource:en:123",
    "gutenberg:123",
    "archive:123",
    "gallica:bpt6k123ab",
    "openiti:123",
    "doab:123",
    "hindawi:12345678",
    "standardebooks:author/title?private",
    "wellcome:../private",
  ]) {
    await warmReaderManifest(book(id));
  }
  const title = book("wellcome:offline");
  await warmReaderManifest({ ...title, access: "borrow" });
  await warmReaderManifest(title, { exclude: "other,wellcome" });
  await warmReaderManifest(title, { format: "text" });
  saved.set(title.id, chapter("already on disk"));
  await warmReaderManifest(title);
  assert.equal(fetch.mock.callCount(), 0);
});

test("a detail view and its reader share a pending manifest while only the reader downloads the file", async (t) => {
  const title = book("wellcome:shared");
  const calls = [];
  let release, upstream;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    calls.push(url.split("?")[0]);
    if (url.startsWith("/api/file?")) return pdf();
    upstream = signal;
    return new Promise((done) => (release = done));
  });
  const detail = new AbortController();
  const warm = warmReaderManifest(title, { signal: detail.signal });
  await tick();
  assert.deepEqual(calls, ["/api/content"]);
  assert.equal(saved.has(title.id), false);
  const reading = loadBook(title);
  await tick();
  detail.abort();
  await warm;
  assert.equal(upstream.aborted, false);
  release(manifest("shared"));
  assert.equal((await reading).content.type, "pdf");
  assert.equal((await loadBook(title)).offline, true);
  assert.deepEqual(calls, ["/api/content", "/api/file"]);
});

test("cancelling the sole detail request stops the network and leaves the book retryable", async (t) => {
  const title = book("wellcome:cancel");
  let upstream;
  const fetch = t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (upstream) return manifest("cancel");
    upstream = signal;
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  });
  const detail = new AbortController();
  const warm = warmReaderManifest(title, { signal: detail.signal });
  await tick();
  detail.abort();
  await warm;
  assert.equal(upstream.aborted, true);
  await warmReaderManifest(title);
  await warmReaderManifest(title);
  assert.equal(fetch.mock.callCount(), 2);
});

test("a failed file fetch invalidates the warmed manifest and preserves no partial file", async (t) => {
  const title = book("wellcome:denied");
  let manifests = 0,
    files = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.startsWith("/api/content?")) {
      manifests++;
      return manifest("denied");
    }
    return ++files === 1
      ? Response.json({ error: "denied" }, { status: 403 })
      : pdf();
  });
  await warmReaderManifest(title);
  assert.equal(files, 0);
  assert.equal((await loadBook(title)).content.type, "source");
  assert.equal(manifests, 1);
  assert.equal(saved.has(title.id), false);
  assert.equal((await loadBook(title)).content.type, "pdf");
  assert.equal(manifests, 2);
});

test("short text is reused only for the same language, format, chapter and allowed sources, with offline priority", async (t) => {
  const title = book("openlibrary:OL1024W", "TXT");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(chapter(String(++calls))),
  );
  const read = async (b, part = "one", options = {}) =>
    (await loadBook(b, part, options)).content.text;
  assert.equal(await read(title), "1");
  assert.equal(await read(title), "1");
  assert.equal(await read(title, "two"), "2");
  assert.equal(await read({ ...title, language: "fr" }), "3");
  assert.equal(await read(title, "one", { format: "text" }), "4");
  assert.equal(await read(title, "one", { exclude: "archive" }), "5");
  assert.equal(saved.has(title.id), false);
  saved.set(title.id, { ...chapter("from disk"), chapter: "one" });
  assert.equal(await read(title, "one", { exclude: "archive" }), "from disk");
  assert.equal(calls, 5);
});

test("recent text has a fixed entry limit and expires without requiring a page reload", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json(chapter("readable")),
  );
  const title = book("wikisource:en:248", "TXT");
  for (const name of ["a", "b", "c", "d", "a", "e", "b"])
    await loadBook(title, name);
  assert.equal(fetch.mock.callCount(), 6);
  now += 121_000;
  await loadBook(title, "b");
  assert.equal(fetch.mock.callCount(), 7);
});

test("unavailable, hosted-only, malformed and oversized responses never become cache hits", async (t) => {
  const title = book("gutenberg:105", "TXT");
  for (const data of [
    { type: "source", available: false },
    { type: "pdf-url", url: "https://example.org" },
    chapter("  "),
    chapter("<html>denied</html>"),
    { ...chapter("invalid"), chapters: null },
    chapter("x".repeat(512 * 1024 + 1)),
  ]) {
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      Response.json(data),
    );
    await loadBook(title);
    await loadBook(title);
    assert.equal(fetch.mock.callCount(), 2);
    fetch.mock.restore();
  }
});

test("a late old response cannot restore a stale chapter after a retry", async (t) => {
  const title = book("gutenberg:107", "TXT");
  let release;
  t.mock.method(globalThis, "fetch", async () => {
    if (release) return Response.json(chapter("fresh"));
    return new Promise((resolve) => (release = resolve));
  });
  const first = loadBook(title);
  await tick();
  const retry = await loadBook(title, undefined, { bypassOffline: true });
  assert.equal(retry.content.text, "fresh");
  release(Response.json(chapter("old")));
  await first;
  assert.equal((await loadBook(title)).content.text, "fresh");
});

test("an explicit retry bypasses memory and the browser HTTP cache", async (t) => {
  const title = book("gutenberg:106", "TXT");
  const modes = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    modes.push(opts.cache);
    return Response.json(chapter(String(modes.length)));
  });
  assert.equal((await loadBook(title)).content.text, "1");
  assert.equal(
    (await loadBook(title, undefined, { bypassOffline: true })).content.text,
    "2",
  );
  assert.deepEqual(modes, [undefined, "reload"]);
});
