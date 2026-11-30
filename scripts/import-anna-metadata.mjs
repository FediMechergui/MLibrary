// Import a local Anna JSON record or JSONL export into our own bounded index.
// No account keys, protected search endpoints or book files are requested.
import { createReadStream } from "node:fs";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createGunzip, gzipSync, gunzipSync } from "node:zlib";
import { createInterface } from "node:readline";
import { normalizeAnna } from "../server/annas.mjs";
const input = process.argv[2];
if (!input)
  throw new Error(
    "Usage: node scripts/import-anna-metadata.mjs <local.json|local.jsonl[.gz]> [--limit=10000]",
  );
const limit = Number(
  process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] || 10000,
);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100000)
  throw new Error("Limit must be 1–100000");
let previous = { records: [] };
try {
  previous = JSON.parse(
    gunzipSync(await readFile("server/data/annas.json.gz")),
  );
} catch {}
const records = new Map(previous.records.map((b) => [b.id, b]));
let added = 0,
  rejected = 0;
function accept(row) {
  try {
    const book = normalizeAnna(row);
    if (!book.languages.some((l) => ["en", "fr", "ar"].includes(l))) return;
    records.set(book.id, book);
    added++;
  } catch {
    rejected++;
  }
}
if (/\.json$/.test(input)) {
  const raw = await readFile(input);
  if (raw.length > 20 * 1024 * 1024)
    throw new Error("Use streaming JSONL for larger files");
  const data = JSON.parse(raw);
  for (const row of Array.isArray(data) ? data : [data]) {
    if (added >= limit) break;
    accept(row);
  }
} else {
  let stream = createReadStream(input);
  if (/\.gz$/.test(input)) stream = stream.pipe(createGunzip());
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (line.length > 4 * 1024 * 1024) {
        rejected++;
        continue;
      }
      if (line.trim()) {
        try {
          accept(JSON.parse(line));
        } catch {
          rejected++;
        }
      }
      if (added >= limit) break;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}
if (!added || records.size > 100000)
  throw new Error(
    "No supported records imported or index capacity exceeded; existing snapshot preserved",
  );
const output = "server/data/annas.json.gz";
await writeFile(
  `${output}.tmp`,
  gzipSync(
    JSON.stringify({
      updatedAt: new Date().toISOString(),
      coverage: "metadata-preview",
      records: [...records.values()],
    }),
  ),
);
await rename(`${output}.tmp`, output);
console.log(
  JSON.stringify({ imported: added, rejected, indexed: records.size }),
);
