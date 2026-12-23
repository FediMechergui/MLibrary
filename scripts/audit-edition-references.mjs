// Opt-in live test for the public publisher copies. The archive is checked in
// memory. Its documents and links are never executed or extracted to disk.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import JSZip from "jszip";
import references from "../shared/edition-references.json" with { type: "json" };
import { publisherEdition } from "../shared/edition-lookup.mjs";

const base =
  process.env.AUDIT_BASE || "https://mlibrary-fedimechergui.netlify.app";
const norm = (value) =>
  value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
async function api(name, params) {
  const url = new URL("/api/" + name, base);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  assert.ok(response.ok, name + " returned " + response.status);
  return response;
}
async function verify([slug, title, author, ids]) {
  const book = publisherEdition(ids[0]);
  assert.equal(book.id, "standardebooks:" + slug);
  const info = await (
    await api("content", {
      id: book.id,
      language: "en",
      reader: "3",
      format: "auto",
    })
  ).json();
  assert.equal(info.type, "remote");
  assert.equal(info.format, "epub");
  assert.ok(info.url.startsWith(book.sourceUrl + "/downloads/"));
  const step = 1048576;
  const parts = [];
  let start = 0,
    total;
  do {
    const response = await api("file", {
      source: book.source,
      id: slug,
      start,
      end: start + step - 1,
    });
    const size = Number(response.headers.get("X-Book-Length"));
    total ??= size;
    assert.ok(Number.isSafeInteger(total) && total > 0 && total === size);
    const chunk = Buffer.from(await response.arrayBuffer());
    assert.equal(chunk.length, Math.min(total - start, step));
    parts.push(chunk);
    start += chunk.length;
  } while (start < total);
  const zip = await JSZip.loadAsync(Buffer.concat(parts), { checkCRC32: true });
  assert.equal(
    await zip.file("mimetype")?.async("text"),
    "application/epub+zip",
  );
  const opf = await zip.file(/\.opf$/i)[0].async("text");
  assert.ok(
    norm(opf).includes(norm(title)) && norm(opf).includes(norm(author)),
    "Unexpected title or author",
  );
  const chapters = zip.file(/\/text\/.*\.xhtml$/i);
  let characters = 0;
  for (const f of chapters)
    characters += (await f.async("text")).replace(/<[^>]*>/g, " ").length;
  assert.ok(characters > 10000, "Missing chapter content");
  console.log(
    "OK",
    slug,
    total,
    "bytes",
    chapters.length,
    "documents",
    characters,
    "characters",
  );
}
for (const row of references) {
  try {
    await verify(row);
  } catch (error) {
    console.error("FAIL", row[0], error.message);
    process.exitCode = 1;
  }
  await delay(1150);
}
