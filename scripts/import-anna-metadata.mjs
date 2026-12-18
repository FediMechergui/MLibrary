// Run offline with a local JSON or JSONL export you have permission to use.
// Only the file identifier and its bibliographic title survive this import.
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { createGunzip, gzipSync } from "node:zlib";
import {
  indexFile,
  maxIndexBytes,
  maxReferences,
  readReferenceIndex,
  referenceId,
  referenceTitle,
} from "../server/annas.mjs";

const [input, flag] = process.argv.slice(2);
if (
  !input ||
  !/\.(?:json|jsonl(?:\.gz)?)$/i.test(input) ||
  /:\/\/|^[/\\]{2}/.test(input)
)
  throw new Error(
    "Usage: node scripts/import-anna-metadata.mjs <local.json|local.jsonl[.gz]> [--limit=10000]",
  );
const limit =
  flag === undefined ? 10_000 : Number(/^--limit=(\d+)$/.exec(flag)?.[1]);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxReferences)
  throw new Error("Limit must be 1–100000");

function parseMetadata(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Do not echo excerpts of a private export in errors.
    throw new Error(
      "Malformed metadata JSON. The previous index was preserved.",
    );
  }
}

async function reference(row) {
  const raw = row?._source ?? row;
  const file = raw?.file_unified_data;
  const identifiers = [
    row?._id,
    row?.id,
    row?.md5,
    raw?._id,
    raw?.id,
    raw?.md5,
    file?.md5,
    file?.md5_best,
  ]
    .filter((value) => value != null)
    .map(referenceId);
  const id = identifiers[0];
  if (!id || identifiers.some((value) => value !== id)) return null;
  let title =
    file?.title_best || raw?.search_only_fields?.search_title || raw?.title;
  if (typeof title !== "string" || title.length > 4096) return null;
  if (/[<&]/.test(title)) {
    const { parseHTML } = await import("linkedom");
    const { document } = parseHTML("<html><body>" + title + "</body></html>");
    document
      .querySelectorAll("script,style")
      .forEach((element) => element.remove());
    title = document.body.textContent;
  }
  const text = referenceTitle(title);
  return text ? [id, text] : null;
}

// Bound an unterminated line before parsing. readline alone buffers until a newline.
async function* jsonLines() {
  const source = createReadStream(input);
  const stream = /\.gz$/i.test(input) ? source.compose(createGunzip()) : source;
  const maxLine = 4 * 1024 * 1024;
  let parts = [],
    size = 0;
  for await (const chunk of stream) {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const part = chunk.subarray(start, end < 0 ? chunk.length : end);
      size += part.length;
      if (size > maxLine) throw new Error("Metadata row exceeds 4 MiB");
      parts.push(part);
      if (end < 0) break;
      const line = Buffer.concat(parts, size).toString("utf8").trim();
      parts = [];
      size = 0;
      if (line) yield parseMetadata(line);
      start = end + 1;
    }
  }
  const last = Buffer.concat(parts, size).toString("utf8").trim();
  if (last) yield parseMetadata(last);
}

async function* rows() {
  if (/\.json$/i.test(input)) {
    if ((await stat(input)).size > maxIndexBytes)
      throw new Error("Use streaming JSONL for large metadata exports");
    const data = parseMetadata(await readFile(input, "utf8"));
    yield* Array.isArray(data) ? data : [data];
  } else {
    yield* jsonLines();
  }
}

const titles = existsSync(indexFile) ? readReferenceIndex() : {};
let indexed = Object.keys(titles).length,
  imported = 0,
  rejected = 0,
  duplicates = 0;
for await (const row of rows()) {
  const entry = await reference(row);
  if (!entry) {
    rejected++;
    continue;
  }
  const [id, title] = entry;
  if (titles[id] !== undefined) {
    if (titles[id] === title) duplicates++;
    else rejected++;
    continue;
  }
  if (++indexed > maxReferences)
    throw new Error("Reference index exceeds capacity");
  titles[id] = title;
  if (++imported >= limit) break;
}
if (!imported && !duplicates) throw new Error("No valid references found");
if (imported) {
  const data = JSON.stringify(titles);
  if (Buffer.byteLength(data) > maxIndexBytes)
    throw new Error("Reference index exceeds capacity");
  const temporary = indexFile + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, gzipSync(data), { flag: "wx" });
    await rename(temporary, indexFile);
  } finally {
    await unlink(temporary).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}
console.log(JSON.stringify({ imported, rejected, duplicates, indexed }));
