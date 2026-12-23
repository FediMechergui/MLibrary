import test from "node:test";
import assert from "node:assert/strict";
import api from "../server/api.mjs";
import { getContent } from "../server/content.mjs";

const work = "gutenberg:345";
const primary = "https://www.gutenberg.org/ebooks/345";
const textUrl = "https://www.gutenberg.org/cache/epub/345/pg345.txt";
const mirror = "https://mirror.cs.odu.edu/gutenberg-epub/345/pg345";
const rights = (id = "345") =>
  `<pgterms:ebook rdf:about="ebooks/${id}"><dcterms:rights>Public domain in the USA.</dcterms:rights></pgterms:ebook>`;
const book = `The Project Gutenberg eBook of Dracula
Release date: October 1, 1995 [eBook #345]
*** START OF THE PROJECT GUTENBERG EBOOK DRACULA ***
Test content
*** END OF THE PROJECT GUTENBERG EBOOK DRACULA ***`;

test("Gutenberg's canonical redirect must stay on its own generated RDF for this edition", async (t) => {
  const target = "https://www.gutenberg.org/cache/epub/345/pg345.rdf";
  let location = target;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url === primary + ".rdf") return Response.redirect(location, 302);
    if (url === target) return new Response(rights());
    if (url === textUrl) return new Response(book);
    throw Error("Unexpected endpoint");
  });
  assert.equal((await getContent(work)).text, book);
  assert.deepEqual(requests.splice(0), [primary + ".rdf", target, textUrl]);
  for (const url of [
    target.replace("345.rdf", "3456.rdf"),
    target.replace("www.gutenberg.org", "example.org"),
  ]) {
    location = url;
    await assert.rejects(getContent(work), { status: 302 });
    assert.deepEqual(requests.splice(0), [primary + ".rdf"]);
  }
});

test("a missing generated text uses the university copy under the same Gutenberg edition", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url, options.redirect]);
    if (url === primary + ".rdf") return new Response(rights());
    if (url === textUrl) return new Response(null, { status: 404 });
    if (url === mirror + ".txt") return new Response(book);
    throw Error("Unexpected address");
  });
  const result = await getContent(work);
  assert.equal(result.type, "text");
  assert.equal(result.text, book);
  assert.equal(result.sourceUrl, primary);
  assert.match(result.attribution, /Old Dominion University/);
  assert.deepEqual(requests, [
    [primary + ".rdf", "manual"],
    [textUrl, "manual"],
    [mirror + ".txt", "manual"],
  ]);
});

test("a transient metadata error requires mirror rights and exact ID even in a probe", async (t) => {
  let metadata = rights("34");
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url === primary + ".rdf") return new Response(null, { status: 503 });
    if (url === mirror + ".rdf") return new Response(metadata);
    if (url === mirror + ".txt") return new Response(book);
    throw Error("Unexpected address");
  });
  const probe = async () =>
    (
      await api(
        new Request("https://example.test/api/content?id=" + work + "&probe=1"),
      )
    ).json();
  for (const xml of [
    rights("34"),
    rights().replace("Public domain in the USA.", "Unknown"),
  ]) {
    metadata = xml;
    assert.deepEqual(await probe(), { type: "source", available: false });
    assert.deepEqual(requests.splice(0), [primary + ".rdf", mirror + ".rdf"]);
  }
  metadata = rights();
  assert.deepEqual(await probe(), { type: "verified", format: "text" });
  assert.deepEqual(requests, [
    primary + ".rdf",
    mirror + ".rdf",
    mirror + ".txt",
  ]);
});

test("explicit denials, HTML and redirects do not trigger fallback", async (t) => {
  const requests = [];
  let result;
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url === primary + ".rdf") return new Response(rights());
    return result;
  });
  for (const response of [
    new Response("Verify", { headers: { "Content-Type": "text/html" } }),
    ...[302, 401, 403].map((status) => new Response(null, { status })),
  ]) {
    result = response;
    await assert.rejects(getContent(work));
    assert.deepEqual(requests.splice(0), [primary + ".rdf", textUrl]);
  }
});

test("the university mirror cannot return another book, a login form, invalid UTF-8 or a truncated file", async (t) => {
  let copy;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === primary + ".rdf") return new Response(rights());
    if (url === textUrl) return new Response(null, { status: 502 });
    return new Response(copy);
  });
  for (const value of [
    book.replace("#345", "#3456"),
    "<html>" + book + "</html>",
    Buffer.concat([Buffer.from(book), Buffer.from([255])]),
    book.split("*** END OF")[0],
  ]) {
    copy = value;
    await assert.rejects(getContent(work), /readable book text/);
  }
});

test("publisher throttling never switches hosts", async (t) => {
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 429 }),
  );
  await assert.rejects(getContent(work), { status: 429 });
  assert.equal(fetch.mock.callCount(), 1);
});
