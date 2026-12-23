import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { gutenbergBooks } from "./gutenberg.mjs";
import { openAccessBooks } from "./openaccess-catalog.mjs";
import { store } from "./storage.mjs";

const groups = {
  gutenberg: { books: gutenbergBooks, id: /^gutenberg:[1-9]\d{0,6}$/ },
  openaccess: { books: openAccessBooks, id: /^(doab|oapen):\d{1,10}$/ },
};
const maxBytes = 12 * 1024 * 1024;

// Hash the normalized public card and its extra searchable terms together so
// changes to titles, rights, alternate headings and formats all reach search.
export function fingerprint(entry) {
  return createHash("sha256")
    .update(JSON.stringify(entry))
    .digest("hex")
    .slice(0, 20);
}

// Compare to the deployed index every time, so a missing intermediate refresh
// cannot strand earlier additions or accidentally revive a deleted edition.
export function indexDelta(group, snapshot, { version, fingerprints }) {
  if (
    !Object.hasOwn(groups, group) ||
    !version ||
    typeof version !== "string" ||
    !Array.isArray(snapshot?.rows) ||
    !Number.isFinite(Date.parse(snapshot.updatedAt))
  )
    throw Error("Invalid index or snapshot");
  const { books, id } = groups[group];
  const ids = Object.keys(fingerprints);
  if (!ids.length || snapshot.rows.length > ids.length + 10000)
    throw Error("Invalid snapshot size");
  const counts = new Map();
  for (const key of ids) {
    if (!id.test(key) || !/^[a-f0-9]{20}$/.test(fingerprints[key]))
      throw Error("Invalid index fingerprint");
    const source = key.split(":")[0];
    counts.set(source, (counts.get(source) || 0) + 1);
  }
  const entries = [];
  const seen = new Set();
  let bytes = 0;
  for (const entry of books(snapshot)) {
    const { book } = entry;
    if (
      seen.has(book.id) ||
      !id.test(book.id) ||
      !book.title?.trim() ||
      !Array.isArray(book.languages) ||
      !book.languages.includes(book.language) ||
      !["en", "fr", "ar"].includes(book.language) ||
      !book.authors.every((a) => typeof a === "string") ||
      !book.subjects.every((s) => typeof s === "string")
    )
      throw Error("Invalid or duplicate edition");
    seen.add(book.id);
    if (fingerprints[book.id] === fingerprint(entry)) continue;
    bytes += Buffer.byteLength(JSON.stringify(entry));
    if (entries.length >= 10000 || bytes > maxBytes)
      throw Error("Too many changed editions");
    entries.push(entry);
  }
  const removed = ids.filter((key) => !seen.has(key));
  if (
    removed.length > 5000 ||
    [...counts].some(
      ([source, total]) =>
        removed.filter((key) => key.startsWith(source + ":")).length >
        total / 10,
    )
  )
    throw Error("Refusing an incomplete catalogue refresh");
  return { version, updatedAt: snapshot.updatedAt, removed, entries };
}

// This is a secondary search accelerator. Failure leaves the last good
// blob untouched and must not turn a successful primary feed into a failure.
export async function publishIndexDelta(
  group,
  snapshot,
  { storage, read = readFile, lastSuccess } = {},
) {
  try {
    if (!Object.hasOwn(groups, group)) throw Error("Invalid index group");
    const target = storage ?? store();
    const key = "catalog/unified/" + group + ".json.gz";
    const encoded = await read(
      "server/generated/baseline-" + group + ".json.gz",
    );
    const baseline = JSON.parse(
      gunzipSync(encoded, { maxOutputLength: maxBytes }),
    );
    if (!snapshot && group === "gutenberg") {
      // A new deployment may change the baseline between two upstream 304s.
      // Reuse the persisted feed only when it matches the last successful sync.
      if (!lastSuccess) return false;
      const current = await target.getMetadata?.(key);
      if (
        current?.metadata?.version === baseline.version &&
        current.metadata.updatedAt === lastSuccess
      )
        return true;
      const bytes = await target.get("catalog/gutenberg/index.gz", {
        type: "arrayBuffer",
      });
      if (!bytes) return false;
      snapshot = JSON.parse(
        gunzipSync(Buffer.from(bytes), { maxOutputLength: 64 * 1024 * 1024 }),
      );
      if (snapshot.updatedAt !== lastSuccess)
        throw Error("Incomplete stored catalogue");
    }
    const delta = indexDelta(group, snapshot, baseline);
    const data = JSON.stringify(delta);
    if (Buffer.byteLength(data) > maxBytes)
      throw Error("Oversize catalogue delta");
    await target.set(key, gzipSync(data), {
      metadata: { version: delta.version, updatedAt: delta.updatedAt },
    });
    return true;
  } catch (error) {
    console.error(
      "Search index refresh retained previous data for",
      group,
      error.message,
    );
    return false;
  }
}
