import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseBookId } from "../server/content.mjs";
import { collectionIndex } from "../server/collections.mjs";

test("public search seeds retain reader IDs and attribution without files or availability proofs", () => {
  const { updatedAt, books } = JSON.parse(
    gunzipSync(readFileSync("server/data/live-search.json.gz")),
  );
  assert.ok(Number.isFinite(Date.parse(updatedAt)));
  const languages = ["ar", "en", "fr"];
  const ids = new Set(),
    coverage = new Set();
  for (const book of books) {
    const parsed = parseBookId(book.id);
    assert.equal(parsed.source, book.source);
    assert.ok(!ids.has(book.id), book.id);
    ids.add(book.id);
    if (book.source === "aco")
      assert.ok(!collectionIndex("aco").byId.has(parsed.id));
    if (parsed.language) assert.equal(book.language, parsed.language);
    assert.ok(languages.includes(book.language));
    assert.ok(book.languages.includes(book.language));
    coverage.add(book.source + ":" + book.language);
    assert.ok(book.title.trim());
    assert.ok(book.rights.trim());
    const expectedHost = {
      archive: "archive.org",
      wikisource: book.language + ".wikisource.org",
      openlibrary: "openlibrary.org",
      aco: "aco.dlib.nyu.edu",
    }[book.source];
    assert.equal(new URL(book.sourceUrl).origin, "https://" + expectedHost);
    for (const field of [
      "proof",
      "verified",
      "files",
      "alternatives",
      "query",
      "text",
      "data",
    ])
      assert.ok(!Object.hasOwn(book, field), field);
  }
  for (const source of ["archive", "wikisource", "openlibrary"])
    for (const language of languages)
      assert.ok(coverage.has(source + ":" + language), source + ":" + language);
  assert.ok(coverage.has("aco:ar"));
});
