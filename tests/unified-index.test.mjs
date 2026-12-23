import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { openIndex, decodeDelta } from "../server/unified-index.mjs";
import { SOURCES } from "../server/catalog.mjs";
import api from "../server/api.mjs";

async function request(path) {
  const result = await api(new Request("https://mlibrary.test/api/" + path));
  const data = await result.json();
  assert.equal(result.status, 200, data.error);
  return data;
}
const editions = (data) =>
  data.books.flatMap((b) => [b, ...(b.alternatives || [])]);

test("every enabled provider has index-backed results without fetching upstream", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected upstream");
  });
  const status = await request("index-status");
  assert.equal(status.engine, "fts5");
  assert.deepEqual(Object.keys(status.counts).sort(), [...SOURCES].sort());
  assert.ok(status.records > 200000);
  const data = await request("search?lane=indexed&source=all&page=1");
  assert.equal(data.index, status.revision);
  assert.deepEqual(data.errors, []);
  const all = editions(data);
  for (const source of SOURCES) {
    assert.ok(status.counts[source] > 0, source);
    assert.equal(
      data.sources.find((s) => s.source === source).count,
      status.counts[source],
    );
    assert.ok(
      all.some(
        (book) => book.source === source && book.id.startsWith(source + ":"),
      ),
      source,
    );
  }
  assert.equal(new Set(all.map((b) => b.id)).size, all.length);
  assert.equal(fetch.mock.callCount(), 0);
});

test("prefix, Arabic, accent and ISBN searches respect source and language filters", async () => {
  for (const [source, language, q] of [
    ["gutenberg", "fr", "MISERABL"],
    ["wikisource", "ar", "أَلْف"],
    ["archive", "fr", "hugo"],
    ["openlibrary", "en", "ausTEN"],
    ["openiti", "ar", "كِتاب"],
  ]) {
    const params = new URLSearchParams({
      source,
      language,
      q,
      lane: "indexed",
    });
    const rows = editions(await request("search?" + params));
    assert.ok(rows.length, source);
    assert.ok(
      rows.every(
        (b) =>
          b.source === source &&
          (b.language === language || b.languages.includes(language)),
      ),
    );
  }
  const items = editions(
    await request(
      "search?lane=indexed&q=Frankenstein&exclude=archive,openlibrary",
    ),
  );
  assert.ok(items.length > 0);
  assert.ok(
    items.every((b) => b.source !== "openlibrary" && b.source !== "archive"),
  );
  const isbn = editions(await request("search?lane=indexed&source=doab")).find(
    (b) => b.isbn?.length,
  )?.isbn[0];
  assert.ok(isbn);
  const hits = editions(
    await request("search?source=doab&lane=indexed&q=ISBN%20" + isbn),
  );
  assert.ok(hits.some((b) => b.isbn?.includes(isbn)));
  for (const q of ["*", '" OR (', 'title:xyzabc NOT ("', "AND # * ----"]) {
    const hit = await request("search?lane=indexed&q=" + encodeURIComponent(q));
    assert.equal(hit.errors.length, 0);
  }
});

test("paging keeps counts and book boundaries stable even after the final page", async () => {
  const search = (page) =>
    request(
      "search?lane=indexed&source=gutenberg&language=en&q=history&page=" + page,
    );
  const a = await search(1),
    b = await search(2),
    last = await search(10000);
  assert.ok(a.hasMore && b.hasMore);
  assert.equal(a.sources[0].count, b.sources[0].count);
  assert.equal(last.sources[0].count, a.sources[0].count);
  assert.equal(last.hasMore, false);
  assert.equal(last.books.length, 0);
  const ids = editions(a).map((b) => b.id);
  assert.ok(editions(b).every((b) => !ids.includes(b.id)));
  assert.deepEqual(
    editions(await search(1)).map((b) => b.id),
    ids,
  );
});

test("scheduled additions, replacements and deletions supersede the base atomically", (t) => {
  const db = openIndex(DatabaseSync);
  t.after(() => db.close());
  const status = db.status();
  const [one, two] = db.search({}, ["gutenberg"]).books;
  const updatedAt = new Date().toISOString();
  const replacement = {
    ...one,
    title: "OrthographicQuasar",
    subjects: [],
    authors: [],
  };
  const next = {
    ...replacement,
    id: "gutenberg:999999",
    title: "FebruaryQuasar",
  };
  const delta = {
    version: db.meta.versions.gutenberg,
    updatedAt,
    removed: [two.id],
    entries: [{ book: replacement }, { book: next }],
  };
  const encoded = gzipSync(JSON.stringify(delta));
  assert.throws(() => decodeDelta(encoded, "gutenberg", "wrong"));
  assert.throws(() => decodeDelta(encoded, "openaccess", delta.version));
  db.replace({ gutenberg: decodeDelta(encoded, "gutenberg", delta.version) });
  assert.equal(db.status().records, status.records);
  const ids = (q) => db.search({ q }, ["gutenberg"]).books.map((b) => b.id);
  assert.deepEqual(ids(next.title), [next.id]);
  assert.deepEqual(ids(replacement.title), [one.id]);
  assert.ok(!ids(one.title).includes(one.id));
  assert.ok(!ids(two.title).includes(two.id));
  assert.throws(() => db.replace({ gutenberg: { ...delta, entries: [{}] } }));
  assert.deepEqual(ids(replacement.title), [one.id]);
  db.replace({});
  assert.ok(ids(one.title).includes(one.id));
  assert.deepEqual(ids(next.title), []);
});
