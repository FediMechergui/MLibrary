import assert from "node:assert/strict";
import test from "node:test";
import api from "../server/api.mjs";
import { getContent } from "../server/content.mjs";
import { getReaderFileChunk } from "../server/reading.mjs";

const id = "openlibrary:OL66554W";
const work = {
  key: "/works/OL66554W",
  title: "Pride and Prejudice",
  author_name: ["Jane Austen"],
  language: ["eng", "fre"],
  ebook_access: "public",
  id_project_gutenberg: ["11", "1342"],
};
const availability = {
  status: "open",
  is_readable: true,
  is_restricted: false,
  openlibrary_work: "OL66554W",
  openlibrary_edition: "OL123M",
  identifier: "public-scan",
};
const scan = {
  key: work.key,
  ebook_access: "public",
  ia: ["public-scan"],
  editions: {
    docs: [
      {
        key: "/books/OL123M",
        ia: "public-scan",
        language: ["fra"],
        ebook_access: "public",
        availability,
      },
    ],
  },
};

test("Open Library follows an exact mapped text through the normal Gutenberg permissions check", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (value) => {
    const url = new URL(value);
    requests.push(url.pathname);
    if (url.pathname === "/search.json") {
      assert.match(url.searchParams.get("fields"), /id_project_gutenberg/);
      assert.doesNotMatch(url.searchParams.get("q"), /ebook_access:public/);
      return Response.json({ docs: [work] });
    }
    if (url.pathname === "/ebooks/1342.rdf")
      return new Response(
        "<dcterms:rights>Public domain in the USA.</dcterms:rights>",
      );
    if (url.pathname === "/cache/epub/1342/pg1342.txt")
      return new Response("The full text");
    throw new Error("Unexpected request");
  });
  const result = await getContent(id);
  assert.equal(result.type, "text");
  assert.equal(result.text, "The full text");
  assert.equal(result.sourceUrl, "https://www.gutenberg.org/ebooks/1342");
  assert.deepEqual(requests, [
    "/search.json",
    "/ebooks/1342.rdf",
    "/cache/epub/1342/pg1342.txt",
  ]);
});

test("a borrowing record can return an exact independent edition, respecting the user's source and language settings", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ docs: [{ ...work, ebook_access: "borrowable" }] }),
  );
  const response = await api(
    new Request(
      "https://mlibrary.example/api/content?id=" + id + "&exclude=gutenberg",
    ),
  );
  const data = await response.json();
  assert.equal(data.type, "source");
  assert.equal(
    data.alternative.id,
    "standardebooks:jane-austen/pride-and-prejudice",
  );
  assert.equal(data.alternative.alternatives, undefined);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const french = await getContent(id, { language: "fr" });
  assert.equal(french.reason, "restricted");
  assert.equal(french.alternative, null);
  const pdf = await getContent(id, { format: "pdf" });
  assert.equal(pdf.alternative, null);
  assert.equal(mock.mock.callCount(), 3);
});

test("fully matched, openly readable online scans stay hosted and do not unlock file downloads", async (t) => {
  t.mock.method(globalThis, "fetch", async (value) => {
    const url = new URL(value);
    if (url.pathname === "/search.json") return Response.json({ docs: [scan] });
    assert.equal(url.pathname, "/metadata/public-scan");
    return Response.json({
      metadata: {
        identifier: "public-scan",
        language: "fre",
        openlibrary_work: "OL66554W",
      },
      files: [{ format: "Text PDF", name: "scan.pdf", size: "100" }],
    });
  });
  const result = await getContent(id, { language: "fr" });
  assert.equal(result.type, "source");
  assert.equal(result.available, true);
  assert.equal(result.embedUrl, "https://archive.org/embed/public-scan");
  assert.equal(result.url, "https://archive.org/details/public-scan");
  await assert.rejects(
    getReaderFileChunk("public-scan", "scan.pdf", 0, 9),
    /No publicly/,
  );
});

test("restricted, conflicting and mismatched online editions never embed", async (t) => {
  let evidence, metadata;
  t.mock.method(globalThis, "fetch", async (value) => {
    const url = new URL(value);
    if (url.pathname === "/search.json") {
      const source = structuredClone(scan);
      Object.assign(source.editions.docs[0].availability, evidence);
      return Response.json({ docs: [source] });
    }
    if (url.pathname.endsWith("/editions.json"))
      return Response.json({ entries: [] });
    if (url.pathname === "/metadata/public-scan")
      return Response.json({ metadata });
    throw new Error("Unexpected request");
  });
  for ([evidence, metadata] of [
    [{ is_restricted: true }, { language: "fre" }],
    [{ openlibrary_edition: "OL234M" }, { language: "fre" }],
    [{}, { language: "eng" }],
    [{}, { language: "fre", "access-restricted-item": "true" }],
  ]) {
    const data = await getContent(id, { language: "fr" });
    assert.equal(data.available, false);
    assert.equal(data.embedUrl, undefined);
    assert.equal(data.url, "https://openlibrary.org/books/OL123M");
  }
});

test("a mislabeled scan is replaced only after checking the alternate edition with both libraries", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (value) => {
    const url = new URL(value);
    requests.push(url.pathname);
    if (url.pathname === "/search.json") {
      const source = structuredClone(scan);
      source.ia.push("same-work");
      if (url.searchParams.get("q").includes('ia:"same-work"')) {
        const edition = source.editions.docs[0];
        edition.ia = ["same-work"];
        edition.availability.identifier = "same-work";
        edition.key = "/books/OL456M";
        edition.availability.openlibrary_edition = "OL456M";
      }
      return Response.json({ docs: [source] });
    }
    if (url.pathname === "/metadata/public-scan")
      return Response.json({ metadata: { language: "eng" } });
    if (url.pathname === "/metadata/same-work")
      return Response.json({
        metadata: { language: "fre", openlibrary_work: "OL66554W" },
      });
    throw new Error("Unexpected request");
  });
  const data = await getContent(id, { language: "fr" });
  assert.equal(data.embedUrl, "https://archive.org/embed/same-work");
  assert.deepEqual(requests, [
    "/search.json",
    "/metadata/public-scan",
    "/metadata/same-work",
    "/search.json",
  ]);
});

test("a stale scan does not use up the budget for a licensed reverse work match", async (t) => {
  const requested = [];
  t.mock.method(globalThis, "fetch", async (value) => {
    const url = new URL(value);
    requested.push(url.pathname);
    if (url.pathname === "/search.json")
      return Response.json({
        docs: [{ ...scan, ia: ["stale", "one", "two", "three", "four"] }],
      });
    if (url.pathname === "/metadata/public-scan")
      return new Response("", { status: 503 });
    if (url.pathname === "/advancedsearch.php") {
      assert.match(url.searchParams.get("q"), /openlibrary_work:OL66554W/);
      return Response.json({
        response: {
          docs: [
            { openlibrary_work: "OL1W", identifier: "wrong" },
            { openlibrary_work: ["OL66554W"], identifier: "licensed" },
          ],
        },
      });
    }
    if (url.pathname === "/metadata/licensed")
      return Response.json({
        metadata: {
          language: "fra",
          rights: "Public Domain",
          openlibrary_work: "OL66554W",
        },
        files: [{ name: "pages.pdf", format: "Text PDF", size: 100 }],
      });
    throw new Error("Unexpected request");
  });
  const result = await getContent(id, { language: "fr", format: "pdf" });
  assert.equal(result.type, "remote");
  assert.equal(result.url, "https://archive.org/download/licensed/pages.pdf");
  assert.deepEqual(requested, [
    "/search.json",
    "/metadata/public-scan",
    "/advancedsearch.php",
    "/metadata/licensed",
  ]);
});
