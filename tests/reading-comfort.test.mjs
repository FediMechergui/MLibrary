import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  automaticCover,
  backfillCovers,
  coverBatchInput,
  coverBackfillRequest,
} from "../server/cover-backfill.mjs";
import { newerOpenAccessSnapshot } from "../server/openaccess-catalog.mjs";
import { deduplicateOpenAccessRows } from "../server/openaccess-feed.mjs";
test("catalogue exports deduplicate editions, merge languages and retain download links", () => {
  const rows = [
    ["1", "Book", "Author", ["en"], "", "", "CC-BY", ""],
    [
      "1",
      "Book",
      "Author",
      ["fr", "en"],
      "",
      "",
      "CC-BY",
      "https://example.org/book.pdf",
    ],
    ["2", "Another book", "Author", ["ar"], "", "", "CC-BY", ""],
  ];
  const result = deduplicateOpenAccessRows(rows);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0][3], ["en", "fr"]);
  assert.equal(result[0][7], "https://example.org/book.pdf");
  assert.deepEqual(rows[0][3], ["en"]);
});
const compiled = await build({
  entryPoints: ["src/lib/reading-habits.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { readingHabits, awardAchievements, addReadingInterval } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);
const state = (activity) => ({
  activity,
  shelf: {},
  marks: {},
  achievements: {},
});
test("streaks allow the current day to finish, respect gaps and preserve a historical best", () => {
  const value = state({
    "2026-11-28": 60,
    "2026-11-29": 120,
    "2026-11-30": 60,
    "2026-12-02": 59,
  });
  const now = new Date(2026, 11, 1, 12);
  assert.equal(readingHabits(value, now).streak, 3);
  assert.equal(readingHabits(value, new Date(2026, 11, 2, 12)).streak, 0);
  value.activity["2026-12-02"] = 60;
  assert.equal(readingHabits(value, new Date(2026, 11, 2, 12)).streak, 1);
  assert.equal(readingHabits(value, new Date(2026, 11, 2, 12)).best, 3);
});
test("reading intervals split at local midnight without adding time during a DST jump", () => {
  const old = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    assert.deepEqual(
      addReadingInterval(
        {},
        new Date(2026, 11, 1, 23, 59, 50).getTime(),
        new Date(2026, 11, 2, 0, 0, 5).getTime(),
      ),
      { "2026-12-01": 10, "2026-12-02": 5 },
    );
    assert.deepEqual(
      addReadingInterval(
        {},
        Date.parse("2026-03-08T01:59:50-05:00"),
        Date.parse("2026-03-08T03:00:05-04:00"),
      ),
      { "2026-03-08": 15 },
    );
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});
test("earned achievements survive deleted quotes and finished books", () => {
  let value = {
    ...state({ "2026-12-01": 3600 }),
    shelf: { book: { status: "finished" } },
    marks: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [i, { quoted: true }]),
    ),
  };
  value = awardAchievements(value, new Date(2026, 11, 2).getTime());
  assert.ok(
    value.achievements.firstBook &&
      value.achievements.tenQuotes &&
      value.achievements.hourRead,
  );
  const timestamp = value.achievements.firstBook;
  const next = awardAchievements(
    { ...value, shelf: {}, marks: {} },
    new Date(2026, 11, 3).getTime(),
  );
  assert.equal(next.achievements.firstBook, timestamp);
  assert.equal(next.achievements.tenQuotes, value.achievements.tenQuotes);
  assert.equal(awardAchievements(next), next);
});
test("automatic covers require a matching title and author and reject ambiguous authorless titles", () => {
  const doc = {
    key: "/works/OL1W",
    title: "The Quiet Garden",
    author_name: ["Anne Example"],
    cover_i: 123,
  };
  assert.ok(
    automaticCover({ title: "The Quiet Garden", author: "Example, Anne" }, [
      doc,
    ]),
  );
  assert.equal(
    automaticCover({ title: "The Quiet Garden", author: "Another Author" }, [
      doc,
    ]),
    null,
  );
  assert.equal(
    automaticCover(
      { title: "The Quiet Garden: Volume 2", author: "Anne Example" },
      [doc],
    ),
    null,
  );
  assert.equal(
    automaticCover({ title: "Garden", author: "" }, [
      { ...doc, title: "Garden" },
    ]),
    null,
  );
  assert.equal(
    automaticCover({ title: doc.title, author: "" }, [
      doc,
      { ...doc, author_name: ["Someone Else"] },
    ]),
    null,
  );
  assert.equal(
    automaticCover({ title: doc.title, author: "Anne Example" }, [
      { ...doc, cover_i: -1 },
    ]),
    null,
  );
});
test("missing covers use one batch lookup and cache results across library IDs", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    assert.equal(new URL(url).hostname, "openlibrary.org");
    assert.match(new URL(url).searchParams.get("q"), / OR /);
    return Response.json({
      docs: [
        {
          key: "/works/OL12W",
          title: "A Testing Orchard",
          author_name: ["Ellen Sample"],
          cover_i: 321,
        },
      ],
    });
  });
  const books = coverBatchInput({
    books: [
      {
        id: "one",
        title: "A Testing Orchard",
        author: "Ellen Sample",
        language: "en",
      },
      {
        id: "two",
        title: "A Different Orchard",
        author: "Ellen Sample",
        language: "en",
      },
    ],
  });
  assert.equal((await backfillCovers(books)).matches.length, 1);
  assert.equal(
    (await backfillCovers([{ ...books[0], id: "new-id" }])).matches[0].id,
    "new-id",
  );
  assert.equal(calls, 1);
});
test("cover batch route bounds input and supports Android cross-origin requests", async () => {
  const options = await coverBackfillRequest(
    new Request("https://example.org/api/cover-backfill", {
      method: "OPTIONS",
    }),
  );
  assert.equal(options.status, 204);
  assert.match(options.headers.get("Access-Control-Allow-Methods"), /POST/);
  for (const body of [
    "x".repeat(20001),
    JSON.stringify({ books: Array(9).fill({}) }),
    JSON.stringify({ books: [{ id: "x", title: "", author: "" }] }),
  ]) {
    const response = await coverBackfillRequest(
      new Request("https://example.org/api/cover-backfill", {
        method: "POST",
        body,
      }),
    );
    assert.equal(response.status, 400);
  }
});
test("a stale stored catalogue cannot hide a newer bundled expansion", () => {
  const bundled = {
    updatedAt: "2026-12-02T00:00:00Z",
    rows: Array(73000).fill([]),
  };
  assert.equal(
    newerOpenAccessSnapshot(bundled, {
      updatedAt: "2026-11-18T00:00:00Z",
      rows: Array(39000).fill([]),
    }),
    bundled,
  );
  assert.equal(
    newerOpenAccessSnapshot(bundled, {
      updatedAt: "2026-12-03T00:00:00Z",
      rows: [],
    }),
    bundled,
  );
  const newer = {
    updatedAt: "2026-12-03T00:00:00Z",
    rows: Array(74000).fill([]),
  };
  assert.equal(newerOpenAccessSnapshot(bundled, newer), newer);
});
