import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { normalizeIsbn } from "../shared/catalog-books.mjs";
import { store } from "./storage.mjs";
const decompress = promisify(gunzip);
let index,
  loading,
  loadedAt = 0;
export function oapenId(value) {
  try {
    const url = new URL(value);
    if (
      url.hostname !== "library.oapen.org" ||
      url.username ||
      url.password ||
      url.port ||
      !["https:", "http:"].includes(url.protocol)
    )
      return null;
    return (
      /^\/(?:bitstream\/(?:handle\/)?|handle\/)20\.500\.12657\/(\d{1,10})(?:\/|$)/.exec(
        url.pathname,
      )?.[1] || null
    );
  } catch {
    return null;
  }
}
export function openAccessIndex() {
  if (index && Date.now() - loadedAt < 3600000) return Promise.resolve(index);
  // Both sources are requested in parallel, but use the same large snapshot.
  return (loading ??= loadSnapshot().finally(() => {
    loading = undefined;
  }));
}
async function loadSnapshot() {
  const current =
    index ??
    JSON.parse(
      await decompress(await readFile("server/data/openaccess.json.gz")),
    );
  let stored;
  if (
    process.env.NETLIFY ||
    process.env.NETLIFY_BLOBS_CONTEXT ||
    globalThis.netlifyBlobsContext
  ) {
    try {
      const bytes = await store().get("catalog/openaccess/index.gz", {
        type: "arrayBuffer",
      });
      if (bytes) stored = JSON.parse(await decompress(Buffer.from(bytes)));
    } catch {
      /* Keep the last complete catalogue on network or decoding failures. */
    }
  }
  index = newerOpenAccessSnapshot(current, stored);
  loadedAt = Date.now();
  return index;
}
export function newerOpenAccessSnapshot(bundled, stored) {
  return stored &&
    Array.isArray(stored.rows) &&
    stored.rows.length >= 30000 &&
    Date.parse(stored.updatedAt) > Date.parse(bundled.updatedAt)
    ? stored
    : bundled;
}
function repositoryHandle(links) {
  if (!/library\.oapen\.org/i.test(links)) return null;
  for (const link of links.split("||")) {
    const id = oapenId(link);
    if (id) return id;
  }
  return null;
}

function identifiers(value) {
  return value
    ? value
        .split(/[|;,]+/)
        .map((code) => normalizeIsbn(code.trim()))
        .filter(Boolean)
    : [];
}

function fileIsbns(row) {
  // Older nine-column snapshots only expose ISBNs in publisher filenames.
  const codes = identifiers(row[9]);
  if (!codes.length && row[7]?.includes("97")) {
    for (const link of row[7].split("||")) {
      const file = link.split(/[?#]/, 1)[0].split("/").pop();
      const match = /(?:^|\D)(97[89](?:-?\d){10})(?!\d)/.exec(file);
      const code = match && normalizeIsbn(match[1]);
      if (code) codes.push(code);
    }
  }
  return codes.length > 1 ? [...new Set(codes)] : codes;
}

function authorNames(value) {
  return value
    .split(";")
    .map((name) =>
      name.replace(/\s*\|\s*https?:\/\/orcid\.org\/[\dX-]+/gi, "").trim(),
    )
    .filter(Boolean);
}

export function openAccessBook(row, source = "doab") {
  const repositoryId = repositoryHandle(row[7]);
  const isbn = fileIsbns(row);
  const formats = new Set();
  for (const link of row[7].split("||")) {
    if (source === "oapen" && oapenId(link) !== repositoryId) continue;
    const format = /\.(pdf|epub)$/i.exec(link.split(/[?#;]/, 1)[0]);
    if (format) formats.add(format[1].toUpperCase());
  }
  return {
    id: `${source}:${source === "oapen" ? repositoryId : row[0]}`,
    editionKey: repositoryId ? `oapen:${repositoryId}` : `doab:${row[0]}`,
    ...(isbn.length ? { isbn } : {}),
    source,
    title: row[1],
    authors: authorNames(row[2]),
    language: row[3][0],
    languages: row[3],
    subjects: row[4].split(";").filter(Boolean).slice(0, 8),
    description: row[5],
    rights:
      row[6] || "Open access; see the publisher's license for this edition.",
    sourceUrl:
      source === "oapen"
        ? `https://library.oapen.org/handle/20.500.12657/${repositoryId}`
        : `https://directory.doabooks.org/handle/20.500.12854/${row[0]}`,
    cover: null,
    access: "source",
    formats: [...formats],
    year: Number.parseInt(row[8]) || undefined,
  };
}
const normalize = (value) =>
  value
    .normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/ى/g, "ي")
    .toLowerCase();

// Only search keys and references are retained. No copies of the abstracts or
// separate full book objects per source. A replacement snapshot gets a fresh index.
const indexes = new WeakMap();
function prepare(snapshot) {
  const existing = indexes.get(snapshot);
  if (existing) return existing;
  const editions = new Map();
  const bySource = { doab: [], oapen: [] };
  for (const row of snapshot.rows) {
    const handle = repositoryHandle(row[7]);
    const key = handle ? "oapen:" + handle : "doab:" + row[0];
    let entry = editions.get(key);
    if (!entry) {
      entry = { row, text: undefined };
      editions.set(key, entry);
      bySource.doab.push(entry);
      if (handle) bySource.oapen.push(entry);
    } else {
      // The same repository edition can occur under several DOAB handles.
      // Keep the alternate titles searchable without shifting page boundaries.
      entry.row = entry.row.slice();
      entry.row[3] = [...new Set([...entry.row[3], ...row[3]])];
      const alternate = searchText(row);
      entry.aliases = entry.aliases
        ? entry.aliases + " " + alternate
        : alternate;
      entry.text = (entry.text ?? searchText(entry.row)) + " " + alternate;
    }
  }
  indexes.set(snapshot, bySource);
  return bySource;
}
function searchText(row) {
  return normalize(
    [row[1], row[2], row[4], ...fileIsbns(row), ...identifiers(row[10])].join(
      " ",
    ),
  );
}
// Keep repository and directory IDs separate for source filters and reader
// verification. The shared editionKey groups them for display.
export function* openAccessBooks(snapshot) {
  for (const [source, entries] of Object.entries(prepare(snapshot))) {
    for (const { row, aliases } of entries) {
      const book = openAccessBook(row, source);
      // Only include terms absent from the public card. A print ISBN makes
      // the work discoverable without claiming it identifies a digital file.
      const extra = [
        aliases,
        ...identifiers(row[10]).filter((code) => !book.isbn?.includes(code)),
        ...row[4].split(";").filter(Boolean).slice(book.subjects.length),
      ]
        .filter(Boolean)
        .join(" ");
      yield extra ? { book, extra } : { book };
    }
  }
}
export function searchOpenAccessSnapshot(
  snapshot,
  { source = "doab", q = "", language = "all", page = 1 },
) {
  const terms = (normalizeIsbn(q.trim()) || normalize(q))
    .split(/\s+/)
    .filter(Boolean);
  const rows = prepare(snapshot)[source];
  const start = (page - 1) * 24;
  const books = [];
  let count = 0;
  for (const entry of rows) {
    if (language !== "all" && !entry.row[3].includes(language)) continue;
    if (terms.length) {
      const text = (entry.text ??= searchText(entry.row));
      if (!terms.every((term) => text.includes(term))) continue;
    }
    if (count >= start && books.length < 24)
      books.push(openAccessBook(entry.row, source));
    count++;
  }
  return {
    source,
    count,
    hasMore: page * 24 < count,
    snapshot: snapshot.updatedAt,
    books,
  };
}
export async function searchOpenAccess(options) {
  return searchOpenAccessSnapshot(await openAccessIndex(), options);
}
