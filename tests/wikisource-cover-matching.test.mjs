import { test } from "node:test";
import assert from "node:assert/strict";
import { coverOptionsInput, matchingTitle } from "../server/covers.mjs";
import {
  automaticCover,
  coverBackfillRequest,
} from "../server/cover-backfill.mjs";

const request = (books, scope = "catalogue") =>
  coverBackfillRequest(
    new Request("https://example.test/api/cover-backfill?scope=" + scope, {
      method: "POST",
      body: JSON.stringify({ books }),
    }),
  ).then((response) => response.json());

test("cover searches normalize Wikisource placeholders and dated or inverted bylines", () => {
  const author = (name) =>
    coverOptionsInput(new URLSearchParams({ title: "A book", author: name }))
      .author;
  assert.equal(author("Wikisource"), "");
  assert.equal(author("Austen, Jane, 1775-1817"), "Jane Austen");
  assert.equal(matchingTitle("Le Père Goriot", "Le"), false);
  const original = {
    key: "/works/OL8W",
    title: "Les Misérables",
    author_name: ["Victor Hugo"],
    cover_i: 9,
    edition_count: 520,
  };
  const altered = {
    ...original,
    key: "/works/OL9W",
    cover_i: 10,
    edition_count: 2,
  };
  const match = automaticCover(
    { title: "Les Miserables", author: "Hugo, Victor, 1802-1885" },
    [altered, original],
  );
  assert.equal(match.coverSource, "https://openlibrary.org/works/OL8W");
});

test("a public Wikisource sitelink must identify the exact literary work before using another script", async (t) => {
  const books = ["مقدمة ابن خلدون", "عناوين متشابهة للغاية", "كتاب آخر"].map(
    (title, index) => ({
      id: "wikisource:ar:" + (1898 + index),
      title,
      author: index === 0 ? "ابن خلدون" : "Wikisource",
      language: "ar",
    }),
  );
  const value = (value) => ({ mainsnak: { datavalue: { value } } });
  const record = (title, type, id) => ({
    sitelinks: { arwikisource: { title } },
    claims: {
      P31: [value({ id: type })],
      P648: [
        value(id),
        value("bad_id"),
        { ...value("OL900W"), rank: "deprecated" },
      ],
    },
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const { hostname, searchParams } = new URL(url);
    calls.push(hostname);
    if (hostname === "www.wikidata.org") {
      assert.equal(searchParams.get("sites"), "arwikisource");
      return Response.json({
        entities: {
          Q1: record(books[0].title, "Q47461344", "OL1597257W"),
          Q2: record(books[1].title, "Q4167410", "OL28W"),
          Q3: record("عنوان غير مطابق", "Q7725634", "OL35W"),
        },
      });
    }
    const q = searchParams.get("q");
    assert.ok(q.includes('key:"/works/OL1597257W"'));
    assert.doesNotMatch(q, /OL28W|OL35W|OL900W|bad_id|wikisource/i);
    return Response.json({
      docs: [
        { key: "/works/OL1597257W", title: "The Muqaddimah", cover_i: 440215 },
        {
          key: "/works/OL28W",
          title: books[1].title,
          author_name: ["A writer"],
          cover_i: 21,
        },
        { key: "/works/OL35W", title: "Another volume", cover_i: 20 },
      ],
    });
  });
  const data = await request(books);
  assert.deepEqual(calls, ["www.wikidata.org", "openlibrary.org"]);
  assert.deepEqual(data.matches, [
    {
      id: books[0].id,
      cover: "https://covers.openlibrary.org/b/id/440215-L.jpg?default=false",
      coverSource: "https://openlibrary.org/works/OL1597257W",
    },
  ]);
});

test("unavailable Wikidata leaves ordinary batch matching available and excludes private titles", async (t) => {
  const books = [
    {
      id: "wikisource:en:20",
      title: "The Little Nightingale",
      author: "Wikisource",
      language: "en",
    },
    { id: "local:5", title: "A private title", author: "", language: "en" },
    {
      id: "wikisource:fr:52",
      title: "Le Père Goriot",
      author: "Honoré de Balzac",
      language: "fr",
    },
  ];
  const lookups = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(url).hostname === "www.wikidata.org") {
      lookups.push(new URL(url).searchParams.get("titles"));
      return new Response("Unavailable", { status: 503 });
    }
    return Response.json({
      docs: [
        {
          key: "/works/OL42W",
          title: books[0].title,
          author_name: ["A Writer"],
          cover_i: 123,
        },
        {
          key: "/works/OL52W",
          title: books[2].title,
          author_name: ["Honore de Balzac"],
          cover_i: 321,
        },
      ],
    });
  });
  const data = await request(books);
  assert.deepEqual(lookups, [books[0].title]);
  assert.deepEqual(
    data.matches.map((m) => m.id),
    [books[0].id, books[2].id],
  );
});

test("native Wikisource shelf thumbnails skip secondary searches and survive a partial outage", async (t) => {
  const book = {
    id: "wikisource:en:41",
    title: "The Printed Garden",
    author: "Wikisource",
    language: "en",
  };
  const cover =
    "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/The_Printed_Garden_cover.jpg/330px-The_Printed_Garden_cover.jpg";
  const lookups = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const { hostname, searchParams } = new URL(url);
    lookups.push([
      hostname,
      searchParams.get("pageids") || searchParams.get("q"),
    ]);
    if (hostname !== "en.wikisource.org")
      return new Response("Down", { status: 503 });
    return Response.json({
      query: {
        pages: [
          {
            ns: 0,
            pageid: 41,
            title: book.title,
            pageimage: "The_Printed_Garden_cover.jpg",
            thumbnail: { source: cover, width: 330, height: 512 },
          },
        ],
      },
    });
  });
  const response = await request(
    [
      book,
      { id: "local:8", title: "Unrelated", author: "A Writer", language: "en" },
    ],
    "shelf",
  );
  assert.deepEqual(lookups, [
    ["en.wikisource.org", "41"],
    ["openlibrary.org", '(title:"unrelated" AND author:"a writer")'],
  ]);
  assert.equal(response.matches.length, 1);
  assert.equal(response.matches[0].id, book.id);
  assert.equal(response.matches[0].cover, cover);
  assert.equal(response.attribution, "Wikisource");
});
