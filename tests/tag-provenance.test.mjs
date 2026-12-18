import test from "node:test";
import assert from "node:assert/strict";
import { bookTags, matchingBook, tagsInput } from "../server/book-tags.mjs";
import {
  meaningfulTags,
  genreLabel,
  tagSourcesFor,
} from "../shared/book-taxonomy.mjs";

test("topics respect Arabic normalization, French subject forms, and overlapping labels", () => {
  assert.ok(meaningfulTags(["روايــات بُوليسيّة"]).includes("Mystery"));
  assert.ok(
    meaningfulTags(["الذكاء الاصطناعي"]).includes("Artificial intelligence"),
  );
  assert.equal(genreLabel("Gothic fiction", "fr"), "Roman gothique");
  assert.equal(genreLabel("Middle grade", "ar"), "أدب الناشئة");
  assert.ok(
    meaningfulTags(["Romans historiques"]).includes("Historical fiction"),
  );
  assert.deepEqual(meaningfulTags(["Non-fiction"]), ["Nonfiction"]);
  assert.equal(meaningfulTags(["Roman Empire"]).includes("Fiction"), false);
  assert.ok(meaningfulTags(["Roman"]).includes("Fiction"));
  assert.deepEqual(meaningfulTags([null, "", 5, "Protected DAISY"]), []);
  assert.equal(
    meaningfulTags(Array.from({ length: 500 }, (_, n) => "topic " + n)).length,
    12,
  );
});

test("provider matching handles inverted names, dates and ISBN equivalence without conflating different ISBNs", () => {
  const requested = tagsInput(
    new URLSearchParams({
      title: "A Test",
      author: "Wells, H. G. (Herbert George), 1866-1946",
    }),
  );
  assert.equal(requested.author, "H. G. Wells");
  assert.ok(
    matchingBook(requested, { title: "A Test", authors: ["H. G. Wells"] }),
  );
  const input = { ...requested, isbn: "0-306-40615-2" };
  assert.ok(matchingBook(input, { isbn: ["9780306406157"] }));
  assert.equal(
    matchingBook(input, {
      title: "A Test",
      authors: ["H. G. Wells"],
      isbn: ["9780141439518"],
    }),
    false,
  );
});

test("each topic lists only the records that supplied it, without leaking search terms", async (t) => {
  const input = tagsInput(
    new URLSearchParams({
      title: "Attribution fixture",
      author: "Test Author",
    }),
  );
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(url).hostname === "openlibrary.org")
      return Response.json({
        docs: [
          {
            key: "/works/OL90W",
            title: input.title,
            author_name: [input.author],
            subject: ["Fiction"],
          },
          {
            key: "/works/OL91W",
            title: input.title,
            author_name: ["Not the author"],
            subject: ["Fantasy"],
          },
        ],
      });
    return Response.json({
      items: [
        {
          id: "unit_test-57",
          volumeInfo: {
            title: input.title,
            authors: [input.author],
            categories: ["Thrillers / Psychological"],
          },
        },
      ],
    });
  });
  const result = await bookTags(input);
  assert.equal(result.partial, false);
  assert.equal(result.sources.length, 2);
  assert.deepEqual(result.sources[0], {
    name: "Open Library",
    url: "https://openlibrary.org/works/OL90W",
    tags: ["Fiction"],
  });
  assert.equal(
    result.sources[1].url,
    "https://books.google.com/books?id=unit_test-57",
  );
  assert.ok(result.sources[1].tags.includes("Psychological thriller"));
  assert.ok(!result.sources[1].tags.includes("Fiction"));
  assert.ok(!result.tags.includes("Fantasy"));
});

test("same-author adaptations cannot add their topics to a more widely published original", async (t) => {
  const input = tagsInput(
    new URLSearchParams({
      title: "The Manor",
      author: "Alex Writer",
    }),
  );
  const common = { title: input.title, author_name: [input.author] };
  t.mock.method(globalThis, "fetch", async (url) => {
    const fields = new URL(url).searchParams.get("fields").split(",");
    assert.ok(!fields.includes("isbn"));
    assert.ok(fields.includes("edition_count"));
    return Response.json({
      docs: [
        {
          ...common,
          key: "/works/OL90W",
          edition_count: 8,
          subject: ["Children"],
        },
        {
          ...common,
          key: "/works/OL91W",
          edition_count: 95,
          subject: ["Gothic fiction"],
        },
        {
          ...common,
          title: input.title + ": A study guide",
          key: "/works/OL92W",
          edition_count: 99,
          subject: ["Education"],
        },
      ],
    });
  });
  const result = await bookTags(input);
  assert.equal(result.partial, false);
  assert.deepEqual(
    result.sources.map((s) => s.url),
    ["https://openlibrary.org/works/OL91W"],
  );
  assert.ok(result.tags.includes("Gothic fiction"));
  assert.ok(!result.tags.includes("Children"));
  assert.ok(!result.tags.includes("Education"));
});

test("unknown, malformed or tampered backup references cannot become tag links", () => {
  const valid = {
    name: "Open Library",
    url: "https://openlibrary.org/works/OL3W",
    tags: ["History"],
  };
  const invalid = [
    null,
    { ...valid, tags: null },
    { ...valid, tags: ["Crime"] },
    { ...valid, name: "Google Books" },
    { ...valid, url: "javascript:alert(1)" },
    { ...valid, url: valid.url + "?title=private" },
    { ...valid, url: "https://openlibrary.org.example/works/OL3W" },
    {
      ...valid,
      name: "Google Books",
      url: "https://books.google.com/books?id=x&title=private",
    },
  ];
  assert.deepEqual(tagSourcesFor(invalid, ["History"]), []);
  assert.deepEqual(tagSourcesFor([valid, valid], ["History", "Romance"]), [
    valid,
  ]);
});
