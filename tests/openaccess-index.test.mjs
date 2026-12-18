import assert from "node:assert/strict";
import test from "node:test";
import {
  openAccessBook,
  searchOpenAccessSnapshot,
} from "../server/openaccess-catalog.mjs";
import { deduplicateOpenAccessRows } from "../server/openaccess-feed.mjs";

const handle = "https://library.oapen.org/bitstream/20.500.12657/";
function edition(id, title, languages, url) {
  return [
    String(id),
    title,
    "Dubois, Sylvie | https://orcid.org/0000-0001-2345-6789",
    languages,
    "Histoire;Science",
    "",
    "CC-BY",
    url,
    "2026",
  ];
}

test("matching repository handles collapse before counting and paging both catalogues", () => {
  const rows = Array.from({ length: 25 }, (_, i) =>
    edition(i + 1, "Études " + i, ["fr"], handle + (500 + i) + "/1/doc.pdf"),
  );
  rows.unshift(
    edition(
      99,
      "Études sur l’histoire",
      ["en"],
      "https://publisher.example/book.pdf||" + handle + "500/1/doc.pdf",
    ),
  );
  rows.push(
    edition(100, "Études", ["fr"], "https://publisher.example/book.pdf"),
  );
  const snapshot = { rows };
  for (const source of ["doab", "oapen"]) {
    const options = { source, q: "etudes dubois", language: "fr" };
    const first = searchOpenAccessSnapshot(snapshot, options);
    const second = searchOpenAccessSnapshot(snapshot, { ...options, page: 2 });
    const expected = source === "oapen" ? 25 : 26;
    assert.equal(first.count, expected);
    assert.equal(second.count, expected);
    assert.equal(first.hasMore, true);
    assert.equal(second.hasMore, false);
    assert.equal(first.books.length, 24);
    assert.equal(second.books.length, expected - 24);
    assert.equal(first.books[0].editionKey, "oapen:500");
    assert.equal(
      first.books[0].id,
      source === "oapen" ? "oapen:500" : "doab:99",
    );
    assert.deepEqual(first.books[0].languages, ["en", "fr"]);
    assert.deepEqual(first.books[0].authors, ["Dubois, Sylvie"]);
    assert.equal(
      new Set([...first.books, ...second.books].map((b) => b.editionKey)).size,
      expected,
    );
  }
  assert.deepEqual(rows[0][3], ["en"]);
});

test("ISBN-10, ISBN-13 and alternate edition lookups work with old and refreshed exports", () => {
  const legacy = edition(
    1,
    "Book",
    ["en"],
    handle + "2/1/9780306406157_WEB.pdf",
  );
  const next = edition(
    2,
    "Book two",
    ["en"],
    "https://publisher.example/book.pdf",
  );
  next.push("978-0-14-032872-1", "9789176353004");
  const snapshot = { rows: [legacy, next] };
  for (const q of ["ISBN: 0-306-40615-2", "978 0 306 40615 7"]) {
    const found = searchOpenAccessSnapshot(snapshot, { q, source: "oapen" });
    assert.equal(found.count, 1);
    assert.deepEqual(found.books[0].isbn, ["9780306406157"]);
  }
  const alternate = searchOpenAccessSnapshot(snapshot, { q: "9789176353004" });
  assert.equal(alternate.books[0].editionKey, "doab:2");
  assert.deepEqual(alternate.books[0].isbn, ["9780140328721"]);
  const invalid = edition(
    3,
    "Other",
    ["en"],
    "https://user@library.oapen.org/bitstream/20.500.12657/2/1/9780306406158.pdf",
  );
  assert.equal(openAccessBook(invalid).editionKey, "doab:3");
  assert.equal(openAccessBook(invalid).isbn, undefined);
});

test("coalescing feed rows preserves identifiers and formats and newer snapshots replace search results", () => {
  const first = edition(
    4,
    "تَارِيخ",
    ["ar"],
    "https://publisher.example/book.epub",
  );
  first.push("9789176353004", "");
  const second = edition(4, "History", ["en"], handle + "41/1/doc.pdf");
  second.push("9789523691520", "");
  const rows = deduplicateOpenAccessRows([first, second]);
  assert.equal(rows.length, 1);
  const options = { q: "تاريخ", language: "ar", source: "oapen" };
  const result = searchOpenAccessSnapshot({ rows }, options);
  assert.equal(result.books[0].id, "oapen:41");
  assert.deepEqual(result.books[0].isbn, ["9789176353004", "9789523691520"]);
  assert.deepEqual(result.books[0].formats, ["PDF"]);
  assert.deepEqual(openAccessBook(rows[0]).formats, ["EPUB", "PDF"]);
  assert.equal(searchOpenAccessSnapshot({ rows: [second] }, options).count, 0);
});
