import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { parseHTML } from "linkedom";
import { normalizeIsbn } from "../shared/catalog-books.mjs";

const agent = "MLibrary/1.15 (https://github.com/FediMechergui/MLibrary)";
const unique = (values) => [...new Set(values.filter(Boolean))];
const isbns = (codes) =>
  unique(codes.filter(Boolean).map((code) => normalizeIsbn(code)));
const year = (date) => Number(date?.slice(0, 4)) || undefined;
const name = (value) => value.trim().replace(/^([^,]+),\s*([^,]+)$/, "$2 $1");
const creativeCommons = (value) =>
  /^https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\//i.test(value);

function hosted(value, hosts) {
  if (!URL.canParse(value)) return;
  const url = new URL(value);
  if (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    hosts.includes(url.hostname) &&
    !url.search &&
    !url.hash
  )
    return url.href;
}

async function metadata(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "User-Agent": agent, ...options.headers },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok)
    throw new Error(new URL(url).host + " metadata HTTP " + response.status);
  return response;
}

// A metadata link may serve a sign-in page, HTML error or sample. Check the
// actual GET response, aborting as soon as the file signature is available.
export async function readable(url, format) {
  let reader;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": agent, Range: "bytes=0-63" },
      signal: AbortSignal.timeout(16_000),
      redirect: "manual",
    });
    reader = response.body?.getReader();
    if (!reader || !response.ok) return false;
    // EPUB requires a first, uncompressed "mimetype" entry. A ZIP signature
    // alone also matches generic archives and office documents.
    const signature = format === "pdf" ? "%PDF-" : "PK\x03\x04";
    const required = format === "pdf" ? signature.length : 58;
    let prefix = "";
    while (prefix.length < required) {
      const { done, value } = await reader.read();
      if (done) return false;
      prefix += Buffer.from(
        value.subarray(0, required - prefix.length),
      ).toString("latin1");
    }
    return (
      prefix.startsWith(signature) &&
      (format === "pdf" || prefix.slice(30) === "mimetypeapplication/epub+zip")
    );
  } catch {
    return false;
  } finally {
    await reader?.cancel().catch(() => {});
  }
}

async function verify(rows) {
  const pending = rows.filter(Boolean).values();
  const accepted = [];
  async function worker() {
    for (const row of pending) {
      for (const [type, url] of Object.entries(row.files)) {
        if (!(await readable(url, type))) delete row.files[type];
        await wait(120);
      }
      if (Object.keys(row.files).length) accepted.push(row);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return accepted;
}

// https://thoth.pub/docs/policies/api-usage — CC0 metadata. Keep file
// licenses with the work and use only direct publisher download locations.
const thothHosts = [
  "mayflybooks.org",
  "books.punctumbooks.com",
  "books.openaccess.pub",
  "books.edizionicafoscari.it",
  "books.uolpress.co.uk",
];
const climateAgenda = "a21c9ef3-988d-4073-8e33-e209d5b715db";
export function thothRow(work) {
  const code = work.languages.find((l) =>
    ["ENG", "ARA", "FRA"].includes(l.languageCode),
  )?.languageCode;
  // MayFly's English edition has no language field in the Thoth feed.
  const language =
    { ENG: "en", ARA: "ar", FRA: "fr" }[code] ||
    (work.workId === climateAgenda ? "en" : null);
  const sourceUrl =
    hosted(work.doi, ["doi.org"]) ||
    hosted(work.landingPage, [
      "mayflybooks.org",
      "punctumbooks.com",
      "edizionicafoscari.it",
      "uolpress.co.uk",
      "openaccess.pub",
    ]);
  if (
    !language ||
    !sourceUrl ||
    !creativeCommons(work.license) ||
    !work.title.trim()
  )
    return;
  const files = {};
  for (const publication of work.publications) {
    const type = publication.publicationType.toLowerCase();
    if (!["epub", "pdf"].includes(type)) continue;
    for (const { fullTextUrl } of publication.locations) {
      const file = hosted(fullTextUrl, thothHosts);
      if (file?.toLowerCase().endsWith("." + type)) files[type] ??= file;
    }
  }
  if (!Object.keys(files).length) return;
  return {
    key: work.workId,
    title: (work.fullTitle || work.title).trim(),
    authors: unique(work.contributions.map((c) => c.fullName)).slice(0, 10),
    language,
    sourceUrl,
    files,
    subjects: unique(
      work.subjects
        .filter((s) => ["KEYWORD", "CUSTOM"].includes(s.subjectType))
        .map((s) => s.subjectCode),
    ).slice(0, 10),
    rights: work.license,
    year: year(work.publicationDate),
    cover: hosted(work.coverUrl, thothHosts),
    isbn: isbns(work.publications.map((p) => p.isbn)),
  };
}

async function thoth() {
  const rows = [];
  const limit = 450;
  for (let offset = 0; ; offset += limit) {
    const query = `{works(limit:${limit},offset:${offset},workTypes:[MONOGRAPH,EDITED_BOOK,TEXTBOOK]){
      workId title fullTitle doi license landingPage coverUrl publicationDate
      publications{publicationType isbn locations{fullTextUrl}} languages{languageCode}
      contributions{fullName} subjects{subjectType subjectCode}
    }}`;
    const response = await metadata("https://api.thoth.pub/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const { data, errors } = await response.json();
    if (errors?.length) throw Error(errors[0].message);
    rows.push(...data.works.map(thothRow).filter(Boolean));
    if (data.works.length < limit) break;
    await wait(500);
  }
  console.log("Thoth publisher files to check", rows.length);
  return verify(rows);
}

// Subsets of these series offer downloadable PDFs. OpenEdition's freemium
// editions can also appear in DOAB, so a CC license alone is insufficient.
async function openedition() {
  const { rows } = JSON.parse(
    gunzipSync(await readFile("server/data/openaccess.json.gz")),
  );
  const records = [];
  for (const [
    ,
    title,
    authors,
    languages,
    subjects,
    ,
    rights,
    links,
    date,
    ids,
  ] of rows) {
    const match =
      /^https?:\/\/books\.openedition\.org\/(deps|pressesinalco|dice|cereq|oep)\/(\d+)\/?$/.exec(
        links,
      );
    if (!match || !creativeCommons(rights)) continue;
    const language = languages.find((l) => ["en", "fr", "ar"].includes(l));
    if (!language) continue;
    const [, press, id] = match;
    const base = "https://books.openedition.org/" + press;
    const sourceUrl = base + "/" + id;
    let credits = authors.split(";").map(name).filter(Boolean);
    let license = rights;
    // Some DOAB entries omit institutional authors or have a broken CC
    // deed URL. Prefer the original publisher's citation in those cases.
    if (!credits.length || rights.includes("/licenses/nd/")) {
      const response = await metadata(sourceUrl);
      const { document } = parseHTML(await response.text());
      if (!credits.length)
        credits = [...document.querySelectorAll('meta[name="citation_author"]')]
          .map((el) => el.content.trim())
          .filter(Boolean);
      const link = document.querySelector(
        'a[href^="https://creativecommons.org/licenses/"]',
      );
      if (link) license = link.getAttribute("href");
    }
    records.push({
      key: press + "-" + id,
      title,
      authors: credits,
      language,
      sourceUrl,
      files: { pdf: base + "/pdf/" + id },
      subjects: subjects.split(";").filter(Boolean).slice(0, 10),
      rights: license,
      year: year(date),
      isbn: isbns(ids.split(/[;,|]/)),
    });
  }
  records.push({
    key: "oep-1645",
    title: "Personal testimonies recorded for the White Paper (chapter)",
    authors: ["Scientific and Technical Information Department - CNRS"],
    language: "en",
    sourceUrl: "https://books.openedition.org/oep/1645",
    files: { pdf: "https://books.openedition.org/oep/pdf/1645" },
    subjects: ["Open science", "Chapter"],
    rights: "https://creativecommons.org/licenses/by-nc-nd/4.0/",
    year: 2016,
  });
  return verify(records);
}

const textbookHosts = [
  "richardhammack.github.io",
  "2012books.lardbucket.org",
  "www.faa.gov",
  "stephendavies.org",
  "www.stitz-zeager.com",
];

export function textbookRow(row) {
  const sourceUrl = hosted(row["Library URL"], ["open.umn.edu"]);
  if (!sourceUrl || !row.License) return;
  const files = {};
  for (let i = 1; i <= 6; i++) {
    if (row["Price " + i] !== "$0.00") continue;
    let url = hosted(row["URL " + i], textbookHosts);
    if (url === "https://richardhammack.github.io/BookOfProof/")
      url += "Main.pdf";
    if (url?.endsWith(".pdf") && row["Type " + i] === "PDF") files.pdf ??= url;
    if (url?.endsWith(".epub")) files.epub ??= url;
  }
  if (!Object.keys(files).length) return;
  return {
    key: row["Otl id"],
    title: row.Title,
    authors: unique(
      row.Contributors.split(/ - (?:Author|Editor|Contributor)[\s/,]*/).map(
        (a) => a.trim(),
      ),
    ),
    sourceUrl,
    language: "en",
    files,
    subjects: [row["Subject 1"], row["Subject 2"]].filter(Boolean),
    year: year(row["Copyright year"]),
    rights: row.License,
    isbn: isbns([row.ISBN13, row.ISBN10]),
  };
}

async function opentextbooks() {
  const response = await metadata(
    "https://open.umn.edu/opentextbooks/download.csv",
  );
  const rows = parse(await response.text(), { columns: true });
  return verify(rows.map(textbookRow));
}

export function openstaxRow(book) {
  const key = book.meta.slug;
  const pdf = hosted(book.pdf_url, ["assets.openstax.org"]);
  const sourceUrl = hosted(book.meta.html_url, ["openstax.org"]);
  // The CMS also labels some Spanish translations as locale "en".
  if (
    !/^[a-z0-9-]+$/.test(key) ||
    book.meta.locale !== "en" ||
    book.book_state !== "live" ||
    book.require_login_message_text ||
    !creativeCommons(book.license_url) ||
    !pdf?.toLowerCase().endsWith(".pdf") ||
    !sourceUrl
  )
    return;
  const authors = book.authors.map((a) => a.value).filter((a) => a?.name);
  const lead = authors.filter((a) => a.senior_author);
  return {
    key,
    title: book.title,
    sourceUrl,
    language: "en",
    files: { pdf },
    authors: unique((lead.length ? lead : authors).map((a) => a.name)).slice(
      0,
      10,
    ),
    rights: book.license_url,
    subjects: unique(book.book_subjects.map((s) => s.subject_name)),
    year: year(book.publish_date),
    isbn: isbns([book.digital_isbn_13, book.print_isbn_13]),
    cover: hosted(book.cover_url, ["assets.openstax.org"]),
  };
}

async function openstax() {
  const fields =
    "slug,title,license_url,pdf_url,authors,cover_url,book_subjects,digital_isbn_13,print_isbn_13,book_state,publish_date,require_login_message_text";
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    const response = await metadata(
      "https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=" +
        fields +
        "&limit=200&offset=" +
        offset,
    );
    const { items, meta } = await response.json();
    rows.push(...items.map(openstaxRow));
    if (offset + items.length >= meta.total_count || !items.length) break;
  }
  return verify(rows);
}

const bank = "https://openknowledge.worldbank.org";
const api = bank + "/server/api";
const featuredReports = [
  "7c5cd962-11ae-4101-8f3f-e15b86135f0e",
  "b1129d77-d257-4ea6-bad4-d90c35d6877a",
];
const bitstream = (id) => api + "/core/bitstreams/" + id + "/content";
const embedded = (item, field) =>
  item?._embedded?.[field]?._embedded?.[field] ?? [];

export function worldbankRow(item) {
  const values = (field) => item.metadata[field]?.map((m) => m.value) ?? [];
  const first = (field) => values(field)[0];
  // Some translations retain the original's dc.language.iso (en_US).
  const language = (
    item.metadata["dc.title"]?.[0]?.language || first("dc.language.iso")
  )?.split(/[-_]/)[0];
  const rights = first("dc.rights");
  if (!["en", "fr", "ar"].includes(language) || !/^CC BY/.test(rights)) return;
  const bundles = embedded(item, "bundles");
  const files = {};
  const originals = embedded(
    bundles.find((b) => b.name === "ORIGINAL"),
    "bitstreams",
  ).filter((f) => /\.(pdf|epub)$/i.test(f.name));
  for (const original of originals) {
    const descriptor = original.metadata["dc.description"]?.[0]?.value?.trim();
    // A report may include forewords, appendices, or other languages in
    // separate files. Only accept unlabelled files for single-file reports.
    if (
      descriptor
        ? !/^(?:full (?:book|report|text)|(?:accessible )?epub)$/i.test(
            descriptor,
          )
        : originals.length !== 1
    )
      continue;
    files[original.name.split(".").pop().toLowerCase()] ??= bitstream(
      original.id,
    );
  }
  if (!Object.keys(files).length) return;
  const thumbnail = embedded(
    bundles.find((b) => b.name === "THUMBNAIL"),
    "bitstreams",
  ).find((x) => /\.pdf\.jpg$/i.test(x.name));
  const title = (first("dc.title") || item.name).trim();
  const subtitle = first("dc.title.subtitle");
  const authors = values("dc.contributor.author");
  return {
    key: item.id,
    title:
      subtitle && !title.includes(subtitle) ? title + ": " + subtitle : title,
    language,
    authors: unique(
      (authors.length ? authors : values("dc.contributor.editor")).map(name),
    ).slice(0, 10),
    subjects: unique(values("dc.subject")).slice(0, 10),
    rights,
    year: year(first("dc.date.issued")),
    isbn: isbns(values("dc.identifier.isbn")),
    sourceUrl: bank + "/entities/publication/" + item.id,
    files,
    cover: thumbnail && bitstream(thumbnail.id),
  };
}

async function worldbank() {
  // Embed ORIGINAL bitstreams in DSpace search to avoid a separate pair
  // of bundle and file requests for every work. Large pages time out.
  const items = new Map();
  for (const id of featuredReports) {
    const response = await metadata(
      api + "/core/items/" + id + "?embed=bundles/bitstreams",
    );
    items.set(id, await response.json());
  }
  const query =
    "/discover/search/objects?query=dc.type%3ABook&size=5&sort=dc.date.issued,DESC&embed=bundles/bitstreams";
  const pages = Number(process.env.MLIBRARY_WORLD_BANK_PAGES || 40);
  for (let page = 0; page < pages; page++) {
    const response = await metadata(api + query + "&page=" + page);
    const result = (await response.json())._embedded.searchResult;
    for (const entry of result._embedded.objects) {
      const item = entry._embedded.indexableObject;
      items.set(item.id, item);
    }
    if (page + 1 >= result.page.totalPages) break;
  }
  return verify([...items.values()].map(worldbankRow));
}

export const harvesters = {
  worldbank,
  openstax,
  thoth,
  openedition,
  opentextbooks,
};
