import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  parseLibgenSearch,
  parseLibgenFile,
  searchLibgen,
  libgenDownloadUrl,
} from "../server/libgen.mjs";
import { communityId, communityLink } from "../server/community-parsers.mjs";
import { communityFileChunk } from "../server/community.mjs";
import { getContent } from "../server/content.mjs";
const id = "a422afa97f6e6728f67a2fc566c5e600";
const row = (hash, lang, format, title = "Classic &amp; book") =>
  `<tr><td><a href="edition.php?id=42">${title}</a><span>ignored badge</span></td><td>One, Author; Two, Author</td><td>Publisher</td><td>1900</td><td>${lang}</td><td>123</td><td>1 MB</td><td>${format}</td><td><a href="/ads.php?md5=${hash}">GET</a></td></tr>`;
const html = `<title>Library Genesis</title><table id="tablelibgen">${row(id, "English", "epub")}${row(id, "English", "epub")}${row("b".repeat(32), "French", "pdf")}${row("c".repeat(32), "Arabic", "epub")}${row("d".repeat(32), "Spanish", "pdf")}${row("e".repeat(32), "English", "mobi")}</table><script>new Paginator("top", 3, 25, 1, "page=")</script>`;

test("LibGen parses supported languages and formats, deduplicates exact files, and keeps upstream pagination", () => {
  const all = parseLibgenSearch(html);
  assert.equal(all.books.length, 3);
  assert.equal(all.books[0].title, "Classic & book");
  assert.deepEqual(all.books[0].authors, ["One, Author", "Two, Author"]);
  assert.equal(all.hasMore, true);
  const french = parseLibgenSearch(html, { language: "fr", page: 3 });
  assert.equal(french.count, 1);
  assert.equal(french.hasMore, false);
  assert.equal(french.books[0].language, "fr");
  assert.throws(
    () => parseLibgenSearch("<title>Welcome to nginx!</title>"),
    /unavailable/,
  );
  assert.deepEqual(
    parseLibgenSearch(
      '<title>Library Genesis</title><a href="/index.php?curtab=f">Files <span>0</span></a>',
    ),
    { books: [], count: 0, hasMore: false },
  );
});

test("LibGen search falls back after a broken mirror", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(new URL(url));
    return new Response(
      String(url).includes("libgen.la")
        ? "<title>Welcome to nginx!</title>"
        : html,
    );
  });
  const result = await searchLibgen({
    q: "Title / author",
    language: "ar",
    page: 2,
  });
  assert.equal(result.books.length, 1);
  assert.equal(calls[0].searchParams.get("req"), "Title / author");
  assert.equal(calls[1].hostname, "libgen.gl");
  assert.equal(calls[1].searchParams.get("page"), "2");
});

test("LibGen validates identifiers, exact edition identity, size, and each download redirect", () => {
  assert.equal(communityLink(`https://libgen.gl/file.php?md5=${id}`).id, id);
  assert.throws(() => communityId("libgen", "../secret"));
  assert.throws(() =>
    communityLink(`https://libgen.gl.evil.test/file.php?md5=${id}`),
  );
  const metadata = {
    42: {
      md5: id,
      extension: "epub",
      filesize: "100",
      editions: { 3: { e_id: "42" } },
    },
  };
  assert.equal(parseLibgenFile(metadata, id).editionId, "42");
  assert.throws(() => parseLibgenFile(metadata, "0".repeat(32)), /matching/);
  assert.equal(
    parseLibgenFile({ 42: { ...metadata[42], filesize: "999999999" } }, id)
      .size,
    999999999,
  );
  for (const filesize of ["0", "-1", "NaN", "1.5", "9007199254740992"])
    assert.throws(
      () => parseLibgenFile({ 42: { ...metadata[42], filesize } }, id),
      /valid size/,
    );
  const query = `md5=${id}&key=PUBLICLINK1234567`;
  assert.equal(
    libgenDownloadUrl(`https://cdn3.booksdl.lc/get.php?${query}`, id),
    true,
  );
  for (const url of [
    `http://cdn3.booksdl.lc/get.php?${query}`,
    `https://evil.test/get.php?${query}`,
    `https://cdn3.booksdl.lc.evil.test/get.php?${query}`,
    `https://user:pass@libgen.la/get.php?${query}`,
    `https://libgen.la/get.php?${query}&next=https://evil.test`,
    `https://libgen.la/get.php?md5=${"0".repeat(32)}&key=PUBLICLINK1234567`,
  ])
    assert.equal(libgenDownloadUrl(url, id), false);
});

function fixtureFetch(
  t,
  payload,
  { corrupt = false, redirect = "https://cdn3.booksdl.lc" } = {},
) {
  const hash = createHash("md5").update(payload).digest("hex");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (value, options) => {
    const url = new URL(value);
    calls.push(url.href);
    if (url.pathname === "/json.php") {
      if (url.searchParams.get("object") === "f")
        return Response.json({
          42: {
            md5: hash,
            extension: "pdf",
            filesize: String(payload.length),
            editions: { 1: { e_id: "42" } },
          },
        });
      return Response.json({
        42: {
          title: "A verified book",
          files: { 1: { md5: hash } },
          add: {
            1: { name_en: "Author", value: "Original Author" },
            2: { name_en: "Language", value: "fra" },
          },
        },
      });
    }
    if (url.pathname === "/ads.php")
      return new Response(
        `<a href="get.php?md5=${hash}&key=PUBLICLINK1234567">GET</a>`,
      );
    assert.equal(
      options.headers.Referer,
      `https://libgen.la/ads.php?md5=${hash}`,
    );
    if (url.hostname === "libgen.la")
      return new Response(null, {
        status: 307,
        headers: {
          Location: `${redirect}/get.php?md5=${hash}&key=PUBLICLINK1234567`,
        },
      });
    return new Response(
      corrupt
        ? Buffer.from(payload.toString().replace("test", "oops"))
        : payload,
      {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(payload.length),
        },
      },
    );
  });
  return { hash, calls };
}
test("LibGen downloads and verifies all bytes before returning a range", async (t) => {
  const payload = Buffer.from("%PDF-1.7\ntest exact edition\n%%EOF");
  const { hash, calls } = fixtureFetch(t, payload);
  const content = await getContent(`libgen:${hash}`);
  assert.equal(content.type, "remote");
  assert.equal(content.file.source, "libgen");
  assert.equal(content.file.id, hash);
  const result = await communityFileChunk("libgen", hash, "pdf", 0, 8);
  assert.equal(result.size, payload.length);
  assert.deepEqual(result.bytes, payload.subarray(0, 9));
  const before = calls.length;
  await communityFileChunk("libgen", hash, "pdf", 9, 16);
  assert.equal(calls.length, before);
});
test("LibGen rejects a same-size wrong file and an untrusted CDN redirect", async (t) => {
  const payload = Buffer.from("%PDF-1.7\ntest corruption\n%%EOF");
  let fixture = fixtureFetch(t, payload, { corrupt: true });
  await assert.rejects(
    communityFileChunk("libgen", fixture.hash, "pdf", 0, 20),
    /does not match/,
  );
  t.mock.restoreAll();
  fixture = fixtureFetch(t, Buffer.from("%PDF-1.7\ntest redirect\n%%EOF"), {
    redirect: "https://evil.test",
  });
  await assert.rejects(
    communityFileChunk("libgen", fixture.hash, "pdf", 0, 20),
    /Unsupported LibGen download/,
  );
  assert.ok(fixture.calls.every((url) => !url.includes("evil.test")));
});
test("Anna always uses free slow servers without calling LibGen or a paid API", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected external request");
  });
  const content = await getContent(`annas:${"f".repeat(32)}`);
  assert.equal(content.type, "source");
  assert.equal(content.available, false);
  assert.equal(
    content.url,
    `https://annas-archive.gd/slow_download/${"f".repeat(32)}/0/0`,
  );
  assert.equal(content.reason, "slow-download");
  assert.equal(fetch.mock.callCount(), 0);
});
test("LibGen respects rate limits without trying the other mirror", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response("", { status: 429 });
  });
  await assert.rejects(
    searchLibgen({ q: "rate limit" }),
    (error) => error.status === 429,
  );
  assert.equal(calls, 1);
});
