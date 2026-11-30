import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { clean } from "./community-parsers.mjs";
export const annaId = /^[a-f0-9]{32}$/;
export function normalizeAnna(row) {
  const raw = row._source || row;
  const id = String(row._id || raw.id || raw.md5 || "").replace(/^md5:/, "");
  if (!annaId.test(id)) throw new Error("Invalid Anna metadata identifier");
  const file = raw.file_unified_data || {},
    search = raw.search_only_fields || {};
  const title = clean(
    String(file.title_best || search.search_title || raw.title || ""),
  ).slice(0, 500);
  if (!title) throw new Error("Missing Anna metadata title");
  const languages = (search.search_most_likely_language_code || []).filter(
    (l) => ["en", "fr", "ar"].includes(l),
  );
  const author = clean(String(file.author_best || search.search_author || ""));
  const cover = String(file.cover_url_best || "");
  const extension = String(
    file.extension_best || search.search_extension || "",
  ).toUpperCase();
  return {
    id: `annas:${id}`,
    title,
    authors: author ? [author] : [],
    language: languages[0] || "und",
    languages,
    source: "annas",
    sourceUrl: `https://annas-archive.gd/md5/${id}`,
    cover: /^https:\/\//.test(cover) ? cover : null,
    subjects: [],
    description: clean(String(file.stripped_description_best || "")).slice(
      0,
      600,
    ),
    access: "source",
    rights:
      "Metadata from Anna’s Archive. File availability and permissions vary by edition. Free downloads may require browser verification and a queue.",
    formats: ["PDF", "EPUB", "TXT", "DJVU", "MOBI"].includes(extension)
      ? [extension]
      : [],
    isbn: (search.search_isbn13 || []).filter((i) => /^\d{13}$/.test(i)),
    ...(Number(file.year_best) > 1000 ? { year: Number(file.year_best) } : {}),
  };
}
let snapshot;
function data() {
  return (snapshot ||= JSON.parse(
    gunzipSync(readFileSync("server/data/annas.json.gz")),
  ));
}
const normalize = (s) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
export function searchAnna({ q = "", language = "all", page = 1 }) {
  const terms = normalize(q).split(/\s+/).filter(Boolean);
  const rows = data().records.filter(
    (b) =>
      (language === "all" || b.languages.includes(language)) &&
      terms.every((t) =>
        normalize(`${b.title} ${b.authors.join(" ")}`).includes(t),
      ),
  );
  return {
    source: "annas",
    count: rows.length,
    hasMore: page * 24 < rows.length,
    books: rows.slice((page - 1) * 24, page * 24),
    coverage: "metadata-preview",
    updatedAt: data().updatedAt,
  };
}
export function annaContent(id) {
  if (!annaId.test(id)) throw new Error("Invalid Anna metadata identifier");
  return {
    type: "source",
    available: false,
    reason: "slow-download",
    url: `https://annas-archive.gd/slow_download/${id}/0/0`,
    message:
      "Download from Anna’s free slow server. Complete the provider’s verification and wait for its queue, then tap its download link. Supported Android downloads import into MLibrary automatically.",
    attribution: "Anna’s Archive · metadata discovery",
  };
}
export function discoveryPreview() {
  let libgen = { records: [], updatedAt: null };
  try {
    libgen = JSON.parse(gunzipSync(readFileSync("server/data/libgen.json.gz")));
  } catch {
    /* Optional home sample. */
  }
  let memory = { records: [], updatedAt: null };
  try {
    memory = JSON.parse(gunzipSync(readFileSync("server/data/memory.json.gz")));
  } catch {
    /* Initial deployments may have no publisher snapshot. */
  }
  return {
    libgen: {
      books: libgen.records.slice(0, 12),
      count: libgen.records.length,
      updatedAt: libgen.updatedAt,
      coverage: "sample",
    },
    annas: {
      books: data().records.slice(0, 12),
      count: data().records.length,
      updatedAt: data().updatedAt,
      coverage: "metadata-preview",
    },
    memory: {
      books: memory.records.slice(0, 12),
      count: memory.records.length,
      updatedAt: memory.updatedAt,
      coverage: "sample",
    },
  };
}
