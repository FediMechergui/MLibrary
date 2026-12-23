import { unifiedIndex } from "./unified-index.mjs";
import { collectionSources } from "../shared/collections.mjs";
import { collectionDirectory, searchCollection } from "./collections.mjs";
import { searchCommunity } from "./community.mjs";
import { resolveLegacyQuery } from "./annas.mjs";
import { groupBooks, normalizeIsbn } from "../shared/catalog-books.mjs";
import { searchStandard } from "./standard-catalog.mjs";
import {
  communitySources,
  rights as communityRights,
  origins,
} from "./community-parsers.mjs";
import { searchGutenberg } from "./gutenberg.mjs";
import { searchOpenAccess } from "./openaccess-catalog.mjs";
import { searchGallica } from "./gallica.mjs";
import { searchOpenITI } from "./openiti.mjs";
import { hasOpenLicense } from "./reading.mjs";
import { diagnose } from "./source-policy.mjs";
import { upstreamFetch, withUpstreamDeadline } from "./upstream.mjs";
export const LANGUAGES = ["en", "fr", "ar"];
export const SOURCES = [
  ...communitySources,
  ...collectionSources,
  "standardebooks",
  "openiti",
  "gutenberg",
  "wikisource",
  "openlibrary",
  "archive",
  "doab",
  "oapen",
  "gallica",
];
const codes = { en: "eng", fr: "fre", ar: "ara" };
export const sourceDirectory = [
  ...communitySources.map((id) => ({
    id,
    name: {
      unglue: "Unglue.it",
      fadedpage: "Faded Page",
      globalgrey: "Global Grey",
    }[id],
    languages:
      id === "globalgrey"
        ? ["en"]
        : ["en", "fr", ...(id === "unglue" ? ["ar"] : [])],
    url: origins[id],
    kind: "integrated",
    description: {
      unglue:
        "Creative Commons and public-domain ebooks. A growing cached selection of the public OPDS catalogue.",
      fadedpage:
        "Canadian public-domain editions in English and French, downloaded directly into your reader.",
      globalgrey:
        "Curated classic editions for personal reading, with the original publisher credits.",
    }[id],
    rights: communityRights[id],
  })),

  {
    id: "openiti",
    name: "OpenITI · KITAB",
    languages: ["ar"],
    url: "https://openiti.org",
    kind: "integrated",
    description:
      "Primary Arabic editions from the Open Islamicate Texts Initiative, with full text in the reader.",
    rights:
      "CC BY-NC-SA 4.0. Attribute OpenITI / KITAB, retain the license, and use noncommercially.",
  },
  {
    id: "gutenberg",
    name: "Project Gutenberg",
    languages: ["en", "fr", "ar"],
    url: "https://www.gutenberg.org",
    kind: "integrated",
    description: "Public-domain classics, with full text and EPUB editions.",
    rights: "Public domain in the USA; other jurisdictions may differ.",
  },
  {
    id: "wikisource",
    name: "Wikisource",
    languages: ["en", "fr", "ar"],
    url: "https://wikisource.org",
    kind: "integrated",
    description:
      "Community-transcribed texts, editions, and chapters in three languages.",
    rights: "See the source page for work-specific rights and attribution.",
  },
  {
    id: "openlibrary",
    name: "Open Library",
    languages: ["en", "fr", "ar"],
    url: "https://openlibrary.org",
    kind: "discovery",
    description:
      "A broad bibliographic catalogue. Availability and borrowing vary by edition.",
    rights:
      "Metadata discovery does not imply permission to redistribute a book.",
  },
  {
    id: "archive",
    name: "Internet Archive",
    languages: ["en", "fr", "ar"],
    url: "https://archive.org/details/texts",
    kind: "discovery",
    description:
      "Scanned books and digitized collections. Editions with an open license or a public-domain statement can open in MLibrary.",
    rights:
      "Availability, borrowing, and item rights are checked at the source.",
  },
  ...collectionDirectory,
  {
    id: "gallica",
    name: "Gallica · BnF",
    languages: ["fr", "ar", "en"],
    url: "https://gallica.bnf.fr",
    kind: "integrated",
    description:
      "An imported French text collection from BnF–OBVIL. Live Gallica scans and other editions are not connected.",
    rights: "Consult the item rights and Gallica reuse conditions.",
  },
  {
    id: "standardebooks",
    name: "Standard Ebooks",
    languages: ["en"],
    url: "https://standardebooks.org/ebooks",
    kind: "integrated",
    description:
      "Search Standard Ebooks editions and open the publisher’s public EPUB in your reader.",
    rights: "Public-domain status is based on US law; see each edition.",
  },
  {
    id: "doab",
    name: "Directory of Open Access Books",
    languages: ["en", "fr", "ar"],
    url: "https://www.doabooks.org",
    kind: "discovery",
    description: "Peer-reviewed academic books from open-access publishers.",
    rights: "License and permitted uses vary by book.",
  },
  {
    id: "oapen",
    name: "OAPEN Library",
    languages: ["en", "fr", "ar"],
    url: "https://library.oapen.org",
    kind: "discovery",
    description: "Open-access scholarly books and research monographs.",
    rights: "Respect each publication’s Creative Commons or publisher license.",
  },
  {
    id: "qdl",
    name: "Qatar Digital Library",
    languages: ["ar", "en"],
    url: "https://www.qdl.qa",
    kind: "directory",
    description:
      "Arabic and English access to historical archives and manuscripts.",
    rights: "Read the rights statement attached to each digital object.",
  },
];

export async function fetchUpstream(url, options = {}) {
  const response = await fetchWithRetry(url, {
    ...options,
    headers: {
      "User-Agent": `MLibrary/1.12 (${process.env.CATALOG_CONTACT || "https://github.com/FediMechergui/MLibrary"})`,
      Accept: "application/json",
      ...options.headers,
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error(`Source returned ${response.status}`), {
      status: response.status,
    });
  }
  return response;
}
export const fetchWithRetry = upstreamFetch;
async function json(url) {
  return (await fetchUpstream(url)).json();
}
export function normalizeGutenberg(b) {
  const formats = b.formats || {};
  return {
    id: `gutenberg:${b.id}`,
    title: b.title,
    authors: (b.authors || []).map((a) => a.name),
    language: b.languages?.find((l) => LANGUAGES.includes(l)) || "en",
    languages: b.languages || [],
    source: "gutenberg",
    sourceUrl: `https://www.gutenberg.org/ebooks/${b.id}`,
    cover: formats["image/jpeg"] || null,
    subjects: (b.subjects || []).slice(0, 8),
    description: b.summaries?.[0] || (b.subjects || []).join(" · "),
    access: b.copyright === false ? "read" : "source",
    rights:
      b.copyright === false
        ? "Public domain in the USA"
        : "Check rights at source",
    formats: Object.keys(formats).some((f) => f.startsWith("text/plain"))
      ? ["TXT", ...(formats["application/epub+zip"] ? ["EPUB"] : [])]
      : [],
    downloads: b.download_count || 0,
  };
}
const liveSources = new Set(["wikisource", "openlibrary", "archive"]);
const maxPage = (source) => (liveSources.has(source) ? 100 : 10000);
export function validateSearch(params) {
  const input = (params.get("q") || "").trim();
  const resolved = resolveLegacyQuery(input);
  if (resolved === null)
    throw new Error(
      "This archive reference is unavailable. Search by title or author instead.",
    );
  const q = resolved.slice(0, 160);
  const language = params.get("language") || "all";
  const source = params.get("source") || "all";
  const page = Number(params.get("page") || 1);
  const excluded = (params.get("exclude") || "")
    .split(",")
    .filter((s) => s && !["annas", "memory", "libgen"].includes(s));
  const lane = params.get("lane") || "all";
  if (
    ![...LANGUAGES, "all"].includes(language) ||
    ![...SOURCES, "all"].includes(source) ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > maxPage(source) ||
    excluded.some((s) => !SOURCES.includes(s)) ||
    !["all", "indexed", "live"].includes(lane)
  )
    throw new Error("Invalid search filters");
  return {
    q,
    language,
    source,
    page,
    ...(lane !== "all" ? { lane } : {}),
    ...(excluded.length ? { excluded: [...new Set(excluded)].sort() } : {}),
  };
}
export function normalizeTitle(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064B-\u065F]/g, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export const deduplicate = groupBooks;
async function gutenberg({ q, language, page }) {
  return searchGutenberg({ q, language, page });
}
// PageImages can select a portrait, an illustration or a site logo. Only
// accept an explicit cover/title page or the matching work's PDF/DjVu scan.
function wikiThumbnail(source, width, height) {
  if (!(width >= 100 && height > width && height <= width * 2.5)) return null;
  try {
    const u = new URL(source);
    if (
      !["https://upload.wikimedia.org", "https://thumb.wikimedia.org"].includes(
        u.origin,
      ) ||
      u.username ||
      u.password ||
      !/^\/(?:wikipedia\/commons|wikisource\/(?:en|fr|ar))\/thumb\/.+\.(?:jpe?g|png|webp)$/i.test(
        u.pathname,
      )
    )
      return null;
    return u.origin + u.pathname;
  } catch {
    return null;
  }
}
function wikiFile(title) {
  if (typeof title === "string")
    return title.match(/^[^:]+:([^|#\r\n]+)$/u)?.[1];
}
function wikiCoverCandidate(page) {
  // Keep the work title for chapters, dropping edition notes and subtitles.
  const root = normalizeTitle(
    page.title
      .split(/[/(:]/, 1)[0]
      .replace(/^(?:(?:the|le|la|les) |l['’])/iu, ""),
  );
  if (root.length < 3 || /^(?:Author|Auteur|مؤلف):/iu.test(page.title))
    return {};
  const matches = (name) => name && normalizeTitle(name).includes(root);
  const front = (name) =>
    matches(name) &&
    /\.(?:jpe?g|png|webp)$/iu.test(name) &&
    /(?:^|[\s._-])(?:front[ _-]?cover|cover|title[ _-]?page|couverture|page de titre|غلاف|الغلاف|صفحة العنوان)(?:$|[\s._-])/iu.test(
      name,
    ) &&
    !/(?:back[ _-]?cover|portrait|logo|icon|quatrième|الخلفي)/iu.test(name);
  const name =
    typeof page.pageimage === "string" && page.pageimage.replaceAll("_", " ");
  if (front(name)) {
    const thumb = page.thumbnail;
    const cover = wikiThumbnail(thumb?.source, thumb?.width, thumb?.height);
    if (cover) return { name, cover };
  }
  const images = (Array.isArray(page.images) ? page.images : [])
    .filter((image) => image?.ns === 6)
    .map((image) => wikiFile(image.title))
    .filter(matches);
  const single = (files) => (new Set(files).size === 1 ? files[0] : undefined);
  // On en.wikisource the original document is often present only as
  // Page:Work.djvu/123 transclusions. Never use 123 as the cover page.
  const scans = (Array.isArray(page.templates) ? page.templates : [])
    .filter((template) => template?.ns === 104)
    .map(
      (template) =>
        wikiFile(template.title)?.match(/^(.+\.(?:pdf|djvu))\/\d+$/iu)?.[1],
    )
    .filter(matches);
  return {
    name:
      single(images.filter(front)) ||
      single(images.filter((file) => /\.(?:pdf|djvu)$/iu.test(file))) ||
      single(scans),
  };
}

async function wikiCovers(endpoint, pages, signal) {
  const candidates = pages.map(wikiCoverCandidate);
  const covers = new Map();
  const requested = new Set();
  for (const { name, cover } of candidates) {
    if (cover) covers.set(name, cover);
    else if (name) requested.add(name);
  }
  // At most one small, optional lookup per language, even if twelve
  // individual results refer to different chapters or different books.
  const titles = [...requested]
    .filter((name) => !covers.has(name))
    .map((name) => "File:" + name);
  if (titles.length) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      maxlag: "5",
      prop: "imageinfo",
      iiprop: "url|size",
      iiurlwidth: "330",
      titles: titles.join("|"),
    }).toString();
    try {
      const res = await fetchUpstream(url, {
        timeoutMs: 1800,
        retries: 0,
        signal,
      });
      const data = await res.json();
      for (const file of data.query?.pages || []) {
        if (file.ns !== 6) continue;
        const name = wikiFile(file.title);
        const image = file.imageinfo?.[0];
        const cover = wikiThumbnail(
          image?.thumburl,
          image?.thumbwidth,
          image?.thumbheight,
        );
        if (cover && requested.has(name)) covers.set(name, cover);
      }
    } catch {
      // A thumbnail timeout must not hide readable search results.
    }
  }
  return candidates.map(({ name }) =>
    covers.has(name)
      ? {
          cover: covers.get(name),
          coverSource:
            endpoint.origin +
            "/wiki/File:" +
            encodeURIComponent(name.replaceAll(" ", "_")),
        }
      : { cover: null },
  );
}
function wikiPageQuery(language, params) {
  if (!LANGUAGES.includes(language))
    throw new Error("Invalid Wikisource language");
  const u = new URL(`https://${language}.wikisource.org/w/api.php`);
  u.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    ...params,
    prop: "pageimages|images|templates",
    piprop: "name|thumbnail",
    pithumbsize: "330",
    pilimit: "12",
    imlimit: "100",
    tlnamespace: "104",
    tllimit: "150",
    maxlag: "5",
  }).toString();
  return u;
}
const wikiBookPage = (b) =>
  b?.ns === 0 &&
  Number.isSafeInteger(b.pageid) &&
  b.pageid > 0 &&
  typeof b.title === "string" &&
  b.title;

// Saved records can be renamed. Send only the original public page IDs
// upstream and check their current titles against the shelf before matching.
export async function wikiCoverBatch(
  books,
  signal = AbortSignal.timeout(3000),
) {
  const groups = new Map();
  for (const book of books) {
    const id = /^wikisource:(en|fr|ar):([1-9]\d{0,9})$/.exec(book?.id);
    if (!id || id[1] !== book.language || typeof book.title !== "string")
      continue;
    const title = normalizeTitle(book.title);
    if (!title) continue;
    if (!groups.has(id[1])) groups.set(id[1], new Map());
    const group = groups.get(id[1]);
    if (group.size < 12) group.set(Number(id[2]), title);
  }
  const results = await Promise.allSettled(
    [...groups].map(async ([language, group]) => {
      const url = wikiPageQuery(language, {
        pageids: [...group.keys()].join("|"),
      });
      const response = await fetchUpstream(url, {
        signal,
        timeoutMs: 1800,
        retries: 0,
      });
      const { query } = await response.json();
      const pages = (query?.pages || []).filter(
        (b) =>
          wikiBookPage(b) && group.get(b.pageid) === normalizeTitle(b.title),
      );
      const matches = await wikiCovers(url, pages, signal);
      return matches.flatMap((match, i) =>
        match.cover
          ? [{ id: "wikisource:" + language + ":" + pages[i].pageid, ...match }]
          : [],
      );
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}
async function wikiOne({ q, page }, language) {
  const u = wikiPageQuery(language, {
    generator: "search",
    gsrnamespace: "0",
    gsrsearch: q || { en: "novel", fr: "roman", ar: "كتاب" }[language],
    gsrlimit: "12",
    gsroffset: String((page - 1) * 12),
    gsrprop: "snippet|wordcount",
    gsrinfo: "totalhits",
  });
  const data = await json(u);
  if (data.error || !data.query?.searchinfo)
    throw new Error("Wikisource temporarily unavailable");
  // A generator orders pages by page ID. Its index carries search rank.
  const pages = (data.query.pages || [])
    .filter(wikiBookPage)
    .sort((a, b) => a.index - b.index);
  const covers = await wikiCovers(u, pages);
  return {
    source: "wikisource",
    language,
    count: data.query.searchinfo.totalhits,
    hasMore: data.continue?.gsroffset != null,
    books: pages.map((b, i) => ({
      id: `wikisource:${language}:${b.pageid}`,
      editionKey: `wikisource:${language}:${b.pageid}`,
      title: b.title,
      authors: ["Wikisource"],
      language,
      languages: [language],
      source: "wikisource",
      sourceUrl: `https://${language}.wikisource.org/?curid=${b.pageid}`,
      ...covers[i],
      subjects: [],
      description: (b.snippet || "")
        .replace(/<[^>]*>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&"),
      access: "read",
      rights: "Rights and attribution on the Wikisource page",
      formats: ["TXT"],
      wordCount: b.wordcount,
    })),
  };
}
const workFields =
  "key,title,author_name,cover_i,language,first_publish_year,ebook_access,subject,edition_count";
// A popular work can have thousands of ISBNs and publishers. Only request
// those fields for the single edition included in the search response.
export const openLibraryEditionFields =
  workFields +
  ",editions,editions.key,editions.language,editions.isbn,editions.publisher";

function labels(values, limit) {
  if (!Array.isArray(values)) return [];
  const unique = new Map();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const label = value.trim().slice(0, 160);
    const key = label.normalize("NFC").toLowerCase();
    if (key && !unique.has(key)) unique.set(key, label);
    if (unique.size === limit) break;
  }
  return [...unique.values()];
}

function availableLanguages(record) {
  return LANGUAGES.filter(
    (l) =>
      Array.isArray(record.language) &&
      (record.language.includes(codes[l]) ||
        (l === "fr" && record.language.includes("fra"))),
  );
}

export function openLibraryWork(work, language = "all") {
  const id =
    typeof work?.key === "string" &&
    /^\/works\/(OL[1-9]\d{0,12}W)$/.exec(work.key)?.[1];
  if (!id || typeof work.title !== "string" || !work.title.trim()) return null;
  const languages = availableLanguages(work);
  if (
    !languages.length ||
    (language !== "all" && !languages.includes(language))
  )
    return null;

  // The work's first year isn't the date of a particular edition. Never
  // merge records using an arbitrary ISBN belonging to another translation.
  const editionCount = work.edition_count;
  const edition = work.editions?.docs?.[0];
  const editionLanguages = edition?.language && availableLanguages(edition);
  const publication = {};
  if (Number.isSafeInteger(editionCount) && editionCount > 0)
    publication.editionCount = editionCount;
  if (
    editionCount === 1 &&
    (work.editions?.numFound ?? 1) === 1 &&
    work.editions?.docs?.length === 1 &&
    typeof edition?.key === "string" &&
    /^\/books\/OL[1-9]\d{0,12}M$/.test(edition?.key) &&
    (!editionLanguages || languages.every((l) => editionLanguages.includes(l)))
  ) {
    const isbn = [
      ...new Set(labels(edition.isbn, 8).map(normalizeIsbn).filter(Boolean)),
    ];
    const publishers = labels(edition.publisher, 2);
    if (isbn.length === 1) publication.isbn = isbn;
    if (publishers.length === 1) publication.publisher = publishers[0];
  }
  const year = work.first_publish_year;
  if (Number.isInteger(year) && year > 0 && year <= 9999)
    publication.year = year;
  const subjects = labels(work.subject, 16);
  return {
    id: `openlibrary:${id}`,
    title: work.title.trim().slice(0, 500),
    authors: labels(work.author_name, 20),
    language: language === "all" ? languages[0] : language,
    languages,
    source: "openlibrary",
    sourceUrl: `https://openlibrary.org/works/${id}`,
    cover:
      Number.isSafeInteger(work.cover_i) && work.cover_i > 0
        ? `https://covers.openlibrary.org/b/id/${work.cover_i}-M.jpg`
        : null,
    subjects,
    description: subjects.slice(0, 6).join(" · "),
    access: work.ebook_access === "borrowable" ? "borrow" : "source",
    rights: "Availability depends on the edition",
    formats: [],
    ...publication,
  };
}
async function openlibrary({ q, language, page, source }) {
  const u = new URL("https://openlibrary.org/search.json");
  u.search = new URLSearchParams({
    q: q || "subject:fiction",
    ...(language !== "all"
      ? { language: codes[language] }
      : {
          q: `${q || "subject:fiction"} (language:eng OR language:fre OR language:ara)`,
        }),
    page: String(page),
    limit: "24",
    // Expanding editions multiplies latency on common works. Keep the
    // federated lane lean, and enrich explicit Open Library searches.
    fields: source === "openlibrary" ? openLibraryEditionFields : workFields,
  }).toString();
  const data = await json(u);
  return {
    source: "openlibrary",
    count: data.numFound,
    hasMore: page * 24 < data.numFound,
    books: data.docs.map((b) => openLibraryWork(b, language)).filter(Boolean),
  };
}
export function archiveQuery(q, language) {
  const escaped = q.replace(/[+\-!(){}\[\]^"~*?:\\/&|]/g, " ").trim();
  const lang =
    language === "all"
      ? "(language:eng OR language:fre OR language:ara OR language:English OR language:French OR language:Arabic)"
      : `(${[codes[language], { en: "English", fr: "French", ar: "Arabic" }[language]].map((l) => `language:${l}`).join(" OR ")})`;
  return `mediatype:texts AND (licenseurl:* OR rights:"Public Domain") AND ${lang}${
    escaped
      ? ` AND (${escaped
          .split(/\s+/)
          .map((w) => `"${w}"`)
          .join(" AND ")})`
      : ""
  }`;
}
async function archive({ q, language, page }) {
  const u = new URL("https://archive.org/advancedsearch.php");
  u.search = new URLSearchParams({
    q: archiveQuery(q, language),
    output: "json",
    rows: "24",
    page: String(page),
    "fl[]":
      "identifier,title,creator,language,description,year,rights,licenseurl,isbn",
    "sort[]": q ? "downloads desc" : "publicdate desc",
  }).toString();
  const data = await json(u);
  return {
    source: "archive",
    count: data.response.numFound,
    hasMore: page * 24 < data.response.numFound,
    books: data.response.docs.filter(hasOpenLicense).map((b) => ({
      id: `archive:${b.identifier}`,
      title: String(b.title || b.identifier),
      authors: Array.isArray(b.creator)
        ? b.creator
        : b.creator
          ? [b.creator]
          : [],
      language:
        language === "all"
          ? LANGUAGES.find(
              (l) =>
                String(b.language).toLowerCase().includes(codes[l]) ||
                String(b.language)
                  .toLowerCase()
                  .includes({ en: "english", fr: "french", ar: "arabic" }[l]),
            ) || "en"
          : language,
      languages: [],
      source: "archive",
      sourceUrl: `https://archive.org/details/${encodeURIComponent(b.identifier)}`,
      cover: `https://archive.org/services/img/${encodeURIComponent(b.identifier)}`,
      subjects: [],
      description: String(b.description || "")
        .replace(/<[^>]*>/g, "")
        .slice(0, 1500),
      access: "source",
      rights: String(
        b.rights ||
          b.licenseurl ||
          "Check rights and availability at Internet Archive",
      ).slice(0, 500),
      formats: ["SCAN"],
      year: b.year,
      isbn: [...new Set([b.isbn].flat().map(normalizeIsbn).filter(Boolean))],
    })),
  };
}
// No live fan-out on app launch. Each rail can fail independently.
export async function discoveryPreview(language) {
  const lang = LANGUAGES.includes(language) ? language : "en";
  const sections = {
    en: [
      "standardebooks",
      "gutenberg",
      "unglue",
      "doab",
      "sherlock",
      "openstax",
    ],
    fr: ["gallica", "gutenberg", "doab", "fadedpage", "bibebook", "bnr"],
    ar: ["openiti", "doab", "unglue", "gutenberg", "hindawi", "aco"],
  }[lang];
  const entries = await Promise.allSettled(
    sections.map(async (source) => {
      const result = await searchCatalog({
        source,
        q: "",
        language: lang,
        page: 1,
        lane: "indexed",
      });
      const rail = result.sources[0];
      if (!rail || !result.books.length) return null;
      return [
        source,
        {
          books: result.books.slice(0, 18),
          count: rail.count,
          updatedAt: rail.snapshot || rail.updatedAt || null,
        },
      ];
    }),
  );
  return Object.fromEntries(
    entries.flatMap((r) =>
      r.status === "fulfilled" && r.value ? [r.value] : [],
    ),
  );
}
// Some search snippets include the page header. Only use its explicit byline
// or a corroborated metadata field, never a name mentioned in ordinary prose.
export function wikiBylines(books) {
  return books.map((book) => {
    if (book.source !== "wikisource" || book.authors?.[0] !== "Wikisource")
      return book;
    const clean = (s) =>
      s
        .replace(/[\u200B-\u200F\uFEFF]/gu, "")
        .replace(/\s+/gu, " ")
        .trim();
    const header = clean(book.description || "");
    const title = clean(book.title);
    if (!title) return book;
    let name;
    if (book.language === "en") {
      // The Versions template repeats both fields immediately after the page ID.
      const marker = " " + book.id.split(":").at(-1) + title;
      const at = header.indexOf(marker);
      const start = header.lastIndexOf(title + " by ", at);
      if (at >= 0 && start >= 0) {
        const byline = header.slice(start + title.length + 4, at);
        if (header.slice(at + marker.length).startsWith(byline + " "))
          name = byline;
      }
    } else if (
      book.language === "ar" &&
      header.startsWith(title + " المؤلف ")
    ) {
      name = header
        .slice(title.length)
        .match(/^ المؤلف (.+?) ويكي بيانات/)?.[1];
    } else if (book.language === "fr" && header.includes("book" + title)) {
      const metadata = header.split("book" + title)[1];
      const matches = new Set();
      for (const other of books) {
        if (
          other.source === "wikisource" ||
          other.language !== book.language ||
          clean(other.title) !== title ||
          other.authors?.length !== 1
        )
          continue;
        const author = other.authors[0]
          .replace(/,\s*\d{3,4}\s*[-–]\s*\d{0,4}$/, "")
          .replace(/^([^,]+),\s*([^,]+)$/, "$2 $1");
        if (
          author.includes(" ") &&
          metadata.startsWith(author) &&
          !/^\p{Ll}/u.test(metadata.slice(author.length))
        )
          matches.add(author);
      }
      if (matches.size === 1) name = [...matches][0];
    }
    if (!name || !/^\p{L}[\p{L}\p{M} .’'-]{1,95}$/u.test(name)) return book;
    return { ...book, authors: [name] };
  });
}
export function rankBooks(books, query) {
  const title = normalizeTitle(query || "");
  if (!title) return books;
  const exact = [],
    other = [];
  for (const book of books) {
    const match = [book, ...(book.alternatives || [])].some(
      (edition) => normalizeTitle(edition.title || "") === title,
    );
    (match ? exact : other).push(book);
  }
  return exact.concat(other);
}
export function indexedOnly({ lane, source }) {
  return (
    lane === "indexed" ||
    (lane !== "live" &&
      source !== "all" &&
      source !== "aco" &&
      !liveSources.has(source))
  );
}

export async function searchCatalog(options) {
  // A single provider request without a lane retains its original page boundaries.
  // The app explicitly requests both lanes for providers with live catalogues.
  if (
    options.lane === "live" ||
    (!options.lane &&
      (liveSources.has(options.source) || options.source === "aco"))
  )
    return searchProviders(options);
  const index = await unifiedIndex();
  if (!index) return searchProviders(options);
  const selected = (
    options.source === "all" ? SOURCES : [options.source]
  ).filter((s) => !options.excluded?.includes(s) && options.page <= maxPage(s));
  let result;
  try {
    result = index.search(options, selected);
  } catch (error) {
    console.error("Search index read failed", error.message);
    return searchProviders(options);
  }
  if (!indexedOnly(options)) {
    const latest = await searchProviders({ ...options, lane: "live" });
    result.books.push(...latest.books);
    result.sources = [
      ...new Map(
        [...result.sources, ...latest.sources].map((s) => [
          s.source + ":" + (s.language || ""),
          s,
        ]),
      ).values(),
    ];
    result.errors = latest.errors;
    result.hasMore ||= latest.hasMore;
  }
  result.books = rankBooks(deduplicate(wikiBylines(result.books)), options.q);
  return result;
}
export async function searchProviders(options) {
  const selected = (
    options.source === "all"
      ? options.q
        ? SOURCES
        : [
            "gutenberg",
            "wikisource",
            ...(options.language === "ar" ? ["openiti"] : []),
            ...collectionSources,
          ]
      : [options.source]
  )
    .filter((s) => !options.excluded?.includes(s))
    .filter((s) => {
      if (options.page > maxPage(s)) return false;
      const live =
        liveSources.has(s) ||
        (s === "aco" &&
          options.q &&
          ["ar", "all"].includes(options.language) &&
          options.page <= 100 &&
          options.lane === "live");
      return (
        !options.lane ||
        options.lane === "all" ||
        (options.lane === "live" ? live : !live)
      );
    });
  const tasks = selected.flatMap((source) =>
    source === "wikisource"
      ? (options.language === "all" ? LANGUAGES : [options.language]).map(
          (lang) => ({ source, run: () => wikiOne(options, lang) }),
        )
      : [
          {
            source,
            run: () =>
              collectionSources.includes(source)
                ? searchCollection({
                    ...options,
                    source,
                    live: options.lane !== "indexed",
                  })
                : communitySources.includes(source)
                  ? searchCommunity({ ...options, source })
                  : ["doab", "oapen"].includes(source)
                    ? searchOpenAccess({ ...options, source })
                    : {
                        gutenberg,
                        openlibrary,
                        archive,
                        gallica: searchGallica,
                        openiti: searchOpenITI,
                        standardebooks: searchStandard,
                      }[source](options),
          },
        ],
  );
  const results = await Promise.allSettled(
    tasks.map((t) => withUpstreamDeadline(9000, () => t.run())),
  );
  const sources = [],
    books = [],
    errors = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      const { books: items, ...meta } = r.value;
      sources.push(meta);
      books.push(...items);
    } else
      errors.push({
        source: tasks[i].source,
        ...diagnose(r.reason),
      });
  });
  return {
    books: rankBooks(deduplicate(wikiBylines(books)), options.q),
    sources,
    errors,
    hasMore: sources.some((s) => s.hasMore && options.page < maxPage(s.source)),
    page: options.page,
    updatedAt: new Date().toISOString(),
  };
}
