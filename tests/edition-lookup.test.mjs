import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import references from "../shared/edition-references.json" with { type: "json" };
import { publisherEdition } from "../shared/edition-lookup.mjs";
import { resolveLegacyQuery, readReferenceIndex } from "../server/annas.mjs";

test("each imported reference identifies exactly one local publisher record without overriding old references", () => {
  const { rows } = JSON.parse(
    gunzipSync(readFileSync("server/data/standardebooks.json.gz")),
  );
  const indexed = new Map(
    rows.map(([slug, title, author]) => [slug, { title, author }]),
  );
  const seen = new Set(Object.keys(readReferenceIndex()));
  assert.ok(references.length > 0);
  for (const [path, title, author, ids] of references) {
    assert.deepEqual(indexed.get(path), { title, author });
    assert.ok(ids.length > 0);
    for (const id of ids) {
      assert.match(id, /^[a-f0-9]{32}$/);
      assert.ok(!seen.has(id));
      seen.add(id);
      const pasted = "https://annas-archive.gd/md5/" + id + "?s=private#more";
      const edition = publisherEdition(pasted);
      assert.equal(edition.id, "standardebooks:" + path);
      assert.equal(
        edition.sourceUrl,
        "https://standardebooks.org/ebooks/" + path,
      );
      assert.equal(resolveLegacyQuery(pasted), title);
      assert.equal(edition.authors[0], author);
      assert.doesNotMatch(
        JSON.stringify(edition),
        /private|annas-archive|fruitice/,
      );
      assert.equal(
        publisherEdition("https://annas-archive.gd.example.com/md5/" + id),
        undefined,
      );
      assert.equal(
        publisherEdition("https://annas-archive.gd/md5/" + id + "/extra"),
        undefined,
      );
    }
  }
});
