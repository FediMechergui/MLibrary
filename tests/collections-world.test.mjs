import test from "node:test";
import assert from "node:assert/strict";
import { getAco, parseAcoResults, searchAco } from "../server/aco-catalog.mjs";
import {
  commonsEdition,
  exportEdition,
  hindawiRows,
  storyList,
  wellcomeEdition,
} from "../scripts/collections-world.mjs";
import {
  collectionContent,
  collectionIndex,
  searchCollection,
} from "../server/collections.mjs";

test("NYU parses Arabic records with transliterations and requires a matching public scan", async () => {
  const markup = `<div class="resultsnum"><span class="numfound">1,010</span></div>
  <div class="item-list"><div class="item">
    <div class="flexcol" lang="en"><div class="md_title"><a href="https://aco.dlib.nyu.edu/book/nyu_aco000123/1">Collected Works</a></div></div>
    <div class="flexcol" lang="ar"><div class="md_title"><a>المجموعة الكاملة</a></div><a class="md_author">جبران</a></div>
    <a class="pdf-button" href="http://mc.dlib.nyu.edu/files/books/nyu_aco000123/nyu_aco000123_lo.pdf">PDF</a>
  </div></div>`;
  const result = parseAcoResults(markup);
  assert.equal(result.count, 1010);
  assert.equal(result.hasMore, true);
  assert.equal(result.rows[0].title, "المجموعة الكاملة");
  assert.deepEqual(result.rows[0].authors, ["جبران"]);
  assert.ok(result.rows[0].subjects.includes("Collected Works"));
  assert.equal(new URL(result.rows[0].files.pdf).protocol, "https:");
  assert.equal(parseAcoResults(markup, 101).hasMore, false);
  assert.equal(
    parseAcoResults(markup.replace("_lo.pdf", "_hi.pdf")).rows.length,
    0,
  );
  assert.equal(await getAco("../nyu_aco000123"), null);
  assert.equal((await searchAco({ q: "test", language: "fr" })).rows.length, 0);
});

test("Hindawi only trusts publisher IDs and unambiguous author credits", () => {
  const edition = {
    title: "كتاب",
    category: "أدب",
    link: "https://www.hindawi.org/books/12345678/",
  };
  const other = { ...edition, link: "https://invalid.example/books/12345678/" };
  const credit = {
    title: edition.title,
    category: edition.category,
    author: "الكاتب",
  };
  const results = hindawiRows([edition, other], [], [credit]);
  assert.equal(results.length, 1);
  assert.equal(
    results[0].files.pdf,
    "https://downloads.hindawi.org/books/12345678.pdf",
  );
  assert.deepEqual(results[0].authors, [credit.author]);
  assert.deepEqual(hindawiRows([edition], [], [credit, credit])[0].authors, []);
});

test("only open, licensed single-volume PDF records enter the Wellcome index", () => {
  const location = {
    url: "https://iiif.wellcomecollection.org/presentation/v2/b21417167",
    locationType: { id: "iiif-presentation" },
    license: { id: "pdm", label: "Public Domain Mark" },
    accessConditions: [{ status: { id: "open" } }],
  };
  const item = {
    id: "a6ca2372",
    title: "Book / Author.",
    languages: [{ id: "fre" }],
    items: [{ locations: [location] }],
  };
  assert.equal(
    wellcomeEdition(item).files.pdf,
    "https://iiif.wellcomecollection.org/pdf/b21417167",
  );
  assert.equal(
    wellcomeEdition({ ...item, items: [...item.items, ...item.items] }),
    null,
  );
  location.accessConditions[0].status.id = "restricted";
  assert.equal(wellcomeEdition(item), null);
});

test("Commons strips HTML and tracking, and skips unlicensed files", () => {
  const info = {
    url: "https://upload.wikimedia.org/wikipedia/commons/4/4e/book.pdf?utm_source=test",
    extmetadata: {
      Artist: { value: "<b>Author</b>" },
      LicenseShortName: { value: "CC BY 4.0" },
    },
  };
  const page = { ns: 6, pageid: 39, title: "File:Book.pdf", imageinfo: [info] };
  const row = commonsEdition(page, "en");
  assert.equal(
    row.files.pdf,
    "https://upload.wikimedia.org/wikipedia/commons/4/4e/book.pdf",
  );
  assert.deepEqual(row.authors, ["Author"]);
  delete info.extmetadata.LicenseShortName;
  assert.equal(commonsEdition(page, "en"), null);
});

test("Wikisource excludes redirects and ambiguous titles, and exports the specific edition", () => {
  const page = {
    ns: 0,
    pageid: 1234,
    length: 450,
    title: "Fables de La Fontaine (éd. 1874)/Le Corbeau et le Renard",
  };
  const url = new URL(exportEdition(page, "fr").files.epub);
  assert.equal(url.searchParams.get("page"), page.title.replaceAll(" ", "_"));
  assert.equal(url.searchParams.get("format"), "epub-3");
  for (const fields of [
    { redirect: true },
    { title: "Le Corbeau et le Renard" },
    { pageprops: { disambiguation: "" } },
    { ns: 102 },
  ])
    assert.equal(exportEdition({ ...page, ...fields }, "fr"), null);
});

test("Storybooks matches language and retains each story's actual download slug", async () => {
  const page =
    '<div class="card"><div class="card-header"><a href="/stories/ar/0087/"><h3 class="card-title">أحب أن أقرأ</h3></a></div></div>';
  assert.equal(storyList(page, "ar").get("0087").title, "أحب أن أقرأ");
  assert.equal(storyList(page, "fr").size, 0);
  const tall = await collectionContent("storybooks", "en-0001");
  assert.ok(tall.url.endsWith("/en-0001_tall.pdf"));
  const bilingual = await collectionContent("storybooks", "ar-fr-0087");
  assert.ok(bilingual.url.endsWith("/0087_read-bilingual_ar-fr.pdf"));
});

test("issued catalogues expose searchable, unique reader files for the trial editions", async () => {
  const samples = [
    ["aco", "جبران", "nyu_aco000123", "ar"],
    ["commons", "ألف ليلة وليلة", "145368767", "ar"],
    ["hindawi", "الشهاب الراصد", "86869064", "ar"],
    ["storybooks", "أحب أن أقرأ", "ar-0087", "ar"],
    ["storybooks", "أحب أن أقرأ", "ar-fr-0087", "fr"],
    ["wellcome", "Qanuncah", "b21417167", "ar"],
    ["wsexport", "Le Corbeau et le Renard", "fr-1876579", "fr"],
    ["wsexport", "الأدب والأخلاق", "ar-115146", "ar"],
    ["wsexport", "موطني", "ar-162759", "ar"],
  ];
  for (const source of new Set(samples.map((row) => row[0]))) {
    const { entries, byId } = collectionIndex(source);
    assert.equal(entries.length, byId.size);
    assert.equal(
      new Set(entries.map((e) => Object.values(e.row.files)[0])).size,
      entries.length,
    );
  }
  for (const [source, q, id, language] of samples) {
    const { books } = await searchCollection({ source, language, q });
    assert.ok(
      books.some((book) => book.id === source + ":" + id),
      source + " · " + q,
    );
    const content = await collectionContent(source, id);
    assert.equal(content.type, "remote");
    assert.equal(content.format, source === "wsexport" ? "epub" : "pdf");
    assert.equal(content.file.id, id);
  }
});
