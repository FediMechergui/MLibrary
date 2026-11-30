import { readFile, writeFile, rename } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { normalizeAnna } from "../server/annas.mjs";
import { parseMemoryRecord, MEMORY_ORIGIN } from "../server/memory.mjs";
import { upstreamFetch } from "../server/upstream.mjs";
const report = [];
for (const source of ["annas", "memory"]) {
  try {
    const output = `server/data/${source}.json.gz`;
    let previous = { records: [] };
    try {
      previous = JSON.parse(gunzipSync(await readFile(output)));
    } catch {}
    const response = await upstreamFetch(
      source === "annas"
        ? "https://annas-archive.gd/dyn/recent_downloads/"
        : `${MEMORY_ORIGIN}/books?limit=48`,
      { redirect: "error" },
    );
    if (!response.ok)
      throw new Error(`HTTP ${response.status}; previous snapshot retained`);
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > 2 * 1024 * 1024)
        throw new Error("Metadata exceeds size bound");
      chunks.push(chunk);
    }
    const raw = JSON.parse(Buffer.concat(chunks).toString());
    const records =
      source === "annas"
        ? raw.map(normalizeAnna)
        : raw._items
            .map((row) => parseMemoryRecord(row).book)
            .filter((b) => b.languages.length);
    if (!records.length)
      throw new Error("Empty catalogue; previous snapshot retained");
    const merged = new Map(previous.records.map((b) => [b.id, b]));
    for (const book of records) {
      const old = merged.get(book.id);
      // The public recent feed has titles and IDs only. Preserve enriched metadata.
      merged.set(
        book.id,
        source === "annas" && old?.languages.length ? old : book,
      );
    }
    const bounded = [...merged.values()].slice(-10000);
    await writeFile(
      `${output}.tmp`,
      gzipSync(
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          coverage: source === "annas" ? "metadata-preview" : "sample",
          records: bounded,
        }),
      ),
    );
    await rename(`${output}.tmp`, output);
    report.push({ source, indexed: bounded.length, refreshed: records.length });
  } catch (error) {
    report.push({ source, error: error.message });
  }
}
console.log(JSON.stringify(report));
if (report.every((r) => r.error)) process.exitCode = 1;
