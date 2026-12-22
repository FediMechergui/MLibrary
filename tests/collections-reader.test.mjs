import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import {
  collectionIndex,
  collectionContent,
  searchCollection,
} from "../server/collections.mjs";
import {
  collectionSources,
  collectionKey,
  collectionSites,
} from "../shared/collections.mjs";
import {
  allowedFile,
  collectionFileChunk,
} from "../server/collection-files.mjs";
import { sourceDirectory, searchCatalog, SOURCES } from "../server/catalog.mjs";
import { getContent, parseBookId } from "../server/content.mjs";
import { groupBooks } from "../shared/catalog-books.mjs";
import {
  exRow,
  holmesRows,
  loyalRow,
} from "../scripts/collections-classics.mjs";

test("all nineteen collections support filtered and combined search with stable, unique reader files", async () => {
  assert.equal(collectionSources.length, 19);
  assert.equal(new Set(SOURCES).size, SOURCES.length);
  const combined = await searchCatalog({
    source: "all",
    page: 1,
    language: "all",
    lane: "indexed",
    q: "",
  });
  const urls = new Set();
  for (const source of collectionSources) {
    assert.equal(
      sourceDirectory.filter((d) => d.id === source && d.kind === "integrated")
        .length,
      1,
    );
    assert(
      combined.sources.some((s) => s.source === source && s.count > 0),
      source,
    );
    const { entries, byId } = collectionIndex(source);
    assert.equal(byId.size, entries.length);
    for (const { row } of entries) {
      assert(collectionKey(source, row.key));
      const landing = new URL(row.sourceUrl);
      assert(
        landing.protocol === "https:" &&
          (collectionSites.includes(landing.hostname) ||
            /^(ar|en|fr)\.wikisource\.org$/.test(landing.hostname)),
        landing.hostname,
      );
      for (const [format, file] of Object.entries(row.files)) {
        assert(["epub", "pdf"].includes(format));
        const canonical = allowedFile(source, file);
        assert(!urls.has(canonical), canonical);
        urls.add(canonical);
      }
    }
    const { row } = entries[0];
    const query = {
      q: row.title.slice(0, 150),
      source,
      language: row.language,
      page: 1,
      lane: "indexed",
    };
    const result = await searchCatalog(query);
    const edition = result.books
      .flatMap((b) => [b, ...(b.alternatives || [])])
      .find((b) => b.id === source + ":" + row.key);
    assert.equal(edition?.access, "read", source);
    assert(!("files" in edition));
    const { id } = parseBookId(edition.id);
    const content =
      source === "hindawi"
        ? await collectionContent(source, id)
        : await getContent(edition.id);
    assert.equal(content.type, "remote");
    assert.deepEqual(content.file, { source, id, format: content.format });
    assert.equal(row.files[content.format], content.url);
  }
});

test("deduplication preserves separate files, languages and source choices", async () => {
  const args = {
    source: "all",
    q: "Manon Lescaut",
    page: 1,
    lane: "indexed",
    language: "fr",
  };
  const results = await searchCatalog(args);
  const records = results.books.flatMap((b) => [b, ...(b.alternatives || [])]);
  assert(records.some((b) => b.source === "bibebook"));
  const merged = results.books.find((b) => b.alternatives?.length);
  assert(merged);
  assert.notEqual(merged.id, merged.alternatives[0].id);
  const excluded = await searchCatalog({ ...args, excluded: ["bibebook"] });
  assert(
    !excluded.books
      .flatMap((b) => [b, ...(b.alternatives || [])])
      .some((b) => b.source === "bibebook"),
  );
  const { books } = await searchCollection({ source: "wsexport", q: "موطني" });
  const item = books.find((b) => b.id === "wsexport:ar-162759");
  assert.equal(
    groupBooks([
      item,
      {
        ...item,
        id: item.editionKey,
        source: "wikisource",
        title: "Alternate heading",
        authors: [],
      },
    ]).length,
    1,
  );
  assert.equal(
    (await searchCollection({ source: "sherlock", q: "???!" })).books.length,
    0,
  );
  const first = await searchCollection({ source: "sherlock", q: "DOYLE" });
  const next = await searchCollection({ source: "sherlock", page: 2 });
  assert.equal(first.books.length, 24);
  assert(
    first.hasMore &&
      next.books.every((b) => !first.books.some((a) => a.id === b.id)),
  );
});

test("reader refuses arbitrary URLs, unsafe redirects, HTML and incorrect ranges", async (t) => {
  for (const id of [
    "sherlock:../bad",
    "sherlock:x:y",
    "aco:https://evil.example",
    "hindawi:123",
    "__proto__:file",
  ])
    assert.throws(() => parseBookId(id));
  const calls = [];
  const responses = [
    new Response(null, {
      status: 302,
      headers: { Location: "https://evil.example/test.epub" },
    }),
    new Response("<html>Access check</html>", {
      headers: { "Content-Type": "text/html" },
    }),
    new Response("bad!", {
      status: 206,
      headers: { "Content-Range": "bytes 0-3/4" },
    }),
    new Response("PK\x03\x04", {
      status: 206,
      headers: { "Content-Range": "bytes 1-4/9" },
    }),
    new Response("PK\x03\x04", {
      status: 206,
      headers: { "Content-Range": "bytes 0-3/4" },
    }),
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "manual");
    assert.equal(new URL(url).hostname, "sherlock-holm.es");
    calls.push(url);
    return responses.shift();
  });
  const get = (start = 0, end = 1023) =>
    collectionFileChunk("sherlock", "advs", "epub", start, end);
  await assert.rejects(get(-1), /range/);
  await assert.rejects(get(0, 1048576), /range/);
  await assert.rejects(
    collectionFileChunk("sherlock", "unlisted", "epub", 0, 99),
    /Unknown/,
  );
  await assert.rejects(get(), /address/);
  await assert.rejects(get(), /book/);
  await assert.rejects(get(), /book/);
  await assert.rejects(get(), /range/);
  assert.equal((await get()).size, 4);
  assert.equal(calls.length, 5);
});

test("dynamic Wikisource exports are served from one complete download", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    count++;
    assert(!options.headers.Range);
    return new Response("PK\x03\x04abcdefgh");
  });
  const get = (start, end) =>
    collectionFileChunk("wsexport", "ar-162759", "epub", start, end);
  const [first, last] = await Promise.all([get(0, 4), get(5, 11)]);
  assert.equal(first.size, 12);
  assert.equal(last.bytes.toString(), "bcdefgh");
  assert.equal(count, 1);
});

test("classic indexes use actual book links, skipping audio and non-book downloads", () => {
  const doc = (body) =>
    parseHTML("<html><body>" + body + "</body></html>").document;
  assert.equal(
    holmesRows(
      doc(
        '<a href="/stories/epub/advs.epub">Adventures</a><a href="/other.epub">Other</a>',
      ),
    ).length,
    1,
  );
  assert.equal(
    loyalRow(
      doc('<h1>Audio only</h1><a href="book.mp3"></a>'),
      "https://www.loyalbooks.com/book/sample",
    ),
    null,
  );
  const loyal = loyalRow(
    doc(
      '<h1><span itemprop="name">Book</span></h1><span class="book-author"><span itemprop="author">Author</span></span><div itemprop="review"><span itemprop="author">Reviewer</span></div><a href="/download/epub/book.epub"></a>',
    ),
    "https://www.loyalbooks.com/book/sample",
  );
  assert.deepEqual(loyal.authors, ["Author"]);
  const row = exRow(
    doc(
      '<a href="../external.pdf">Not this book</a><a href="sample.epub">Download</a>',
    ),
    "https://www.exclassics.com/test/testintro.htm",
    "Test, by Author",
  );
  assert.deepEqual(row.authors, ["Author"]);
  assert.deepEqual(Object.keys(row.files), ["epub"]);
});
