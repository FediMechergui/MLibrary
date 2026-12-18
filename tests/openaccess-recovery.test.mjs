import test from "node:test";
import assert from "node:assert/strict";
import {
  approvedFile,
  openAccessContent,
  openAccessFileChunk,
  parseOpenAccessRecord,
} from "../server/openaccess.mjs";

const publisher =
  "https://mts.intechopen.com/storage/books/123/authors_book/authors_book.pdf";
const linked = "https://library.oapen.org/bitstream/20.500.12657/104/1/doc.pdf";
const license = "https://creativecommons.org/licenses/by/4.0/";
function record(id, urls, rights = license, doi = "") {
  return `<record><header><identifier>oai:directory.doabooks.org:20.500.12854/${id}</identifier></header>
    <metadata><dc:title>Test edition</dc:title><dc:language>eng</dc:language>
    <oaire:licenseCondition uri="${rights}"></oaire:licenseCondition>
    <oapen:identifierdoi>${doi}</oapen:identifierdoi>
    ${urls.map((url) => "<dc:identifier>" + url + "</dc:identifier>").join("")}
    </metadata></record>`;
}

test("only exact, explicitly licensed publisher URLs are accepted from DOAB", () => {
  const doi = "10.11647/OBP.1234";
  const book = "https://www.openbookpublishers.com/" + doi + ".pdf";
  const parse = (rights, identifier) =>
    parseOpenAccessRecord(
      "doab",
      "1",
      record("1", [publisher, publisher, book], rights, identifier),
    );
  assert.deepEqual(
    parse(license, "https://doi.org/" + doi).downloads.map((file) => file.url),
    [publisher, book],
  );
  assert.deepEqual(
    parse(license, "10.11647/OBP.4321").downloads.map((file) => file.url),
    [publisher],
  );
  for (const rights of [
    "open access",
    "all rights reserved",
    "https://creativecommons.org/licenses/fake/4.0/",
  ]) {
    assert.deepEqual(parse(rights, doi).downloads, []);
  }
  for (const file of [
    publisher + "?redirect=other",
    publisher.replace("mts.", "other."),
    publisher.replace("/123/", "/private/"),
    publisher.replace("/123/", "/tmp/../123/"),
    "https://intech-files.s3.amazonaws.com/secret.pdf",
    "https://www.logos-verlag.de/ebooks/closed/978-3-8325-5962-5.pdf",
  ])
    assert.equal(approvedFile(file), null);
});

test("independent approved publisher files use the verified direct route and share metadata requests", async (t) => {
  const requests = [];
  const data = Buffer.from("%PDF-1.7");
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "manual");
    requests.push(String(url));
    if (String(url).includes("/oai/request"))
      return new Response(record("101", [linked, publisher]));
    assert.equal(String(url), publisher);
    return new Response(data, {
      status: 206,
      headers: { "Content-Range": "bytes 0-7/2500" },
    });
  });
  const [a, b] = await Promise.all([
    openAccessContent("doab", "101"),
    openAccessContent("doab", "101"),
  ]);
  assert.equal(a.url, publisher);
  assert.deepEqual(a, b);
  assert.deepEqual(a.file, { source: "doab", id: "101", format: "pdf" });
  assert.deepEqual(await openAccessFileChunk("doab", "101", "pdf", 0, 7), {
    size: 2500,
    bytes: data,
  });
  assert.equal(requests.length, 2);
});

test("a denied linked version stays a source record, never a raw bitstream, and a later retry can recover", async (t) => {
  let granted = false;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(String(url));
    if (new URL(url).hostname === "directory.doabooks.org")
      return new Response(record("102", granted ? [publisher] : [linked]));
    assert.equal(new URL(url).pathname, "/oai/request");
    return new Response("Access denied", { status: 403 });
  });
  const content = await openAccessContent("doab", "102");
  assert.equal(content.type, "source");
  assert.equal(content.reason, "restricted");
  assert.equal(
    content.url,
    "https://directory.doabooks.org/handle/20.500.12854/102",
  );
  assert.equal(content.available, false);
  assert.match(content.attribution, /creativecommons/);
  granted = true;
  assert.equal((await openAccessContent("doab", "102")).url, publisher);
  assert.equal(requests.length, 3);
});

test("blocked repository metadata preserves the canonical import route and never returns HTML as a book", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("<!DOCTYPE html><html>Check access</html>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
  );
  const content = await openAccessContent("oapen", "103");
  assert.equal(content.type, "source");
  assert.equal(content.reason, "restricted");
  assert.equal(
    content.url,
    "https://library.oapen.org/handle/20.500.12657/103",
  );
  assert.equal(content.file, undefined);
});
