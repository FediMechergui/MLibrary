import test from "node:test";
import assert from "node:assert/strict";
import {
  bookTags,
  tagsInput,
  matchingBook,
  cleanSubjects,
} from "../server/book-tags.mjs";
test("tag matching rejects the wrong author and filters catalogue housekeeping labels", () => {
  assert.equal(
    matchingBook(
      { title: "A Test", author: "Haruki Murakami" },
      { title: "A Test: An edition", authors: ["Murakami, Haruki"] },
    ),
    true,
  );
  assert.equal(
    matchingBook(
      { title: "A Test", author: "Someone Else" },
      { title: "A Test", authors: ["Murakami, Haruki"] },
    ),
    false,
  );
  assert.deepEqual(
    cleanSubjects([
      "Fiction",
      "fiction",
      "Protected DAISY",
      "In library",
      "Roman",
      "أدب",
    ]),
    ["Fiction", "Roman", "أدب"],
  );
  assert.throws(
    () => tagsInput(new URLSearchParams({ title: "test", work: "../secret" })),
    /Invalid/,
  );
});
test("tags fall back to Google Books and concurrent lookups share cached results", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    if (String(url).includes("openlibrary.org"))
      return Response.json({ docs: [] });
    assert.equal(new URL(url).searchParams.has("key"), false);
    return Response.json({
      items: [
        {
          id: "sample",
          volumeInfo: {
            title: "Metadata test",
            authors: ["Test Author"],
            categories: ["Fiction / Fantasy"],
          },
        },
      ],
    });
  });
  const input = tagsInput(
    new URLSearchParams({ title: "Metadata test", author: "Test Author" }),
  );
  const results = await Promise.all([bookTags(input), bookTags(input)]);
  assert.deepEqual(results[0].tags, ["Fantasy", "Fiction"]);
  await bookTags(input);
  assert.equal(calls, 2);
});
