import { groupBooks } from "../shared/catalog-books.mjs";
import {
  archiveQuery,
  fetchUpstream,
  openLibraryWork,
  searchCatalog,
} from "./catalog.mjs";
import { fromTuple, loadIndex } from "./gutenberg.mjs";

const list = (value) =>
  Array.isArray(value) ? value : value == null ? [] : [value];
const codes = { en: ["eng"], fr: ["fre", "fra"], ar: ["ara"] };

export async function lookupWork(id, language, archiveId) {
  if (!/^OL[1-9]\d{0,12}W$/.test(id) || !Object.hasOwn(codes, language))
    throw new Error("Unsupported book identifier or language");
  const url = new URL("https://openlibrary.org/search.json");
  // Filtering the entire work by ebook_access:public loses its linked
  // Gutenberg identifiers and bibliographic data on catalogue-only hits.
  url.search = new URLSearchParams({
    q:
      `key:/works/${id} language:${codes[language][0]}` +
      (archiveId ? ` ia:"${archiveId}"` : ""),
    lang: language,
    fields:
      "key,title,author_name,language,ia,ebook_access,id_project_gutenberg,editions,editions.key,editions.language,editions.ia,editions.ebook_access,availability",
    limit: "1",
  }).toString();
  const data = await (await fetchUpstream(url)).json();
  const work = data.docs?.[0];
  if (work?.key && work.key !== `/works/${id}`)
    throw new Error("Unexpected Open Library work");
  const matches = (values) =>
    list(values).some((l) =>
      codes[language].includes(
        typeof l === "string" ? l : l?.key?.split("/").pop(),
      ),
    );
  const editions = (work?.editions?.docs || []).filter((edition) =>
    matches(edition.language),
  );
  const preferred = editions.find((edition) =>
    /^\/books\/OL[1-9]\d{0,12}M$/.test(edition.key),
  );
  const availability = preferred?.availability;
  const publicReader =
    work?.key === "/works/" + id &&
    work.ebook_access === "public" &&
    preferred?.ebook_access === "public" &&
    availability?.status === "open" &&
    availability.is_readable === true &&
    availability.is_restricted === false &&
    !availability.is_lendable &&
    !availability.is_printdisabled &&
    availability.openlibrary_work === id &&
    preferred.key === "/books/" + availability.openlibrary_edition &&
    typeof availability.identifier === "string" &&
    list(preferred.ia).includes(availability.identifier) &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$/.test(availability.identifier) &&
    !availability.identifier.includes("..");
  return {
    book: work && openLibraryWork(work, language),
    gutenberg: list(work?.id_project_gutenberg),
    access: work?.ebook_access,
    primary: editions
      .filter((e) => !e.ebook_access || e.ebook_access === "public")
      .flatMap((e) => list(e.ia)),
    linked: list(work?.ia),
    publicScan: publicReader ? availability.identifier : null,
    sourceUrl: "https://openlibrary.org" + (preferred?.key || "/works/" + id),
    async otherEditions() {
      const data = await (
        await fetchUpstream(
          `https://openlibrary.org/works/${id}/editions.json?limit=50`,
        )
      ).json();
      return (data.entries || [])
        .filter((e) => matches(e.languages))
        .flatMap((e) => [
          e.ocaid,
          ...list(e.source_records)
            .filter(
              (value) => typeof value === "string" && value.startsWith("ia:"),
            )
            .map((value) => value.slice(3)),
        ]);
    },
  };
}

// Open Library only expands one edition. The reverse index can find scans
// in the right language even when that first edition is mislabeled.
export async function workScans(id, language, online) {
  const url = new URL("https://archive.org/advancedsearch.php");
  const filter = online
    ? `mediatype:texts AND (${codes[language].map((code) => "language:" + code).join(" OR ")}) AND NOT access-restricted-item:true`
    : archiveQuery("", language);
  url.search = new URLSearchParams({
    q: `${filter} AND openlibrary_work:${id}`,
    output: "json",
    rows: "12",
    "fl[]": "identifier,openlibrary_work,licenseurl,rights",
  }).toString();
  const data = await (await fetchUpstream(url, { timeoutMs: 4500 })).json();
  return (data.response?.docs || [])
    .filter((item) => list(item.openlibrary_work).includes(id))
    .sort(
      (a, b) =>
        Number(!!(b.licenseurl || b.rights)) -
        Number(!!(a.licenseurl || a.rights)),
    )
    .map((item) => item.identifier);
}

function sameBook(book, edition) {
  return (
    edition.access === "read" &&
    edition.language === book.language &&
    groupBooks([book, edition]).length === 1
  );
}

// A provider identifier alone can refer to another translation or volume.
// Check it against the local catalogue, then use the normal RDF rights check.
export async function linkedGutenberg({ book, gutenberg }) {
  if (!book || !gutenberg.length) return;
  const ids = new Set(
    gutenberg.filter((id) => /^[1-9]\d{0,6}$/.test(id)).map(Number),
  );
  if (!ids.size) return;
  const index = await loadIndex();
  return index.rows.find(
    (row) => ids.has(row[0]) && sameBook(book, fromTuple(row)),
  )?.[0];
}

// Unlinked matches must open as their own edition, with their own source,
// offline key, bookmarks and highlights. Never copy their files onto the work.
export async function indexedEdition(book, excluded) {
  if (!book?.authors.length) return null;
  const result = await searchCatalog({
    q: book.title.slice(0, 160),
    language: book.language,
    source: "all",
    lane: "indexed",
    page: 1,
    excluded: [...excluded, "oapen", "doab"],
  });
  for (const card of result.books) {
    for (const { alternatives, ...edition } of [
      card,
      ...(card.alternatives || []),
    ]) {
      if (sameBook(book, edition)) return edition;
    }
  }
  return null;
}
