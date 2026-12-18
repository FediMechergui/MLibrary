import assert from "node:assert/strict";
import test from "node:test";
import { standardBook, standardFileChunk } from "../server/standardebooks.mjs";

const host = "https://standardebooks.org";
function publisher(t, path, download) {
  const page = host + "/ebooks/" + path;
  const file = "/ebooks/" + path + "/downloads/sample.epub";
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url === page)
      return new Response(
        '<h1 property="schema:name">Example</h1><a class="epub" href="' +
          file +
          '">EPUB</a>',
      );
    return download(url, options, file);
  });
}
function thankYou(url) {
  return new Response(
    '<html><head><meta http-equiv="refresh" content="0; url=' +
      url +
      '"/></head></html>',
    {
      headers: { "Content-Type": "application/xhtml+xml; charset=utf-8" },
    },
  );
}

test("a public publisher refresh preserves the exact range and does not expose a temporary URL", async (t) => {
  const path = "example/refresh";
  const part = Buffer.from([80, 75, 3, 4, 20, 0, 0, 0]);
  const calls = [];
  publisher(t, path, (url, options, file) => {
    assert.equal(options.headers.Range, "bytes=0-7");
    calls.push(url);
    if (url === host + file + "?source=download")
      return thankYou(file + "?download-token=publisher.abc123");
    assert.equal(url, host + file + "?download-token=publisher.abc123");
    return new Response(part, {
      status: 206,
      headers: {
        "Content-Type": "application/epub+zip",
        "Content-Range": "bytes 0-7/31000",
      },
    });
  });
  assert.deepEqual(await standardFileChunk(path, 0, 7), {
    bytes: part,
    size: 31000,
  });
  assert.equal(calls.length, 2);
  assert.equal((await standardBook(path)).content.url, calls[0]);
});

test("a complete EPUB response is reused for later bounded ranges", async (t) => {
  const path = "example/whole";
  const bytes = Buffer.concat([
    Buffer.from([80, 75, 3, 4]),
    Buffer.alloc(1050000, 7),
  ]);
  let downloads = 0;
  publisher(t, path, () => {
    downloads++;
    return new Response(bytes, {
      headers: {
        "Content-Length": String(bytes.length),
        "Content-Type": "application/epub+zip",
      },
    });
  });
  assert.deepEqual(await standardFileChunk(path, 0, 9), {
    bytes: bytes.subarray(0, 10),
    size: bytes.length,
  });
  assert.deepEqual(await standardFileChunk(path, 1048576, 2097151), {
    bytes: bytes.subarray(1048576),
    size: bytes.length,
  });
  await assert.rejects(
    standardFileChunk(path, bytes.length, bytes.length + 7),
    /range/,
  );
  assert.equal(downloads, 1);
});

test("the download page cannot redirect to another host, file, credentialed URL, or a chain of pages", async (t) => {
  const path = "example/reject";
  let target;
  let calls = 0;
  publisher(t, path, () => {
    calls++;
    return thankYou(target);
  });
  const file =
    "/ebooks/" + path + "/downloads/sample.epub?download-token=example";
  for (target of [
    "https://example.invalid" + file,
    "https://user@standardebooks.org" + file,
    file.replace("sample", "other"),
    file + "&other=1",
    file + "#fragment",
  ]) {
    const before = calls;
    await assert.rejects(standardFileChunk(path, 0, 7), /valid EPUB download/);
    assert.equal(calls - before, 1);
  }
  target = file;
  const before = calls;
  await assert.rejects(standardFileChunk(path, 0, 7), /page instead/);
  assert.equal(calls - before, 2);
});

test("corrupt ranges and incomplete or mislabeled whole files never populate the cache", async (t) => {
  const path = "example/invalid";
  const data = Buffer.from([80, 75, 3, 4, 20, 0, 0, 0]);
  const responses = [
    new Response("not epub", {
      status: 206,
      headers: { "Content-Range": "bytes 0-7/8" },
    }),
    new Response(data, {
      status: 206,
      headers: { "Content-Range": "bytes 1-8/9" },
    }),
    new Response(data, { headers: { "Content-Length": "10" } }),
    new Response("<html>not a file</html>", {
      headers: { "Content-Type": "application/epub+zip" },
    }),
  ];
  publisher(t, path, () => responses.shift());
  await assert.rejects(standardFileChunk(path, 0, 7), /EPUB file/);
  await assert.rejects(standardFileChunk(path, 0, 7), /range/);
  await assert.rejects(standardFileChunk(path, 0, 7), /Incomplete/);
  await assert.rejects(standardFileChunk(path, 0, 7), /valid book file/);
  assert.equal(responses.length, 0);
});
