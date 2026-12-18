import assert from "node:assert/strict";
import test from "node:test";
import { groupBooks, normalizeIsbn } from "../shared/catalog-books.mjs";
import {
  searchCatalog,
  rankBooks,
  wikiBylines,
  validateSearch,
  sourceDirectory,
  discoveryPreview,
} from "../server/catalog.mjs";
import { standardRow, searchStandard } from "../server/standard-catalog.mjs";
import { hasOpenLicense } from "../server/reading.mjs";
import handler from "../server/api.mjs";
const row = (source, title, props = {}) => ({
  id: source + ":1",
  source,
  title,
  language: "fr",
  authors: ["Hugo, Victor, 1802-1885"],
  rights: source + " rights",
  sourceUrl: "https://" + source + ".example/book",
  ...props,
});
test("Wikisource bylines group editions only with supporting header metadata", () => {
  const wiki = (language, title, description) =>
    row("wikisource", title, {
      id: "wikisource:" + language + ":123",
      authors: ["Wikisource"],
      language,
      description,
    });
  const title = "Pride and Prejudice";
  const jane = row("archive", title, {
    language: "en",
    authors: ["Austen, Jane, 1775-1817"],
  });
  const english = wiki(
    "en",
    title,
    "Versions of Pride and Prejudice by\u00a0Jane Austen 123Pride and PrejudiceJane Austen Versions of this work",
  );
  const french = wiki(
    "fr",
    "Les Misérables",
    "1890. bookLes MisérablesVictor HugoGeorges Jeanniot",
  );
  const arabic = wiki(
    "ar",
    "المقدمة",
    "\u200bالمقدمة\u200b  المؤلف ابن خلدون  ويكي بيانات.",
  );
  const enriched = wikiBylines([
    english,
    jane,
    french,
    row("gutenberg", "Les Misérables"),
    arabic,
  ]);
  assert.equal(groupBooks(enriched).length, 3);
  assert.deepEqual(enriched[0].authors, ["Jane Austen"]);
  assert.deepEqual(enriched[2].authors, ["Victor Hugo"]);
  assert.deepEqual(enriched[4].authors, ["ابن خلدون"]);
  const prose = wiki(
    "en",
    title,
    "I read Pride and Prejudice by Jane Austen yesterday.",
  );
  assert.equal(groupBooks(wikiBylines([prose, jane])).length, 2);
  assert.equal(wikiBylines([french])[0], french);
});
test("title aliases surface the matching work ahead of partial matches", () => {
  const { q } = validateSearch(
    new URLSearchParams("q=8336332bf5877e3adbfb60ac70720cd5"),
  );
  const partial = row("wikisource", "Anti-monopoly law");
  const match = row("openlibrary", "Against Intellectual Monopoly");
  assert.deepEqual(rankBooks([partial, match], q), [match, partial]);
  assert.deepEqual(rankBooks([partial, match], ""), [partial, match]);
});
test("a cataloguer expansion of initials preserves the matching author", () => {
  const books = groupBooks([
    row("gutenberg", "The Time Machine", {
      authors: ["Wells, H. G. (Herbert George)"],
    }),
    row("standardebooks", "The Time Machine", { authors: ["H. G. Wells"] }),
  ]);
  assert.equal(books.length, 1);
  assert.equal(books[0].alternatives.length, 1);
});
test("search groups multilingual catalogue works without combining rights or losing formats", () => {
  const original = row("gutenberg", "Les Misérables", {
    access: "read",
    formats: ["TXT"],
  });
  const second = row("openlibrary", "Les misérables!", {
    authors: ["Victor Hugo"],
    access: "borrow",
  });
  const third = row("archive", "LES MISERABLES", { formats: ["PDF"] });
  const pageOne = groupBooks([second, original, second]);
  const more = groupBooks([...pageOne, third, ...pageOne]);
  assert.deepEqual(more, groupBooks([original, third, second]));
  assert.equal(more.length, 1);
  assert.equal(more[0].id, original.id);
  assert.equal(more[0].rights, original.rights);
  assert.deepEqual(more[0].formats, ["TXT"]);
  assert.equal(more[0].alternatives.length, 2);
  assert.equal(
    more[0].alternatives.find((b) => b.source === "archive").sourceUrl,
    third.sourceUrl,
  );
  assert.ok(!original.alternatives);
  assert.equal(
    groupBooks([
      row("a", "كِتَابُ التَّارِيخ", { language: "ar", authors: ["مُحَمَّد"] }),
      row("b", "كتاب الـتاريخ", { language: "ar", authors: ["محمد"] }),
    ]).length,
    1,
  );
});
test("same titles with different authors, volumes, translations, unknown authors or user files stay distinct", () => {
  const books = [
    row("a", "One"),
    row("b", "One", { authors: ["Different"] }),
    row("c", "One II"),
    row("d", "One", { language: "en" }),
    row("e", "One", { language: "und" }),
    row("f", "One", { authors: [] }),
    row("g", "One", { authors: [] }),
    row("local", "One"),
    row("h", "One", { authors: ["Anonymous"] }),
    row("i", "One", { authors: ["Anonymous"] }),
  ];
  assert.equal(groupBooks(books).length, books.length);
});
test("a later ISBN match can connect equivalent catalogue handles and earlier results", () => {
  assert.equal(normalizeIsbn("0-306-40615-2"), "9780306406157");
  assert.equal(normalizeIsbn("9780306406158"), null);
  const books = [
    row("a", "First", { isbn: ["0-306-40615-2"] }),
    row("b", "Second", { editionKey: "oapen:123" }),
    row("c", "Third", { isbn: ["9780306406157"], editionKey: "oapen:123" }),
  ];
  assert.equal(groupBooks(books)[0].alternatives.length, 2);
  assert.equal(
    groupBooks(books.map((b) => ({ ...b, isbn: ["invalid"] }))).length,
    2,
  );
});
test("search resolves known references locally, and no retired provider is accessible via its old endpoint", async (t) => {
  const external = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected network call");
  });
  assert.equal(
    validateSearch(
      new URLSearchParams("q=annas:8336332bf5877e3adbfb60ac70720cd5"),
    ).q,
    "Against intellectual monopoly",
  );
  for (const source of ["annas", "memory", "libgen"]) {
    assert.ok(!sourceDirectory.some((s) => s.id === source));
    for (const path of [
      "search?source=" + source,
      "content?id=" + source + ":" + "a".repeat(32),
      "file?source=" + source + "&id=foo&name=book.pdf&start=0&end=34",
    ]) {
      const result = await handler(
        new Request("https://example.org/api/" + path),
      );
      assert.equal(result.status, 400);
    }
  }
  assert.equal(external.mock.callCount(), 0);
});
test("Archive files require an explicit open license, never a substring or a lookalike URL", () => {
  for (const rights of [
    "Public Domain",
    "https://creativecommons.org/licenses/by-sa/4.0/",
    "http://creativecommons.org/publicdomain/zero/1.0/",
  ])
    assert.ok(hasOpenLicense({ rights }));
  for (const rights of [
    "not public domain",
    "public domain status unknown",
    "https://fakecreativecommons.org/licenses/by/4.0/",
    "https://creativecommons.org.evil.test/licenses/by/4.0/",
  ])
    assert.ok(!hasOpenLicense({ rights }));
});
test("Standard Ebooks index uses canonical public editions, and discovery respects all three reading languages", async () => {
  const sample = {
    name: "author_title",
    homepage: "https://standardebooks.org/ebooks/author/title",
    description:
      "Epub source for the Standard Ebooks edition of Title, by Author",
  };
  assert.deepEqual(standardRow(sample), ["author/title", "Title", "Author"]);
  for (const patch of [
    { archived: true },
    { fork: true },
    { name: "other_title" },
    { homepage: "https://somewhere.example/ebooks/author/title" },
  ])
    assert.equal(standardRow({ ...sample, ...patch }), null);
  assert.equal(
    searchStandard({ q: "Pride and Prejudice" }).books[0].id,
    "standardebooks:jane-austen/pride-and-prejudice",
  );
  for (const [lang, featured] of [
    ["ar", "openiti"],
    ["fr", "gallica"],
    ["en", "standardebooks"],
  ]) {
    const rails = await discoveryPreview(lang);
    assert.ok(rails[featured].books.length > 0);
    for (const [source, rail] of Object.entries(rails))
      assert.ok(
        rail.books.every(
          (book) => book.source === source && book.languages.includes(lang),
        ),
      );
  }
  const result = await searchCatalog({
    source: "all",
    q: "Pride and Prejudice",
    language: "en",
    lane: "indexed",
    page: 1,
  });
  const primary = result.books.find((book) => book.source === "standardebooks");
  assert.ok(primary.alternatives.some((book) => book.id === "gutenberg:1342"));
});
