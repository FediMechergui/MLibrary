import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  fingerprint,
  indexDelta,
  publishIndexDelta,
} from "../server/index-deltas.mjs";
import { gutenbergBooks, openAccessBooks } from "../server/index-snapshots.mjs";

const updatedAt = "2026-09-24T00:00:00.000Z";
const row = (id) => [
  id,
  "Book " + id,
  ["en"],
  ["A. Writer"],
  ["Novel"],
  "2025",
];
const snapshot = {
  updatedAt,
  rows: Array.from({ length: 20 }, (_, i) => row(i + 1)),
};
const baseline = (entries) => ({
  version: "first",
  fingerprints: Object.fromEntries(
    [...entries].map((entry) => [entry.book.id, fingerprint(entry)]),
  ),
});
const manifest = baseline(gutenbergBooks(snapshot));
const encoded = (value) => gzipSync(JSON.stringify(value));

test("changes, additions and true deletions are relative to the bundled index", () => {
  const rows = snapshot.rows.slice(1).concat([row(21)]);
  rows[0] = row(2);
  rows[0][1] = "A corrected title";
  const delta = indexDelta("gutenberg", { rows, updatedAt }, manifest);
  assert.deepEqual(delta.removed, ["gutenberg:1"]);
  assert.deepEqual(
    delta.entries.map(({ book }) => book.id),
    ["gutenberg:2", "gutenberg:21"],
  );
  assert.equal(delta.version, "first");
  assert.equal(delta.updatedAt, updatedAt);
  assert.deepEqual(indexDelta("gutenberg", snapshot, manifest), {
    version: "first",
    updatedAt,
    entries: [],
    removed: [],
  });
});

test("open access publication retains repository identities and detects changes to extra ISBNs", async () => {
  const record = [
    "12",
    "Public book",
    "Author",
    ["fr"],
    "Subject",
    "Abstract",
    "CC BY",
    "https://library.oapen.org/bitstream/20.500.12657/42/1/file.pdf",
    "2025",
    "",
    "",
  ];
  const initial = baseline(openAccessBooks({ rows: [record] }));
  record[10] = "9780140328721";
  const writes = [];
  assert.equal(
    await publishIndexDelta(
      "openaccess",
      { updatedAt, rows: [record] },
      {
        read: async () => encoded(initial),
        storage: { set: async (...args) => writes.push(args) },
      },
    ),
    true,
  );
  assert.equal(writes.length, 1);
  const [key, bytes, options] = writes[0];
  assert.equal(key, "catalog/unified/openaccess.json.gz");
  assert.deepEqual(options.metadata, { version: "first", updatedAt });
  const delta = JSON.parse(gunzipSync(bytes));
  assert.deepEqual(delta.removed, []);
  assert.deepEqual(
    delta.entries.map((e) => e.book.id),
    ["doab:12", "oapen:42"],
  );
  assert.ok(delta.entries.every((e) => e.extra.includes("9780140328721")));
});

test("a 304 reuses stored Gutenberg metadata for a changed deployment and skips an up-to-date index", async () => {
  let current = { version: "previous", updatedAt };
  let reads = 0,
    writes = 0;
  const storage = {
    getMetadata: async () => ({ metadata: current }),
    get: async (key) => {
      assert.equal(key, "catalog/gutenberg/index.gz");
      reads++;
      return encoded(snapshot);
    },
    set: async (key, bytes, { metadata }) => {
      assert.equal(key, "catalog/unified/gutenberg.json.gz");
      assert.equal(JSON.parse(gunzipSync(bytes)).version, "first");
      current = metadata;
      writes++;
    },
  };
  for (let i = 0; i < 2; i++) {
    assert.equal(
      await publishIndexDelta("gutenberg", null, {
        storage,
        read: async () => encoded(manifest),
        lastSuccess: updatedAt,
      }),
      true,
    );
  }
  assert.equal(reads, 1);
  assert.equal(writes, 1);
});

test("damaged or truncated snapshots never overwrite a working search delta", async (t) => {
  t.mock.method(console, "error", () => {});
  let attempts = 0;
  const storage = {
    set: async () => {
      attempts++;
      throw Error("write failed");
    },
  };
  const read = async () => encoded(manifest);
  for (const rows of [
    snapshot.rows.slice(3),
    snapshot.rows.concat([row(3)]),
    snapshot.rows.concat([row("invalid")]),
    snapshot.rows.concat([[21, "", ["en"], [], []]]),
    Array(10021).fill(row(21)),
  ]) {
    assert.equal(
      await publishIndexDelta(
        "gutenberg",
        { rows, updatedAt },
        { storage, read },
      ),
      false,
    );
  }
  assert.equal(
    await publishIndexDelta("gutenberg", snapshot, {
      storage,
      read: async () => Buffer.from("invalid"),
    }),
    false,
  );
  assert.equal(attempts, 0);
  assert.equal(
    await publishIndexDelta("gutenberg", snapshot, { storage, read }),
    false,
  );
  assert.equal(attempts, 1);
});
