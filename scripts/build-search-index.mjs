import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { deflateRawSync, gzipSync, gunzipSync } from "node:zlib";
import { snapshotBooks } from "../server/index-snapshots.mjs";
import { SOURCES } from "../server/catalog.mjs";
import { blockSize, createTables, schema } from "../server/search-schema.mjs";
import { fingerprint } from "../server/index-deltas.mjs";

const dir = resolve("server/generated");
await mkdir(dir, { recursive: true });
const dest = resolve(dir, "search.sqlite");
const staging = dest + "." + process.pid + ".tmp";
const db = new DatabaseSync(staging);
const counts = Object.fromEntries(SOURCES.map((source) => [source, 0]));
const seen = new Set();
const changeSets = { gutenberg: {}, openaccess: {} };
const generation = createHash("sha256");
const pending = [];
let count = 0;
try {
  // The build never modifies the published database in place.
  db.exec(
    "PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536; BEGIN;",
  );
  const insert = createTables(db);
  const block = db.prepare("INSERT INTO blocks(payload) VALUES(?)");
  function flush() {
    if (!pending.length) return;
    block.run(
      deflateRawSync(Buffer.from(JSON.stringify(pending)), { level: 4 }),
    );
    pending.length = 0;
  }
  function add(entry) {
    const { book } = entry;
    if (
      !Object.hasOwn(counts, book.source) ||
      !book.id.startsWith(book.source + ":") ||
      !book.title ||
      !Array.isArray(book.authors) ||
      !Array.isArray(book.subjects) ||
      seen.has(book.id)
    )
      throw Error("Invalid or duplicate search edition " + book.id);
    seen.add(book.id);
    counts[book.source]++;
    const hash = fingerprint(entry);
    generation.update(hash);
    if (book.source === "gutenberg") changeSets.gutenberg[book.id] = hash;
    if (book.source === "doab" || book.source === "oapen")
      changeSets.openaccess[book.id] = hash;
    insert(++count, entry);
    pending.push(book);
    if (pending.length === blockSize) flush();
  }
  for await (const entry of snapshotBooks()) add(entry);
  const live = JSON.parse(
    gunzipSync(await readFile("server/data/live-search.json.gz")),
  );
  for (const book of live.books) if (!seen.has(book.id)) add({ book });
  flush();
  for (const [source, n] of Object.entries(counts))
    if (n === 0) throw Error("Missing searchable source " + source);
  const versions = {};
  for (const [name, fingerprints] of Object.entries(changeSets)) {
    const version = (versions[name] = createHash("sha256")
      .update(JSON.stringify(fingerprints))
      .digest("hex")
      .slice(0, 20));
    await writeFile(
      resolve(dir, "baseline-" + name + ".json.gz"),
      gzipSync(JSON.stringify({ version, fingerprints })),
    );
  }
  const meta = {
    schema,
    revision: generation.digest("hex").slice(0, 20),
    builtAt: new Date().toISOString(),
    records: count,
    counts,
    versions,
  };
  db.prepare("INSERT INTO metadata(value) VALUES(?)").run(JSON.stringify(meta));
  db.exec(
    "INSERT INTO terms(terms) VALUES('optimize'); CREATE INDEX bySource ON editions(source); COMMIT;",
  );
  if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
    throw Error("Search index failed integrity check");
} finally {
  db.close();
}
await rename(staging, dest);
console.log(
  "Indexed",
  count,
  "editions from",
  Object.keys(counts).length,
  "providers in",
  Math.ceil((await stat(dest)).size / 1048576),
  "MiB.",
);
