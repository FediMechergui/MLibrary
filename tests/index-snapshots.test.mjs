import assert from "node:assert/strict";
import test from "node:test";
import { SOURCES } from "../server/catalog.mjs";
import { searchCollection } from "../server/collections.mjs";
import { searchCommunity } from "../server/community.mjs";
import { searchGallica } from "../server/gallica.mjs";
import { fromTuple } from "../server/gutenberg.mjs";
import {
  gutenbergBooks,
  openAccessBooks,
  snapshotBooks,
} from "../server/index-snapshots.mjs";
import { searchOpenITI } from "../server/openiti.mjs";
import { searchStandard } from "../server/standard-catalog.mjs";

test("every bundled source supplies unique public cards without network or blob reads", async (t) => {
  const previous = process.env.NETLIFY;
  t.after(() => {
    if (previous === undefined) delete process.env.NETLIFY;
    else process.env.NETLIFY = previous;
  });
  process.env.NETLIFY = "true";
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected network read");
  });
  const seen = new Set();
  const first = new Map();
  let translated = false;
  for await (const { book, extra } of snapshotBooks()) {
    assert.ok(book.id.startsWith(book.source + ":"));
    assert.ok(!seen.has(book.id), book.id);
    seen.add(book.id);
    assert.ok(
      book.title && book.languages.length && book.sourceUrl && book.rights,
    );
    assert.ok(!("files" in book));
    if (book.source === "openiti" && /[a-z]/i.test(extra)) translated = true;
    if (!first.has(book.source)) first.set(book.source, book);
  }
  assert.deepEqual(
    new Set(first.keys()),
    new Set(
      SOURCES.filter(
        (source) => !["archive", "openlibrary", "wikisource"].includes(source),
      ),
    ),
  );
  assert.ok(seen.size > 150000);
  assert.ok(translated);
  assert.deepEqual(
    first.get("aco"),
    (await searchCollection({ source: "aco" })).books[0],
  );
  assert.deepEqual(
    first.get("unglue"),
    searchCommunity({ source: "unglue" }).books[0],
  );
  assert.deepEqual(first.get("standardebooks"), searchStandard({}).books[0]);
  assert.deepEqual(first.get("openiti"), searchOpenITI({}).books[0]);
  assert.deepEqual(first.get("gallica"), searchGallica({}).books[0]);
  assert.equal(request.mock.callCount(), 0);
});

test("a refreshed Gutenberg row keeps all headings searchable without expanding the card", () => {
  const row = [
    123,
    "A travel journal",
    ["en", "fr"],
    ["Smith, A."],
    Array.from({ length: 9 }, (_, i) => "Subject " + i),
    "2026-01-01",
  ];
  const entries = [...gutenbergBooks({ rows: [row] })];
  assert.deepEqual(entries, [{ book: fromTuple(row), extra: "Subject 8" }]);
  assert.equal(entries[0].book.subjects.length, 8);
});

test("refreshed repository aliases and print ISBNs are searchable without conflating reader identities", () => {
  const files =
    "https://library.oapen.org/bitstream/handle/20.500.12657/49831/1/file.pdf||https://example.org/book.epub";
  const row = [
    "123",
    "First title",
    "Smith, A.",
    ["en"],
    "A;B;C;D;E;F;G;H;Overspill",
    "Abstract",
    "CC BY",
    files,
    "2024",
    "9780306406157",
    "9780140328721",
  ];
  const alias = [...row];
  alias[0] = "124";
  alias[1] = "Titre alternatif";
  alias[3] = ["fr"];
  alias[10] = "9783161484100";
  const entries = [...openAccessBooks({ rows: [row, alias] })];
  assert.deepEqual(
    entries.map((e) => e.book.id),
    ["doab:123", "oapen:49831"],
  );
  assert.deepEqual(entries[0].book.formats, ["PDF", "EPUB"]);
  assert.deepEqual(entries[1].book.formats, ["PDF"]);
  for (const { book, extra } of entries) {
    assert.equal(book.editionKey, "oapen:49831");
    assert.deepEqual(book.isbn, ["9780306406157"]);
    assert.deepEqual(book.languages, ["en", "fr"]);
    assert.match(extra, /titre alternatif/i);
    assert.match(extra, /Overspill/);
    assert.match(extra, /9780140328721/);
    assert.match(extra, /9783161484100/);
  }
  assert.deepEqual(row[3], ["en"]);
});
