import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  decodeLiveSnapshot,
  LIVE_INDEX_KEY,
  refreshLiveIndex,
} from "../server/live-index-sync.mjs";

const hour = 3_600_000;
const archive = (id, language = "en") => ({
  source: "archive",
  id: "archive:" + id,
  sourceUrl: "https://archive.org/details/" + id,
  language,
  title: "Book " + id,
  authors: ["An Author"],
  rights: "Public Domain",
});
const snapshot = (books) =>
  gzipSync(JSON.stringify({ updatedAt: new Date(0).toISOString(), books }));
function store(bytes = null) {
  return {
    bytes,
    writes: 0,
    async get(key, options) {
      assert.equal(key, LIVE_INDEX_KEY);
      assert.equal(options.type, "arrayBuffer");
      return this.bytes;
    },
    async set(key, value) {
      assert.equal(key, LIVE_INDEX_KEY);
      this.writes++;
      this.bytes = value;
    },
  };
}
test("live refresh rotates editorial topics across languages and keeps each job bounded", async () => {
  const storage = store();
  const queries = [];
  for (let step = 0; step < 4; step++) {
    const seen = [];
    const result = await refreshLiveIndex({
      storage,
      now: step * hour,
      search: async (job) => {
        seen.push(job);
        return { books: [] };
      },
    });
    assert.deepEqual(result, { changed: false, records: 0 });
    const language = ["en", "fr", "ar", "en"][step];
    assert.deepEqual(
      seen.map((job) => job.source),
      [
        "wikisource",
        "archive",
        "openlibrary",
        ...(language === "ar" ? ["aco"] : []),
      ],
    );
    for (const job of seen) {
      assert.equal(job.language, language);
      assert.equal(job.lane, "live");
      assert.equal(job.page, 1);
      assert.ok(job.q);
    }
    queries.push(seen[0].q);
  }
  assert.notEqual(queries[0], queries[3]);
  assert.equal(storage.writes, 0);
});

test("successful records replace matching editions and retain siblings and previous unavailable sources", async () => {
  const storage = store(snapshot([archive("prior"), archive("repeat", "ar")]));
  const result = await refreshLiveIndex({
    storage,
    now: 2 * hour,
    search: async ({ source }) => {
      if (source === "openlibrary") throw Error("unavailable");
      if (source === "wikisource")
        return {
          books: [
            {
              id: "wikisource:ar:45",
              source,
              language: "ar",
              title: "كتاب",
              sourceUrl: "https://ar.wikisource.org/?curid=45",
              cover: "https://upload.wikimedia.org/cover.jpg?secret=private",
            },
          ],
        };
      if (source === "aco")
        return {
          books: [
            {
              id: "aco:aub_aco000123",
              source,
              language: "ar",
              title: "مشاهد",
              sourceUrl:
                "https://aco.dlib.nyu.edu/book/aub_aco000123/1?lang=ar",
            },
          ],
        };
      return {
        books: [
          {
            ...archive("repeat", "ar"),
            title: "New",
            token: "private",
            file: { url: "private" },
            access: "read",
            alternatives: [archive("sibling", "ar"), archive("repeat", "ar")],
          },
          archive("wrong-language"),
          archive("../bad", "ar"),
          {
            ...archive("wrong-host", "ar"),
            sourceUrl: "https://attacker.invalid/book",
          },
          { ...archive("private", "ar"), source: "local" },
        ],
      };
    },
  });
  assert.equal(storage.writes, 1);
  assert.equal(result.records, 5);
  assert.equal(result.updatedAt, new Date(2 * hour).toISOString());
  const raw = gunzipSync(storage.bytes).toString("utf8");
  assert.doesNotMatch(raw, /private|attacker|wrong-language|\.\.\/bad/);
  const { books } = decodeLiveSnapshot(storage.bytes);
  assert.deepEqual(
    books.map((b) => b.id),
    [
      "wikisource:ar:45",
      "archive:repeat",
      "archive:sibling",
      "aco:aub_aco000123",
      "archive:prior",
    ],
  );
  assert.equal(books[1].title, "New");
  assert.equal(books[1].access, "source");
});

test("a multilingual Open Library work remains a single unverified candidate", async () => {
  const storage = store();
  const search = async ({ source, language }) => ({
    books:
      source === "openlibrary"
        ? [
            {
              source,
              language,
              languages: ["en", "fr", "de"],
              id: "openlibrary:OL12345W",
              title: "A book",
              sourceUrl: "https://openlibrary.org/works/OL12345W",
              cover: "https://covers.openlibrary.org/b/id/123-M.jpg",
              access: "read",
              formats: ["PDF"],
              isbn: ["0-306-40615-2"],
            },
          ]
        : [],
  });
  for (const now of [0, hour]) await refreshLiveIndex({ storage, search, now });
  const { books } = decodeLiveSnapshot(storage.bytes);
  assert.equal(books.length, 1);
  assert.deepEqual(books[0].languages, ["en", "fr"]);
  assert.equal(books[0].access, "source");
  assert.deepEqual(books[0].formats, []);
  assert.deepEqual(books[0].isbn, ["9780306406157"]);
});

test("bad storage, malformed catalogues and provider errors cannot replace a prior good snapshot", async () => {
  const prior = snapshot([archive("old")]);
  const storage = store(prior);
  const search = async () => {
    throw Error("rate limited");
  };
  assert.deepEqual(await refreshLiveIndex({ storage, search }), {
    changed: false,
    records: 1,
  });
  assert.equal(storage.writes, 0);
  assert.equal(storage.bytes, prior);
  for (const invalid of [
    Buffer.from("bad gzip"),
    snapshot([{ id: "unknown" }]),
    snapshot([]),
  ]) {
    const broken = store(invalid);
    await assert.rejects(refreshLiveIndex({ storage: broken, search }));
    assert.equal(broken.writes, 0);
  }
  await assert.rejects(
    refreshLiveIndex({
      storage: {
        ...storage,
        get: async () => {
          throw Error("blob offline");
        },
      },
      search,
    }),
    /blob offline/,
  );
});

test("the live pool keeps recent entries per source and language without evicting other languages", async () => {
  const storage = store(
    snapshot([
      ...Array.from({ length: 1500 }, (_, i) => archive("b" + i)),
      archive("french", "fr"),
    ]),
  );
  const result = await refreshLiveIndex({
    storage,
    now: 0,
    search: async ({ source }) => ({
      books: source === "archive" ? [archive("new")] : [],
    }),
  });
  assert.equal(result.records, 1501);
  const { books } = decodeLiveSnapshot(storage.bytes);
  assert.equal(books[0].id, "archive:new");
  assert.equal(books.at(-1).id, "archive:french");
  assert.ok(!books.some((b) => b.id === "archive:b1499"));
  assert.ok(storage.bytes.byteLength <= 5 * 1024 * 1024);
});
