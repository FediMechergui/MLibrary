import { normalizeIsbn } from "../shared/catalog-books.mjs";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  collectionKey,
  collectionNames,
  collectionSources,
} from "../shared/collections.mjs";
import { getAco, searchAco } from "./aco-catalog.mjs";

const definitions = {
  aco: [
    "ar",
    "aco.dlib.nyu.edu",
    "Arabic print heritage digitized by NYU and partner libraries.",
  ],
  bibebook: [
    "fr",
    "www.bibebook.com",
    "French literature in publisher-prepared EPUB editions.",
  ],
  commons: [
    "ar fr en",
    "commons.wikimedia.org",
    "Scanned books from the Wikimedia community.",
  ],
  storybooks: [
    "ar fr en",
    "www.storybookscanada.ca",
    "Illustrated children's stories, including bilingual editions.",
  ],
  worldbank: [
    "en",
    "openknowledge.worldbank.org",
    "Books on economics, development and public policy.",
  ],
  beq: [
    "fr",
    "beq.ebooksgratuits.com",
    "French-language classics and Québec literature.",
  ],
  bnr: [
    "fr",
    "ebooks-bnr.com",
    "Francophone literature from Switzerland and beyond.",
  ],
  openstax: [
    "en",
    "openstax.org",
    "Open textbooks for school and university courses.",
  ],
  thoth: [
    "en",
    "thoth.pub",
    "Open scholarly books from independent publishers, including MayFly Books.",
  ],
  wellcome: [
    "ar en fr",
    "wellcomecollection.org",
    "Digitized manuscripts and works on medical history.",
  ],
  hindawi: [
    "ar",
    "www.safahat.org/books/",
    "Arabic literature, translations and nonfiction from Hindawi.",
  ],
  opentextbooks: [
    "en",
    "open.umn.edu/opentextbooks/",
    "Open textbooks with publisher-hosted PDFs.",
  ],
  sherlock: [
    "en",
    "sherlock-holm.es/epub/",
    "Arthur Conan Doyle’s Sherlock Holmes novels, collections and short stories.",
  ],
  loyalbooks: [
    "en",
    "www.loyalbooks.com",
    "A rotating selection of English classics with downloadable EPUBs.",
  ],
  exclassics: [
    "en",
    "www.exclassics.com",
    "Rare English-language works in digital editions.",
  ],
  efele: [
    "fr",
    "efele.net/ebooks/",
    "Annotated digital editions of French literature.",
  ],
  elg: [
    "fr",
    "www.ebooksgratuits.com",
    "French novels and translations prepared by volunteers.",
  ],
  openedition: [
    "en fr",
    "books.openedition.org",
    "Open scholarly books and individually published chapters.",
  ],
  wsexport: [
    "en fr ar",
    "wikisource.org",
    "Community transcriptions available as EPUBs through Wikimedia’s export service.",
  ],
};
export const collectionDirectory = collectionSources.map((id) => {
  const [langs, host, description] = definitions[id];
  return {
    id,
    name: collectionNames[id],
    languages: langs.split(" "),
    url: "https://" + host,
    kind: "integrated",
    description,
    rights:
      "See the edition page for credits, license and local use conditions.",
  };
});

const indexes = new Map();
const normalize = (value) =>
  value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const languages = (row) =>
  row.languages?.length ? row.languages : [row.language];

export function collectionIndex(source) {
  if (!Object.hasOwn(collectionNames, source))
    throw Error("Unsupported collection");
  if (!indexes.has(source)) {
    const { rows, updatedAt } = JSON.parse(
      gunzipSync(readFileSync("server/data/" + source + ".collection.json.gz")),
    );
    const entries = rows.map((row) => ({
      row,
      title: normalize(row.title),
      words: normalize(
        [row.title, ...row.authors, ...(row.subjects || [])].join(" "),
      ),
    }));
    indexes.set(source, {
      entries,
      updatedAt,
      byId: new Map(rows.map((row) => [row.key, row])),
    });
  }
  return indexes.get(source);
}

export function collectionBook(source, row) {
  const { key, files, ...book } = row;
  return {
    cover: null,
    subjects: [],
    description: definitions[source][2],
    rights: "See the original edition for rights and credits.",
    ...book,
    id: source + ":" + key,
    ...(source === "wsexport"
      ? { editionKey: "wikisource:" + key.replace("-", ":") }
      : {}),
    source,
    languages: languages(row),
    access: "read",
    formats: Object.keys(files).map((format) => format.toUpperCase()),
  };
}

export async function searchCollection({
  source,
  q = "",
  language = "all",
  page = 1,
  live = false,
}) {
  const { entries, updatedAt } = collectionIndex(source);
  const query = normalize(q),
    tokens = query.split(" ").filter(Boolean);
  const isbn = normalizeIsbn(q);
  const exact = [],
    prefix = [],
    other = [];
  if (!q.trim() || query)
    for (const { row, title, words } of entries) {
      if (language !== "all" && !languages(row).includes(language)) continue;
      if (
        isbn
          ? !row.isbn?.some((value) => normalizeIsbn(value) === isbn)
          : !tokens.every((token) => words.includes(token))
      )
        continue;
      (title === query
        ? exact
        : query && title.startsWith(query)
          ? prefix
          : other
      ).push(row);
    }
  const matches = exact.concat(prefix, other);
  const offset = (page - 1) * 24;
  let rows = matches.slice(offset, offset + 24);
  let count = matches.length,
    hasMore = offset + 24 < count;
  if (live && source === "aco" && query && page <= 100) {
    const remote = await searchAco({ q, language, page }).catch(() => null);
    if (remote) {
      rows = [
        ...new Map([...rows, ...remote.rows].map((r) => [r.key, r])).values(),
      ];
      count = Math.max(count, remote.count, rows.length);
      hasMore ||= remote.hasMore && page < 100;
    }
  }
  return {
    source,
    count,
    hasMore,
    snapshot: updatedAt,
    books: rows.map((row) => collectionBook(source, row)),
  };
}

export async function collectionRow(source, id) {
  if (!collectionKey(source, id)) throw Error("Unsupported book identifier");
  const row =
    collectionIndex(source).byId.get(id) ||
    (source === "aco" && (await getAco(id)));
  if (!row)
    throw Object.assign(Error("Unknown collection edition"), { status: 404 });
  return row;
}

export async function collectionContent(source, id, requested = "auto") {
  const row = await collectionRow(source, id);
  const format =
    requested === "auto" ? (row.files.epub ? "epub" : "pdf") : requested;
  const attribution =
    collectionNames[source] + " · " + collectionBook(source, row).rights;
  if (!["epub", "pdf"].includes(format) || !row.files[format])
    return {
      type: "source",
      reason: "format",
      available: false,
      url: row.sourceUrl,
      attribution,
      message:
        "This edition is available as " +
        Object.keys(row.files).join(" or ").toUpperCase() +
        ". Choose Automatic to open it.",
    };
  return {
    type: "remote",
    format,
    url: row.files[format],
    sourceUrl: row.sourceUrl,
    attribution,
    file: { source, id, format },
  };
}
