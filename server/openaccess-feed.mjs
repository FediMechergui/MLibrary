import { Readable } from "node:stream";
import { parse } from "csv-parse";
export const OPENACCESS_FEED = "https://memo.doabooks.org/file/oapen/DOAB.csv";
function addRow(records, row) {
  const previous = records.get(row[0]);
  if (!previous) {
    records.set(row[0], row);
    return;
  }
  const merged = [...(!previous[7] && row[7] ? row : previous)];
  merged[3] = [...new Set([...previous[3], ...row[3]])];
  // Keep additional formats and identifiers when a handle spans several rows.
  for (const field of [7, 9, 10]) {
    if (!previous[field] && !row[field]) continue;
    const parts = [previous[field], row[field]]
      .filter(Boolean)
      .flatMap((v) => v.split("||"));
    merged[field] = [...new Set(parts)].join("||").slice(0, 2000);
  }
  records.set(row[0], merged);
}
export function deduplicateOpenAccessRows(rows) {
  const records = new Map();
  for (const row of rows) addRow(records, row);
  return [...records.values()];
}
export async function downloadOpenAccessSnapshot(timeoutMs = 22000) {
  const response = await fetch(OPENACCESS_FEED, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "User-Agent": "MLibrary/1.0 (https://github.com/FediMechergui/MLibrary)",
    },
  });
  if (!response.ok) throw new Error(`DOAB export returned ${response.status}`);
  let bytes = 0;
  const bounded = async function* () {
    for await (const chunk of Readable.fromWeb(response.body)) {
      bytes += chunk.length;
      if (bytes > 512 * 1024 * 1024)
        throw new Error("Metadata export exceeds limit");
      yield chunk;
    }
  };
  const records = new Map();
  const incoming = Readable.from(bounded());
  const parser = parse({
    columns: (columns) => {
      if (
        ![
          "dc.type",
          "dc.title",
          "dc.language",
          "dc.identifier.uri",
          "BITSTREAM_Download_URL",
        ].every((name) => columns.includes(name))
      )
        throw new Error("Incomplete metadata columns");
      return columns;
    },
    skip_empty_lines: true,
    bom: true,
    max_record_size: 1000000,
  });
  incoming.on("error", (error) => parser.destroy(error));
  parser.on("close", () => incoming.destroy());
  incoming.pipe(parser);
  for await (const row of parser) {
    if (row["dc.type"] !== "book") continue;
    const languages = (row["dc.language"] || "")
      .split(";")
      .map(
        (code) =>
          ({
            eng: "en",
            en: "en",
            fra: "fr",
            fre: "fr",
            fr: "fr",
            ara: "ar",
            ar: "ar",
          })[code.trim().toLowerCase()],
      )
      .filter(Boolean);
    const id = /\/handle\/20\.500\.12854\/(\d+)/.exec(
      row["dc.identifier.uri"] || "",
    )?.[1];
    if (!id || !languages.length || !row["dc.title"]) continue;
    addRow(
      records,
      [
        id,
        row["dc.title"],
        row["dc.contributor.author"] || row["dc.contributor.editor"] || "",
        [...new Set(languages)],
        row["dc.subject.other"] || "",
        (row["dc.description.abstract"] || "").slice(0, 400),
        row.BITSTREAM_License || "",
        row.BITSTREAM_Download_URL || "",
        row["dc.date.issued"] || "",
        // Keep file ISBNs separate from other editions for reliable matching.
        row.BITSTREAM_ISBN || "",
        row["oapen.relation.isbn"] || "",
      ].map((value) =>
        typeof value === "string" ? value.slice(0, 2000) : value,
      ),
    );
  }
  if (records.size < 30000)
    throw new Error("Incomplete feed; keeping previous snapshot");
  return {
    source: OPENACCESS_FEED,
    updatedAt: new Date().toISOString(),
    rows: [...records.values()],
  };
}
