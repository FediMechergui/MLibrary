import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  beqRows,
  bibebookRows,
  efeleRows,
  opdsRows,
} from "../scripts/collections-french.mjs";

test("Bibebook retains volume numbers and rejects foreign or mismatched files", () => {
  const record = {
    slug: "oeuvre-tome_2",
    title: "Œuvre",
    author: "E. Auteur",
    html: "/oeuvre-tome_2/index.html",
    epub: "/oeuvre-tome_2/oeuvre-tome_2.epub",
    pdf: "https://elsewhere.example/oeuvre.pdf",
  };
  const rows = bibebookRows(
    JSON.stringify([
      record,
      { ...record, slug: "../other" },
      { ...record, epub: "/wrong.epub" },
    ]),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Œuvre — Tome 2");
  assert.deepEqual(rows[0].files, {
    epub: "https://www.bibebook.com/oeuvre-tome_2/oeuvre-tome_2.epub",
  });
});

test("BEQ legacy unclosed paragraphs keep each author and book together", () => {
  const rows = beqRows(
    "vents",
    '<p><b>Martin, Claire</b> :<p><a href="../vents-epub/matin.epub"></a>Matin : <i>roman.</i> ♥' +
      '<p><b>Dupont, Paul :</b><p><a href="../vents-xpdf/medan.pdf"></a><a href="soir.pdf"></a>Soir.' +
      '<p><a href="//other.example/book.epub"></a>Lien extérieur.',
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => [r.title, ...r.authors]),
    [
      ["Matin", "Claire Martin"],
      ["Soir", "Paul Dupont"],
    ],
  );
  assert.ok(rows[0].subjects.includes("roman"));
  assert.deepEqual(rows[1].files, {
    pdf: "https://beq.ebooksgratuits.com/vents/soir.pdf",
  });
});

test("ÉFÉLÉ joins authors and EPUB lists by book ID without fabricating missing files", () => {
  const tsv =
    "Dupont, Paul\tTitre\thttp://efele.net/ebooks/livres/123456\nMartin, Claire\tTitre\thttp://efele.net/ebooks/livres/123456\nAnonyme\tAutre\thttp://efele.net/ebooks/livres/111111";
  const rows = efeleRows(
    tsv,
    '<a href="livres/123456/ouvrage.epub">Livre</a><a href="livres/111111/../../other.epub">Autre</a><a href="livres/555555/test.epub">Inconnu</a>',
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].authors, ["Paul Dupont", "Claire Martin"]);
  assert.equal(
    rows[0].files.epub,
    "https://efele.net/ebooks/livres/123456/ouvrage.epub",
  );
});

test("ELG only uses public acquisition links matching the French entry ID", () => {
  const entry =
    "<entry><title>Matin</title><id>https://www.ebooksgratuits.com/details.php?book=42</id><dcterms:language>fr</dcterms:language>" +
    '<link rel="http://opds-spec.org/acquisition" href="https://www.ebooksgratuits.com/newsendbook.php?id=42&amp;format=pdf"/>' +
    '<link rel="http://opds-spec.org/acquisition" href="https://www.ebooksgratuits.com/newsendbook.php?id=43&amp;format=epub"/></entry>';
  const rows = opdsRows(
    "elg",
    "<feed>" +
      entry +
      entry.replace(">fr<", ">en<") +
      entry.replace("?id=42", "?id=41") +
      "</feed>",
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].files, {
    pdf: "https://www.ebooksgratuits.com/newsendbook.php?id=42&format=pdf",
  });
});

test("BNR keeps feed genres and does not invent missing cover URLs", () => {
  const entry =
    '<entry><title>Le soir</title><category term="Roman"/><dcterms:language>fr</dcterms:language>' +
    '<link href="fetch.php?data=2&amp;type=epub&amp;id=22" rel="http://opds-spec.org/acquisition"/></entry>';
  const rows = opdsRows(
    "bnr",
    "<feed>" +
      entry +
      entry.replace("fetch.php", "//other.example/fetch.php") +
      "</feed>",
    "https://ebooks-bnr.com/opds/",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key, "22");
  assert.equal(rows[0].cover, undefined);
  assert.deepEqual(rows[0].subjects, ["Roman"]);
  assert.equal(
    rows[0].files.epub,
    "https://ebooks-bnr.com/opds/fetch.php?data=2&type=epub&id=22",
  );
});

test("French indexes contain the trial editions, with unique publisher file URLs", () => {
  for (const [source, host, key, format] of [
    ["bibebook", "www.bibebook.com", "prevost_abbe_-_manon_lescaut", "epub"],
    ["beq", "beq.ebooksgratuits.com", "pdf-Gaspe-Canadiens", "epub"],
    ["bnr", "ebooks-bnr.com", "1505", "epub"],
    ["efele", "efele.net", "000394", "epub"],
    ["elg", "www.ebooksgratuits.com", "392", "pdf"],
  ]) {
    const { rows } = JSON.parse(
      gunzipSync(readFileSync("server/data/" + source + ".collection.json.gz")),
    );
    assert.ok(rows.find((r) => r.key === key)?.files[format], source);
    const files = new Set();
    for (const row of rows) {
      assert.equal(row.language, "fr");
      assert.equal(new URL(row.sourceUrl).origin, "https://" + host);
      for (const url of Object.values(row.files)) {
        assert.equal(new URL(url).origin, "https://" + host);
        assert.ok(!files.has(url), url);
        files.add(url);
      }
    }
  }
});
