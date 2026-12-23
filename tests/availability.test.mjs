import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import api from "../server/api.mjs";
import { handler as netlify } from "../netlify/functions/api.js";
import { hasBookPrefix, probeSize, readProbe } from "../server/file-probe.mjs";

const epub = readFileSync("tests/fixtures/reader.epub");
const pdf = readFileSync("tests/fixtures/reader.pdf");
const unavailable = { type: "source", available: false };
const content = (id, params = {}, signal) =>
  api(
    new Request(
      "https://example.test/api/content?" +
        new URLSearchParams({ id, probe: "1", ...params }),
      { signal },
    ),
  );
function range(bytes, size = bytes.length) {
  return new Response(bytes, {
    status: 206,
    headers: {
      "Content-Range": `bytes 0-${Math.min(size, probeSize) - 1}/${size}`,
    },
  });
}

test("checks an actual EPUB range and never replaces the normal content response", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([new URL(url).hostname, options.headers.Range]);
    return range(epub);
  });
  const response = await content("sherlock:3gab");
  assert.deepEqual(await response.json(), { type: "verified", format: "epub" });
  assert.match(response.headers.get("cache-control"), /max-age=600/);
  assert.match(
    response.headers.get("netlify-cdn-cache-control"),
    /s-maxage=600/,
  );
  const original = await content("sherlock:3gab", { probe: "0" });
  assert.equal((await original.json()).type, "remote");
  const incompatible = await content("sherlock:3gab", { format: "pdf" });
  assert.deepEqual(await incompatible.json(), unavailable);
  assert.equal(incompatible.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls, [["sherlock-holm.es", `bytes=0-${probeSize - 1}`]]);
});

test("a whole-file response is cancelled after the prefix and never poisons a later download", async (t) => {
  let cancelled = false;
  const bytes = Buffer.concat([pdf, Buffer.alloc(probeSize)]);
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    if (cancelled) return range(pdf);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
        },
        cancel() {
          cancelled = true;
        },
      }),
      { headers: { "Content-Length": "70000000" } },
    );
  });
  const response = await content("storybooks:ar-0001");
  assert.deepEqual(await response.json(), { type: "verified", format: "pdf" });
  assert.equal(cancelled, true);
  const file = await api(
    new Request(
      `https://example.test/api/file?source=storybooks&id=ar-0001&format=pdf&start=0&end=${pdf.length - 1}`,
    ),
  );
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), pdf);
  assert.equal(fetch.mock.callCount(), 2);
});

test("malformed, truncated and inconsistent publisher responses fail closed", async () => {
  for (const response of [
    new Response(pdf, { status: 206 }),
    new Response(pdf, {
      status: 206,
      headers: { "Content-Range": "bytes 1-599/600" },
    }),
    new Response(pdf, {
      status: 206,
      headers: { "Content-Range": "bytes 0-598/20000" },
    }),
    new Response(pdf, {
      status: 206,
      headers: { "Content-Range": "bytes 0-598/599", "Content-Length": "1000" },
    }),
    range(pdf.subarray(0, 100), pdf.length),
    range(Buffer.concat([pdf, Buffer.from([0])]), pdf.length),
    new Response(pdf, { headers: { "Content-Length": "900" } }),
    new Response(pdf, { headers: { "Content-Range": "bytes 0-598/599" } }),
    new Response(pdf, { headers: { "Content-Type": "text/html" } }),
    new Response(pdf, { status: 403 }),
  ])
    await assert.rejects(readProbe(response));
  await assert.rejects(readProbe(range(pdf), probeSize, pdf.length + 1));
  const encrypted = readFileSync("tests/fixtures/encrypted.pdf");
  for (const [bytes, format] of [
    [Buffer.from("<html>Sign in</html>"), "pdf"],
    [encrypted, "pdf"],
    [pdf.subarray(0, 100), "pdf"],
    [epub, "pdf"],
    [pdf, "epub"],
    [epub.subarray(0, 90), "epub"],
    [Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(256)]), "epub"],
  ])
    assert.equal(hasBookPrefix({ bytes, size: bytes.length }, format), false);
});

test("missing files, verification pages and off-host redirects never yield book cards", async (t) => {
  const attempts = [
    new Response("file missing", { status: 404 }),
    new Response("<html>verification</html>", {
      headers: { "Content-Type": "application/epub+zip" },
    }),
    new Response(null, {
      status: 302,
      headers: { Location: "https://example.org/elsewhere.epub" },
    }),
    range(pdf),
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    attempts.shift(),
  );
  for (let i = 0; i < 4; i++) {
    const response = await content("sherlock:3stu");
    assert.deepEqual(await response.json(), unavailable);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(fetch.mock.callCount(), 4);
});

test("text must pass the normal resolver and contain readable content", async (t) => {
  const html = [
    "<p>Readable text in the edition.</p>",
    "<style>example</style>",
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ parse: { title: "Sample", text: { "*": html.shift() } } }),
  );
  const first = await content("wikisource:fr:1234");
  assert.deepEqual(await first.json(), { type: "verified", format: "text" });
  const blank = await content("wikisource:fr:1235");
  assert.deepEqual(await blank.json(), unavailable);
});

test("Netlify only returns proof for a text probe, and the next reader request gets the whole book", async (t) => {
  const full = "A readable edition. ".repeat(probeSize) + "The end.";
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async (value) => {
    if (new URL(value).pathname.endsWith(".rdf"))
      return new Response(
        "<dcterms:rights>Public domain in the USA.</dcterms:rights>",
      );
    if (cancelled) return new Response(full);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(Buffer.from(full.slice(0, probeSize)));
        },
        cancel() {
          cancelled = true;
        },
      }),
      {
        headers: {
          "Content-Length": String(full.length),
          "Content-Type": "text/plain",
        },
      },
    );
  });
  const event = {
    httpMethod: "GET",
    rawUrl:
      "https://example.test/.netlify/functions/api/content?id=gutenberg:123&format=auto",
  };
  const result = await netlify({ ...event, rawUrl: event.rawUrl + "&probe=1" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body), {
    type: "verified",
    format: "text",
  });
  assert.equal(cancelled, true);
  const reader = await netlify(event);
  assert.equal(JSON.parse(reader.body).text, full);
});

test("a hosted reader preview cannot serve as an in-app edition", async (t) => {
  const work = "OL8888W",
    edition = "OL42M",
    identifier = "public-scan";
  t.mock.method(globalThis, "fetch", async (value) => {
    if (new URL(value).pathname === "/search.json")
      return Response.json({
        docs: [
          {
            key: "/works/" + work,
            ebook_access: "public",
            ia: [identifier],
            editions: {
              docs: [
                {
                  key: "/books/" + edition,
                  ia: identifier,
                  language: ["eng"],
                  ebook_access: "public",
                  availability: {
                    status: "open",
                    is_readable: true,
                    is_restricted: false,
                    openlibrary_work: work,
                    openlibrary_edition: edition,
                    identifier,
                  },
                },
              ],
            },
          },
        ],
      });
    return Response.json({
      metadata: { identifier, language: "eng", openlibrary_work: work },
      files: [],
    });
  });
  const id = "openlibrary:" + work;
  const page = await (await content(id, { probe: "0" })).json();
  assert.equal(page.available, true);
  assert.ok(page.embedUrl);
  assert.deepEqual(await (await content(id)).json(), unavailable);
});

test("an Archive metadata record alone cannot verify a file or unlock a loan", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (value) => {
    const path = new URL(value).pathname;
    calls.push(path);
    if (path.startsWith("/metadata/"))
      return Response.json({
        metadata: {
          rights: "Public domain",
          "access-restricted-item": path.endsWith("/private-book"),
        },
        files: [
          { format: "Text PDF", name: "book file.pdf", size: pdf.length },
        ],
      });
    return path.includes("/bad-book/")
      ? new Response("Borrow", { status: 403 })
      : range(pdf);
  });
  assert.deepEqual(
    await (await content("archive:private-book")).json(),
    unavailable,
  );
  assert.deepEqual(calls, ["/metadata/private-book"]);
  assert.deepEqual(
    await (await content("archive:bad-book")).json(),
    unavailable,
  );
  assert.deepEqual(await (await content("archive:open-book")).json(), {
    type: "verified",
    format: "pdf",
  });
  assert.equal(calls.at(-1), "/download/open-book/book%20file.pdf");
});

test("borrow-only Open Library records can suggest a matched edition, never verify it implicitly", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      docs: [
        {
          key: "/works/OL66554W",
          title: "Pride and Prejudice",
          author_name: ["Jane Austen"],
          language: ["eng", "fre"],
          ebook_access: "borrowable",
        },
      ],
    }),
  );
  const response = await content("openlibrary:OL66554W", {
    exclude: "gutenberg",
  });
  const { alternative, ...result } = await response.json();
  assert.deepEqual(result, unavailable);
  assert.equal(
    alternative.id,
    "standardebooks:jane-austen/pride-and-prejudice",
  );
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(
    await (await content("openlibrary:OL66554W", { language: "fr" })).json(),
    unavailable,
  );
});

test("concurrent identical probes share one fetch and respect caller cancellation", async (t) => {
  const ready = Promise.withResolvers(),
    finish = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, "fetch", async (_, options) => {
    ready.resolve(options.signal);
    return finish.promise;
  });
  const controller = new AbortController();
  const aborted = content("sherlock:3gar", {}, controller.signal);
  const other = content("sherlock:3gar");
  const signal = await ready.promise;
  controller.abort();
  assert.deepEqual(await (await aborted).json(), unavailable);
  assert.equal(signal.aborted, false);
  finish.resolve(range(epub));
  assert.deepEqual(await (await other).json(), {
    type: "verified",
    format: "epub",
  });
  assert.equal(fetch.mock.callCount(), 1);
});

test("leaving the final search stops publisher I/O", async (t) => {
  const started = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (_, options) => {
    started.resolve(options.signal);
    return new Promise((_, reject) =>
      options.signal.addEventListener(
        "abort",
        () => reject(options.signal.reason),
        { once: true },
      ),
    );
  });
  const controller = new AbortController();
  const probing = content("elg:1", {}, controller.signal);
  const upstream = await started.promise;
  controller.abort();
  assert.deepEqual(await (await probing).json(), unavailable);
  assert.equal(upstream.aborted, true);
});
