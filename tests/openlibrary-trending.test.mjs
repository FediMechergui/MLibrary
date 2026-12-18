import assert from "node:assert/strict";
import test from "node:test";
import api from "../server/api.mjs";
import { openLibraryWork, searchCatalog } from "../server/catalog.mjs";
import { createTrendingFeed } from "../server/trending.mjs";

const work = {
  key: "/works/OL123W",
  title: "A shared title",
  author_name: ["Ada Writer"],
  language: ["eng", "fre"],
  cover_i: 456,
  first_publish_year: 1905,
  ebook_access: "public",
  subject: ["Mystery", " MysteRy ", null, "Crime", "Mystery"],
  edition_count: 2,
  editions: {
    docs: [
      {
        key: "/books/OL456M",
        publisher: ["Test Press"],
        isbn: ["0-306-40615-2", "9780306406157", "1234567890"],
      },
    ],
  },
};

test("work-level metadata never promises a file or borrows an edition's citation", () => {
  const record = openLibraryWork(work, "fr");
  assert.equal(record.id, "openlibrary:OL123W");
  assert.equal(record.sourceUrl, "https://openlibrary.org/works/OL123W");
  assert.equal(record.cover, "https://covers.openlibrary.org/b/id/456-M.jpg");
  assert.equal(record.language, "fr");
  assert.deepEqual(record.languages, ["en", "fr"]);
  assert.equal(record.access, "source");
  assert.deepEqual(record.formats, []);
  assert.equal(record.year, 1905);
  assert.equal(record.editionCount, 2);
  assert.equal(record.isbn, undefined);
  assert.equal(record.publisher, undefined);
  assert.deepEqual(record.subjects, ["Mystery", "Crime"]);
  assert.equal(openLibraryWork(work, "ar"), null);
  for (const patch of [
    { language: [] },
    { language: "eng" },
    { language: ["spa"] },
    { key: "/works/OL123W?redirect=other" },
    { key: "/books/OL123M" },
    { key: "https://example.org/works/OL123W" },
    { title: " " },
  ])
    assert.equal(openLibraryWork({ ...work, ...patch }), null);
  const limited = openLibraryWork({
    ...work,
    ebook_access: "borrowable",
    cover_i: "../x",
    edition_count: 1,
  });
  assert.equal(limited.access, "borrow");
  assert.equal(limited.cover, null);
  assert.deepEqual(limited.isbn, ["9780306406157"]);
  assert.equal(limited.publisher, "Test Press");
  for (const editions of [
    { ...work.editions, numFound: 4 },
    { docs: [{ ...work.editions.docs[0], language: ["ara"] }] },
  ]) {
    const conflicting = openLibraryWork({
      ...work,
      edition_count: 1,
      editions,
    });
    assert.equal(conflicting.isbn, undefined);
    assert.equal(conflicting.publisher, undefined);
  }
});

test("daily trending and language variants share one fixed JSON feed and preserve order", async (t) => {
  const get = (query) =>
    api(new Request("https://mlibrary.example/api/trending" + query));
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(new URL(url));
    assert.equal(options.redirect, "error");
    assert.match(options.headers["User-Agent"], /MLibrary/);
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({
      works: [
        work,
        { ...work },
        { ...work, key: "/works/OL777W" },
        { ...work, key: "/works/OL2W", title: "كتاب", language: ["ara"] },
        { ...work, key: "/works/OL3W", title: "No language", language: [] },
        { ...work, key: "not-a-work" },
      ],
    });
  });
  assert.equal((await get("?language=xx")).status, 400);
  assert.equal(requests.length, 0);
  const results = await Promise.all(
    [
      "",
      "?language=fr",
      "?language=ar",
      "?language=all&url=https://example.org",
    ].map(get),
  );
  for (const result of results) {
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("Netlify-Vary"), "query=language");
    assert.match(result.headers.get("Cache-Control"), /max-age=900/);
  }
  const [all, fr, ar, alternate] = await Promise.all(
    results.map((r) => r.json()),
  );
  assert.deepEqual(all, alternate);
  assert.equal(all.sourceUrl, "https://openlibrary.org/trending/daily");
  assert.ok(Date.parse(all.updatedAt));
  assert.deepEqual(
    all.books.map((b) => b.title),
    ["A shared title", "كتاب"],
  );
  assert.equal(all.books[0].alternatives.length, 1);
  assert.equal(all.books[0].language, "en");
  assert.deepEqual(
    fr.books.map((b) => b.language),
    ["fr"],
  );
  assert.deepEqual(
    ar.books.map((b) => b.language),
    ["ar"],
  );
  assert.equal(
    (await (await get("?language=en")).json()).books[0].language,
    "en",
  );
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].origin + requests[0].pathname,
    "https://openlibrary.org/trending/daily.json",
  );
  assert.equal(requests[0].searchParams.get("limit"), "60");
  assert.equal(requests[0].searchParams.has("url"), false);
});

test("a malformed provider cannot replace the last snapshot or trigger a retry storm", async (t) => {
  let clock = Date.parse("2026-07-12T12:00:00Z");
  const hour = 3600000;
  let calls = 0;
  let saved;
  const storage = () => ({
    get: async () => saved,
    setJSON: async (_, value) => {
      saved = value;
    },
  });
  const options = { storage, now: () => clock };
  const initial = createTrendingFeed({
    ...options,
    load: async () => [openLibraryWork(work)],
  });
  const result = await initial();
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("<html>Unavailable</html>");
  });
  const cold = createTrendingFeed(options);
  assert.deepEqual(await cold(), result);
  assert.equal(calls, 0);
  clock += 4 * hour;
  const stale = await cold("fr");
  assert.equal(stale.updatedAt, result.updatedAt);
  assert.equal(stale.stale, true);
  assert.equal(stale.books[0].language, "fr");
  assert.equal((await cold()).stale, true);
  assert.equal(calls, 1);
  clock += 24 * hour;
  const expired = await cold();
  assert.equal(expired.stale, true);
  assert.equal(expired.updatedAt, null);
  assert.deepEqual(expired.books, []);
  assert.equal(calls, 2);
  assert.equal(saved.savedAt, Date.parse(result.updatedAt));
});

test("cache failure leaves a bounded list and a short-lived fallback on cold errors", async () => {
  const storage = () => {
    throw new Error("cache outage");
  };
  const unavailable = createTrendingFeed({
    storage,
    load: async () => {
      throw new Error("offline");
    },
  });
  assert.deepEqual((await unavailable()).books, []);
  let calls = 0;
  const available = createTrendingFeed({
    storage,
    load: async () => {
      calls++;
      return Array.from({ length: 30 }, (_, i) =>
        openLibraryWork({
          ...work,
          title: "Volume " + i,
          key: "/works/OL" + (i + 1) + "W",
        }),
      );
    },
  });
  assert.equal((await available()).books.length, 18);
  assert.equal((await available("ar")).books.length, 0);
  assert.equal(calls, 1);
});

test("single-provider search enriches publication details, federated search skips edition expansion", async (t) => {
  const fields = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    fields.push(new URL(url).searchParams.get("fields"));
    return Response.json({
      numFound: 2,
      docs: [
        { ...work, edition_count: 1 },
        { ...work, key: "/books/OL2M" },
      ],
    });
  });
  const query = {
    q: "test",
    language: "en",
    page: 1,
    lane: "live",
    excluded: ["wikisource", "archive"],
  };
  const single = await searchCatalog({ ...query, source: "openlibrary" });
  assert.equal(single.books.length, 1);
  assert.deepEqual(single.books[0].isbn, ["9780306406157"]);
  assert.equal(single.books[0].publisher, "Test Press");
  await searchCatalog({ ...query, source: "all" });
  assert.match(fields[0], /editions.isbn/);
  assert.doesNotMatch(fields[1], /editions/);
});
