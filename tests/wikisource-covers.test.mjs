import test from "node:test";
import assert from "node:assert/strict";
import { searchCatalog, wikiCoverBatch } from "../server/catalog.mjs";

const thumb = "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/";
const url = thumb + "Book.djvu/page1-330px-Book.djvu.jpg";
const page = (pageid, title, extras = {}) => ({
  pageid,
  index: pageid,
  ns: 0,
  title,
  ...extras,
});
const thumbnail = (source) => ({ source, width: 330, height: 512 });
const image = (title, thumburl) => ({
  ns: 6,
  title,
  missing: true,
  known: true,
  imagerepository: "shared",
  imageinfo: [{ thumburl, thumbwidth: 330, thumbheight: 512 }],
});

async function query(t, language, pages, files = [], more = {}) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const endpoint = new URL(input);
    requests.push(endpoint);
    if (endpoint.searchParams.get("prop") === "imageinfo") {
      if (files instanceof Error) throw files;
      return Response.json({ query: { pages: files } });
    }
    return Response.json({
      query: { pages, searchinfo: { totalhits: pages?.length || 0 } },
      continue: more,
    });
  });
  const result = await searchCatalog({
    source: "wikisource",
    language,
    page: 2,
    q: "edition",
  });
  assert.deepEqual(result.errors, []);
  for (const request of requests) {
    assert.equal(request.origin, "https://" + language + ".wikisource.org");
    assert.equal(request.pathname, "/w/api.php");
    assert.equal(request.searchParams.get("maxlag"), "5");
  }
  return { ...result, requests };
}

test("one scan lookup covers multiple chapter hits and preserves generator rank and pagination", async (t) => {
  const title = "Austen - Pride and Prejudice, third edition, 1817.djvu";
  const chapter = (id, index) =>
    page(id, "Pride and Prejudice (1817)/Chapter " + index, {
      index,
      wordcount: 702,
      snippet: "<b>Jane</b> &amp; Elizabeth",
      templates: [{ ns: 104, title: "Page:" + title + "/" + (index + 10) }],
    });
  const result = await query(
    t,
    "en",
    [chapter(3, 2), chapter(12, 1)],
    [image("File:" + title, url + "?utm_source=en.wikisource.org")],
    { gsroffset: 24 },
  );
  assert.equal(result.requests.length, 2);
  const [search, info] = result.requests.map((r) => r.searchParams);
  assert.equal(search.get("generator"), "search");
  assert.equal(search.get("gsroffset"), "12");
  assert.equal(search.get("gsrnamespace"), "0");
  assert.equal(search.get("tlnamespace"), "104");
  assert.equal(info.get("titles"), "File:" + title);
  assert.equal(info.get("iiurlwidth"), "330");
  assert.equal(info.has("gsrsearch"), false);
  assert.equal(result.hasMore, true);
  assert.deepEqual(
    result.books.map((b) => b.id),
    ["wikisource:en:12", "wikisource:en:3"],
  );
  for (const b of result.books) {
    assert.equal(b.cover, url);
    assert.equal(
      b.coverSource,
      "https://en.wikisource.org/wiki/File:Austen_-_Pride_and_Prejudice%2C_third_edition%2C_1817.djvu",
    );
    assert.equal(b.description, "Jane & Elizabeth");
    assert.equal(b.wordCount, 702);
    assert.deepEqual(b.formats, ["TXT"]);
  }
});

test("Arabic cover metadata is used directly without a second request", async (t) => {
  const source = thumb + "Book.jpg/330px-Book.jpg";
  const result = await query(t, "ar", [
    page(1, "ألف ليلة وليلة (مؤسسة هنداوي، 2022)/الجزء الأول", {
      pageimage: "غلاف_ألف_ليلة_وليلة_(الجزء_الأول).jpg",
      thumbnail: thumbnail(source + "?utm_campaign=api"),
      templates: [
        { ns: 104, title: "صفحة:ألف ليلة وليلة (الجزء الأول).pdf/2" },
      ],
    }),
  ]);
  assert.equal(result.requests.length, 1);
  assert.equal(result.books[0].cover, source);
  assert.match(
    decodeURI(result.books[0].coverSource),
    /File:غلاف_ألف_ليلة_وليلة/,
  );
});

test("French file aliases resolve by file name, never response order or image-list pagination", async (t) => {
  const source = url.replace("thumb.wikimedia", "upload.wikimedia");
  const result = await query(
    t,
    "fr",
    [
      page(1, "Les Misérables/Tome 1", {
        images: [{ ns: 6, title: "Fichier:Hugo - Les Misérables Tome I.djvu" }],
      }),
      page(2, "Candide", {
        images: [{ ns: 6, title: "Fichier:Couverture Candide.jpg" }],
      }),
    ],
    [
      image(
        "Fichier:Couverture Candide.jpg",
        source.replace("upload.wikimedia.org", "upload.wikimedia.org.invalid"),
      ),
      image("Fichier:Hugo - Les Misérables Tome I.djvu", source),
    ],
    { imcontinue: "1|file" },
  );
  assert.equal(result.requests.length, 2);
  assert.equal(result.books[0].cover, source);
  assert.equal(result.books[1].cover, null);
  assert.equal(result.hasMore, false);
});

test("portraits, unrelated scans, ambiguous editions, landscape images and untrusted URLs stay unset", async (t) => {
  const result = await query(t, "en", [
    page(1, "Jane Austen", {
      pageimage: "Jane_Austen.jpg",
      thumbnail: thumbnail(url),
    }),
    page(2, "Mansfield Park", {
      images: [{ ns: 6, title: "File:Jane Austen.pdf" }],
    }),
    page(3, "Emma", {
      templates: [
        { ns: 104, title: "Page:Emma vol 1.pdf/5" },
        { ns: 104, title: "Page:Emma vol 2.pdf/5" },
      ],
    }),
    page(4, "Persuasion", {
      pageimage: "Cover_Persuasion.jpg",
      thumbnail: { source: url, width: 400, height: 200 },
    }),
    page(5, "Northanger Abbey", {
      pageimage: "Cover_Northanger_Abbey.jpg",
      thumbnail: thumbnail("https://evil.invalid/logo.jpg"),
    }),
    page(6, "Author:Jane Austen", {
      pageimage: "Cover_Jane_Austen.jpg",
      thumbnail: thumbnail(url),
    }),
    page(7, "Author:Other", { ns: 102 }),
  ]);
  assert.equal(result.requests.length, 1);
  assert.equal(result.books.length, 6);
  assert.ok(result.books.every((b) => b.cover === null && !b.coverSource));
});

test("optional thumbnail failures do not discard books", async (t) => {
  const result = await query(
    t,
    "en",
    [
      page(1, "Emma", {
        templates: [{ ns: 104, title: "Page:Austen - Emma.pdf/28" }],
      }),
    ],
    new Error("timeout"),
  );
  assert.equal(result.requests.length, 2);
  assert.equal(result.books[0].title, "Emma");
  assert.equal(result.books[0].cover, null);
});
test("empty search has no pages or extra cover request", async (t) => {
  const result = await query(t, "fr", undefined);
  assert.equal(result.requests.length, 1);
  assert.deepEqual(result.books, []);
  assert.equal(result.sources[0].count, 0);
});

test("saved records backfill only exact IDs and normalized titles without sending personal metadata", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const endpoint = new URL(input);
    requests.push(endpoint);
    if (endpoint.hostname === "ar.wikisource.org")
      return new Response(null, { status: 503 });
    if (endpoint.searchParams.get("prop") === "imageinfo") {
      return Response.json({
        query: { pages: [image("Fichier:Hugo - Les Misérables.djvu", url)] },
      });
    }
    return Response.json({
      query: {
        pages: [
          page(8, "Les Misérables", {
            templates: [
              { ns: 104, title: "Page:Hugo - Les Misérables.djvu/12" },
            ],
          }),
          page(9, "Candide", {
            pageimage: "Cover_Candide.jpg",
            thumbnail: thumbnail(url),
          }),
          page(10, "Les Misérables", {
            pageimage: "Couverture_Les_Misérables.jpg",
            thumbnail: thumbnail(url),
          }),
        ],
      },
    });
  });
  const results = await wikiCoverBatch([
    { id: "wikisource:fr:8", title: "Les Miserables", language: "fr" },
    { id: "wikisource:fr:9", title: "My private title", language: "fr" },
    { id: "wikisource:ar:12", title: "كتاب", language: "ar" },
    { id: "wikisource:fr:10", title: "Les Misérables", language: "en" },
    { id: "wikisource:fr:10|11", title: "Les Misérables", language: "fr" },
    { id: "local:123", title: "Other private title", language: "en" },
  ]);
  assert.deepEqual(results, [
    {
      id: "wikisource:fr:8",
      cover: url,
      coverSource:
        "https://fr.wikisource.org/wiki/File:Hugo_-_Les_Mis%C3%A9rables.djvu",
    },
  ]);
  assert.equal(requests.length, 3);
  const pageLookups = requests.filter((r) => r.searchParams.has("pageids"));
  assert.deepEqual(
    pageLookups.map((r) => r.searchParams.get("pageids")).sort(),
    ["12", "8|9"],
  );
  assert.ok(
    requests.every(
      (r) => !r.href.includes("private") && !r.searchParams.has("gsrsearch"),
    ),
  );
});

test("an aborted shelf batch does not start an upstream request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected request");
  });
  assert.deepEqual(
    await wikiCoverBatch(
      [
        {
          id: "wikisource:en:942",
          title: "Pride and Prejudice (1817)",
          language: "en",
        },
      ],
      AbortSignal.abort(),
    ),
    [],
  );
  assert.equal(fetch.mock.callCount(), 0);
});
