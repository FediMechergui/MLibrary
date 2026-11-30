import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  normalizeAnna,
  searchAnna,
  discoveryPreview,
  annaContent,
} from "../server/annas.mjs";
import {
  parseMemoryRecord,
  memoryFileUrl,
  searchMemory,
} from "../server/memory.mjs";
import { communityContent, communityFileChunk } from "../server/community.mjs";
import { communityLink } from "../server/community-parsers.mjs";
const id = "976737d4-071b-5469-8323-f63e02102152";
const row = {
  _id: id,
  title: "A public edition",
  authors: ["Author"],
  languages: ["fra"],
  library_url: "/files/library/",
  cover_url: "Book/cover.jpg",
  formats: [{ format: "epub", dir_path: "Book/", file_name: "Book.epub" }],
};
test("Anna title feed never invents author, language or download access", () => {
  const b = normalizeAnna({ md5: "a".repeat(32), title: "A title" });
  assert.equal(b.language, "und");
  assert.deepEqual(b.authors, []);
  assert.equal(b.access, "source");
  assert.deepEqual(b.formats, []);
  assert.equal(annaContent("a".repeat(32)).available, false);
  assert.throws(() =>
    normalizeAnna({ md5: "../../private", title: "invalid" }),
  );
  assert.ok(discoveryPreview().annas.count >= 1);
  assert.ok(
    searchAnna({ q: "intellectual monopoly", language: "en" }).books.some((b) =>
      b.title.toLowerCase().includes("intellectual monopoly"),
    ),
  );
});
test("Memory metadata preserves language and permits only exact publisher files", () => {
  const { book, downloads } = parseMemoryRecord(row);
  assert.equal(book.language, "fr");
  assert.equal(book.access, "source");
  assert.equal(communityLink(book.sourceUrl).id, id);
  assert.equal(downloads.length, 1);
  for (const url of [
    "http://library.memoryoftheworld.org/files/x.pdf",
    "https://evil.test/files/x.pdf",
    "https://library.memoryoftheworld.org/files/%2e%2e/private.pdf",
    "https://library.memoryoftheworld.org/files/a.pdf?token=private",
    "https://library.memoryoftheworld.org.evil.test/files/a.pdf",
  ])
    assert.equal(memoryFileUrl(url), false);
  assert.throws(() =>
    parseMemoryRecord({ ...row, library_url: "https://evil.test/files/" }),
  );
});
test("Memory search filters locally without fabricating language counts or pagination", async () => {
  const saved = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return Response.json({
      _items: [row, { ...row, _id: id.replace(/^9/, "8"), languages: ["ara"] }],
      _meta: { total: 100 },
    });
  };
  try {
    const result = await searchMemory({
      q: "Author / title",
      language: "fr",
      page: 2,
    });
    assert.equal(result.count, 1);
    assert.equal(result.hasMore, true);
    assert.match(calls[0], /Author%20%2F%20title\?offset=48/);
  } finally {
    globalThis.fetch = saved;
  }
});
test("Memory complete download strips URL fragments and rejects challenge HTML", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("/book/"))
      return Response.json({ ...row, _id: id.replace(/^9/, "7") });
    assert.equal(options.headers.Referer.includes("#"), false);
    return new Response("<html>verification</html>", {
      headers: { "Content-Type": "text/html" },
    });
  };
  try {
    await assert.rejects(
      communityFileChunk("memory", id.replace(/^9/, "7"), "epub", 0, 1023),
      /webpage/,
    );
  } finally {
    globalThis.fetch = saved;
  }
});
test("Memory's null-items empty result is a successful empty search", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({ _items: null, _meta: { total: 0 } });
  try {
    const result = await searchMemory({ q: "القرآن", language: "ar" });
    assert.deepEqual(result.books, []);
    assert.equal(result.hasMore, false);
  } finally {
    globalThis.fetch = saved;
  }
});
const bundled = await build({
  entryPoints: ["src/lib/reader-collection.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { combinePassages, markFragments } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);
test("multi-page quotes retain distinct chapter/page anchors and deduplicate repeats", () => {
  const a = {
      text: "First",
      anchor: { type: "text", chapter: "one", page: 0, start: 0, end: 5 },
    },
    b = {
      text: "Second",
      anchor: { type: "text", chapter: "two", page: 0, start: 0, end: 6 },
    };
  const combined = combinePassages([a, b, a]);
  assert.equal(combined.fragments.length, 2);
  assert.match(combined.text, /First\n\n\[…\]\n\nSecond/);
  const marks = markFragments([{ ...combined, id: "mark-1", color: "sage" }]);
  assert.equal(marks[1].anchor.chapter, "two");
  assert.equal(marks[1].id, "mark-1");
  assert.throws(
    () => combinePassages([{ ...a, text: "x".repeat(20001) }]),
    /limit/,
  );
});
