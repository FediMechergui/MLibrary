import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  openstaxRow,
  readable,
  textbookRow,
  thothRow,
  worldbankRow,
} from "../scripts/collections-academic.mjs";

test("World Bank pairs full report formats and excludes forewords and other languages", () => {
  const stream = (id, name, description) => ({
    id,
    name,
    metadata: { "dc.description": [{ value: description }] },
  });
  const streams = [
    stream("foreword", "Foreword.pdf", "Foreword"),
    stream("translation", "japanese.pdf", "Full Book in Japanese"),
    stream("main", "Report.pdf", "Full Book"),
    stream("accessible", "Report.epub", "Accessible EPUB"),
  ];
  const original = {
    name: "ORIGINAL",
    _embedded: { bitstreams: { _embedded: { bitstreams: streams } } },
  };
  const item = {
    id: "report",
    name: "Report",
    metadata: {
      "dc.language.iso": [{ value: "en_US" }],
      "dc.rights": [{ value: "CC BY 3.0 IGO" }],
      "dc.title.subtitle": [{ value: "Subtitle" }],
      "dc.contributor.author": [{ value: "Last, First" }],
    },
    _embedded: { bundles: { _embedded: { bundles: [original] } } },
  };
  const row = worldbankRow(item);
  assert.equal(row.title, "Report: Subtitle");
  assert.deepEqual(row.authors, ["First Last"]);
  assert.match(row.files.pdf, /\/main\/content$/);
  assert.match(row.files.epub, /\/accessible\/content$/);
  item.metadata["dc.title"] = [{ value: "Título", language: "pt-PT" }];
  assert.equal(worldbankRow(item), undefined);
  delete item.metadata["dc.title"];
  streams.length = 2;
  assert.equal(worldbankRow(item), undefined);
});

test("OpenStax excludes non-live and sign-in titles, with only publisher-hosted PDFs", () => {
  const book = {
    meta: {
      slug: "biology",
      locale: "en",
      html_url: "https://openstax.org/details/books/biology",
    },
    title: "Biology",
    book_state: "live",
    book_subjects: [{ subject_name: "Science" }],
    authors: [
      { value: { name: "Editor" } },
      { value: { name: "Lead", senior_author: true } },
    ],
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    pdf_url: "https://assets.openstax.org/book.pdf",
  };
  assert.deepEqual(openstaxRow(book).authors, ["Lead"]);
  for (const override of [
    { book_state: "retired" },
    { require_login_message_text: "Sign in" },
    { pdf_url: "https://assets.openstax.org.attacker.invalid/book.pdf" },
  ]) {
    assert.equal(openstaxRow({ ...book, ...override }), undefined);
  }
});

test("Thoth uses publisher files and preserves edition license and language", () => {
  const url = "https://books.punctumbooks.com/10.21983/work.pdf";
  const work = {
    workId: "work",
    title: "A book",
    fullTitle: "A book: Volume one",
    languages: [{ languageCode: "FRA" }],
    doi: "https://doi.org/10.21983/work",
    license: "https://creativecommons.org/licenses/by/4.0/",
    publications: [
      {
        publicationType: "PDF",
        locations: [
          { fullTextUrl: "https://example.com/untrusted.pdf" },
          { fullTextUrl: url },
        ],
      },
    ],
    contributions: [{ fullName: "A Writer" }],
    subjects: [{ subjectType: "KEYWORD", subjectCode: "poetry" }],
  };
  const row = thothRow(work);
  assert.equal(row.title, work.fullTitle);
  assert.equal(row.language, "fr");
  assert.deepEqual(row.files, { pdf: url });
  assert.deepEqual(row.subjects, ["poetry"]);
  assert.equal(row.rights, work.license);
  assert.equal(thothRow({ ...work, license: null }), undefined);
  assert.equal(
    thothRow({
      ...work,
      license: "https://example.com/creativecommons.org/licenses/by/4.0/",
    }),
    undefined,
  );
  assert.equal(thothRow({ ...work, languages: [] }), undefined);
});

test("Open Textbook Library resolves Book of Proof and skips paid formats and landing pages", () => {
  const book = {
    "Otl id": "7",
    Title: "Book of Proof",
    Contributors: "Richard Hammack - Author",
    "Library URL": "https://open.umn.edu/opentextbooks/textbooks/book-of-proof",
    License: "Attribution-NoDerivs",
    "Type 1": "PDF",
    "Price 1": "$0.00",
    "URL 1": "https://richardhammack.github.io/BookOfProof/",
  };
  assert.deepEqual(textbookRow(book).files, {
    pdf: book["URL 1"] + "Main.pdf",
  });
  assert.equal(textbookRow({ ...book, "Price 1": "$9.99" }), undefined);
  assert.equal(
    textbookRow({ ...book, "URL 1": "https://richardhammack.github.io/" }),
    undefined,
  );
});

test("the publication probe rejects HTML, denied responses and redirects even at PDF URLs", async (t) => {
  const url = "https://books.openedition.org/oep/pdf/1645";
  const responses = [
    new Response("<html>Sign in</html>"),
    new Response("%PDF-", { status: 401 }),
    Response.redirect("https://example.com"),
    new Response("%PDF-1.7", { status: 206 }),
    new Response("PK\x03\x04".padEnd(64, "\x00")),
    new Response(
      "PK\x03\x04".padEnd(30, "\x00") + "mimetypeapplication/epub+zip",
    ),
  ];
  t.mock.method(globalThis, "fetch", async (target, options) => {
    assert.equal(target, url);
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Range, "bytes=0-63");
    return responses.shift();
  });
  for (const expected of [false, false, false, true])
    assert.equal(await readable(url, "pdf"), expected);
  assert.equal(await readable(url, "epub"), false);
  assert.equal(await readable(url, "epub"), true);
});

test("the five academic snapshots include tested editions and keep the OpenEdition chapter distinct", () => {
  const samples = {
    worldbank: {
      "7c5cd962-11ae-4101-8f3f-e15b86135f0e": "epub",
      "b1129d77-d257-4ea6-bad4-d90c35d6877a": "pdf",
    },
    openstax: { "psychology-2e": "pdf" },
    thoth: { "a21c9ef3-988d-4073-8e33-e209d5b715db": "pdf" },
    opentextbooks: { 7: "pdf" },
    openedition: { "oep-1645": "pdf", "oep-1635": "pdf" },
  };
  const seen = new Set();
  for (const [source, examples] of Object.entries(samples)) {
    const { rows } = JSON.parse(
      gunzipSync(readFileSync("server/data/" + source + ".collection.json.gz")),
    );
    for (const [key, type] of Object.entries(examples)) {
      const row = rows.find((r) => r.key === key);
      assert.ok(row?.files[type], source + " " + key);
      if (key === "oep-1645") assert.match(row.title, /chapter/i);
    }
    for (const row of rows) {
      assert.ok(row.rights);
      for (const file of Object.values(row.files)) {
        assert.equal(seen.has(file), false, file);
        seen.add(file);
      }
    }
  }
});
