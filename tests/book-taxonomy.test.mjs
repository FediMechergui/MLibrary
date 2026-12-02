import test from "node:test";
import assert from "node:assert/strict";
import {
  meaningfulTags,
  bookTaxonomy,
  genreLabel,
} from "../shared/book-taxonomy.mjs";
import { bookTags, tagsInput } from "../server/book-tags.mjs";

test("all forty recovered AnyBooks preference labels map to supported genres", () => {
  const tags =
    "Art,Biography,Business,Chick Lit,Children's,Christian,Classics,Comics,Contemporary,Cookbooks,Crime,Education,Fantasy,Fiction,Gay and Lesbian,Graphic Novels,Historical Fiction,History,Horror,Humor and Comedy,Memoir,Music,Mystery,Nonfiction,Paranormal,Philosophy,Poetry,Psychology,Religion,Romance,Sex,Science,Science Fiction,Self Help,Suspense,Spirituality,Sports,Thriller,Travel,Young Adult".split(
      ",",
    );
  assert.equal(tags.length, 40);
  for (const tag of tags)
    assert.ok(
      meaningfulTags([tag]).some((found) =>
        bookTaxonomy.some((entry) => entry.label === found),
      ),
      tag,
    );
  assert.equal(meaningfulTags(["Science Fiction"]).includes("Science"), false);
});

test("genre normalization keeps specific themes, rejects housekeeping, and never invents dark romance", () => {
  assert.deepEqual(
    meaningfulTags([
      "Fiction / Romance / Dark",
      "Protected DAISY",
      "Vampires",
      "In library",
    ]),
    ["Vampires", "Dark romance", "Romance", "Fiction"],
  );
  assert.ok(
    meaningfulTags(["Dark romance", "Fiction", "Vampire fiction"]).includes(
      "Dark romance",
    ),
  );
  assert.equal(
    meaningfulTags(["Love stories", "Fiction"]).includes("Dark romance"),
    false,
  );
  assert.ok(
    meaningfulTags(["Thrillers -- Psychological", "Crime fiction"]).includes(
      "Crime",
    ),
  );
  assert.ok(
    meaningfulTags(["Révolution française", "Histoire"]).includes("Revolution"),
  );
  assert.ok(
    meaningfulTags(["مصاصو الدماء", "رومانسية مظلمة"]).includes("Vampires"),
  );
  assert.equal(genreLabel("Crime", "ar"), "الجريمة");
  assert.equal(genreLabel("My personal tag", "fr"), "My personal tag");
  assert.equal(
    new Set(bookTaxonomy.map((g) => g.id)).size,
    bookTaxonomy.length,
  );
  assert.ok(bookTaxonomy.length >= 50);
});

test("broad metadata triggers the second provider to find meaningful subgenres", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    if (String(url).includes("openlibrary.org"))
      return Response.json({
        docs: [
          {
            key: "/works/OL123W",
            title: "Theme matching fixture",
            author_name: ["Original Author"],
            subject: ["Fiction"],
          },
        ],
      });
    return Response.json({
      items: [
        {
          id: "fixture",
          volumeInfo: {
            title: "Theme matching fixture",
            authors: ["Original Author"],
            categories: ["Fiction / Thrillers / Psychological", "Vampires"],
          },
        },
      ],
    });
  });
  const result = await bookTags(
    tagsInput(
      new URLSearchParams({
        title: "Theme matching fixture",
        author: "Original Author",
      }),
    ),
  );
  assert.equal(calls, 2);
  assert.ok(result.tags.includes("Vampires"));
  assert.ok(result.tags.includes("Psychological thriller"));
  assert.equal(result.sources.length, 2);
});
