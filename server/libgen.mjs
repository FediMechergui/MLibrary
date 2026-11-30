import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseHTML } from "linkedom";
import { baseBook, clean, communityId } from "./community-parsers.mjs";
import { upstreamFetch } from "./upstream.mjs";

export const LIBGEN_MIRRORS = ["https://libgen.la", "https://libgen.gl"];
const UA =
  "Mozilla/5.0 (compatible; MLibrary/1.8; +https://github.com/FediMechergui/MLibrary)";
const languages = {
  english: "en",
  eng: "en",
  en: "en",
  french: "fr",
  fre: "fr",
  fra: "fr",
  fr: "fr",
  arabic: "ar",
  ara: "ar",
  ar: "ar",
};
const editions = new Map();
const MAX_FILE = 50 * 1024 * 1024;

export function libgenSnapshot() {
  try {
    return JSON.parse(gunzipSync(readFileSync("server/data/libgen.json.gz")));
  } catch {
    return { records: [], updatedAt: null };
  }
}
async function boundedText(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024)
      throw new Error("LibGen metadata exceeds the size limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function request(url, options = {}) {
  const response = await upstreamFetch(url, {
    timeoutMs: 10000,
    retries: 0,
    redirect: "manual",
    ...options,
    headers: { "User-Agent": UA, ...options.headers },
  });
  if (!response.ok && ![301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    throw Object.assign(new Error(`LibGen returned ${response.status}`), {
      status: response.status,
    });
  }
  return response;
}
async function mirrorRequest(path, parse) {
  let failure;
  for (const origin of LIBGEN_MIRRORS) {
    try {
      const response = await request(origin + path);
      const value = await parse(await boundedText(response), origin);
      return { value, origin };
    } catch (error) {
      failure = error;
      // Respect an upstream limit rather than moving the same request elsewhere.
      if (error.status === 429) throw error;
    }
  }
  throw failure;
}
const text = (element) => clean(element?.textContent || "");
export function parseLibgenSearch(html, { language = "all", page = 1 } = {}) {
  const { document } = parseHTML(html);
  const table = document.querySelector("#tablelibgen");
  if (!table) {
    if (
      /Library Genesis/.test(document.querySelector("title")?.textContent || "") &&
      [...document.querySelectorAll('a[href*="curtab=f"]')].some((a) =>
        /^Files\s+0$/.test(text(a)),
      )
    )
      return { books: [], count: 0, hasMore: false };
    throw new Error("LibGen returned an unavailable catalogue page");
  }
  const seen = new Set(),
    books = [];
  for (const row of table.querySelectorAll("tr")) {
    const cells = [...row.children];
    if (cells.length !== 9 || cells[0].tagName !== "TD") continue;
    const id = /(?:\?|&)md5=([a-f0-9]{32})(?:&|$)/.exec(
      row.querySelector('a[href*="ads.php?md5="]')?.getAttribute("href") || "",
    )?.[1];
    const format = text(cells[7]).toLowerCase(),
      lang = languages[text(cells[4]).toLowerCase()];
    const titleLink = cells[0].querySelector('a[href^="edition.php?id="]');
    if (
      !id ||
      seen.has(id) ||
      !titleLink ||
      !["pdf", "epub"].includes(format) ||
      !lang ||
      (language !== "all" && language !== lang)
    )
      continue;
    const book = baseBook(
      "libgen",
      id,
      text(titleLink),
      text(cells[1]).split(/;\s*/),
      lang,
    );
    if (!book.title) continue;
    book.formats = [format.toUpperCase()];
    book.access = "source";
    const year = Number(text(cells[3]));
    if (year > 1000 && year <= 2100) book.year = year;
    const isbn = [...cells[0].querySelectorAll('a[href^="edition.php?id="]')]
      .slice(1)
      .map(text)
      .join(" ")
      .match(/\b(?:\d{13}|\d{9}[\dX])\b/g);
    if (isbn) book.isbn = [...new Set(isbn)];
    books.push(book);
    seen.add(id);
  }
  const pagination = /new Paginator\([^,]+,\s*(\d+),\s*(\d+),\s*(\d+),/.exec(
    html,
  );
  return {
    books,
    count: books.length,
    hasMore: !!pagination && page < Number(pagination[1]),
  };
}
export async function searchLibgen({ q = "", language = "all", page = 1 }) {
  if (!q.trim()) {
    const snapshot = libgenSnapshot();
    const rows = snapshot.records.filter(
      (b) => language === "all" || b.languages.includes(language),
    );
    return {
      source: "libgen",
      books: rows.slice((page - 1) * 24, page * 24),
      count: rows.length,
      hasMore: page * 24 < rows.length,
      coverage: "sample",
      updatedAt: snapshot.updatedAt,
    };
  }
  const params = new URLSearchParams({
    req: q,
    res: "25",
    curtab: "f",
    page: String(page),
    filesuns: "sort",
  });
  for (const topic of ["l", "f"]) params.append("topics[]", topic);
  for (const column of ["t", "a"]) params.append("columns[]", column);
  params.append("objects[]", "f");
  const { value } = await mirrorRequest(`/index.php?${params}`, (html) =>
    parseLibgenSearch(html, { language, page }),
  );
  return { source: "libgen", ...value };
}
export function parseLibgenFile(raw, id) {
  communityId("libgen", id);
  const file = Object.values(raw || {}).find((f) => f && f.md5 === id);
  if (!file || !["epub", "pdf"].includes(file.extension))
    throw new Error("No matching LibGen EPUB/PDF edition");
  const size = Number(file.filesize);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE)
    throw new Error(
      "This LibGen file exceeds the 50 MB import limit or has no valid size",
    );
  const editionId = Object.values(file.editions || {})
    .map((e) => e.e_id)
    .find((id) => /^\d{1,12}$/.test(id));
  if (!editionId) throw new Error("LibGen edition metadata unavailable");
  return { file, editionId, size };
}
export async function libgenEdition(id) {
  communityId("libgen", id);
  if (editions.get(id)?.expires > Date.now()) return editions.get(id).value;
  const { value: metadata, origin } = await mirrorRequest(
    `/json.php?object=f&addkeys=*&md5=${id}`,
    (body) => parseLibgenFile(JSON.parse(body), id),
  );
  const { file, editionId, size } = metadata;
  const response = await request(
    `${origin}/json.php?object=e&addkeys=*&ids=${editionId}`,
  );
  const edition = JSON.parse(await boundedText(response))[editionId];
  if (
    !edition?.title ||
    !Object.values(edition.files || {}).some((f) => f.md5 === id)
  )
    throw new Error("LibGen returned a different edition");
  const extra = Object.values(edition.add || {});
  const authors = extra
    .filter((v) => v.name_en === "Author" && typeof v.value === "string")
    .map((v) => v.value);
  const langs = [
    ...new Set(
      extra
        .filter((v) => v.name_en === "Language")
        .map((v) => languages[String(v.value).toLowerCase()])
        .filter(Boolean),
    ),
  ];
  const book = baseBook(
    "libgen",
    id,
    String(edition.title).slice(0, 500),
    authors.length ? authors.slice(0, 20) : [String(edition.author || "")],
    langs[0] || "und",
  );
  book.languages = langs;
  book.access = "source";
  book.formats = [file.extension.toUpperCase()];
  book.isbn = extra
    .filter((v) => /ISBN/.test(v.name_en))
    .map((v) => String(v.value))
    .filter((v) => /^[\dXx-]{10,20}$/.test(v));
  if (edition.cover_exists === "1")
    book.cover = `${origin}/editioncovers/${Math.floor(Number(editionId) / 1000) * 1000}/${editionId}.jpg`;
  const year = Number(edition.year);
  if (year > 1000 && year <= 2100) book.year = year;
  const value = {
    book,
    size,
    downloads: [{ format: file.extension, url: `${origin}/ads.php?md5=${id}` }],
  };
  if (editions.size >= 128) editions.delete(editions.keys().next().value);
  editions.set(id, { value, expires: Date.now() + 300000 });
  return value;
}
export function libgenDownloadUrl(value, id) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      (LIBGEN_MIRRORS.includes(u.origin) || u.hostname === "cdn3.booksdl.lc") &&
      u.pathname === "/get.php" &&
      u.searchParams.get("md5") === communityId("libgen", id) &&
      /^[A-Z0-9]{8,64}$/.test(u.searchParams.get("key") || "") &&
      [...u.searchParams.keys()].length === 2
    );
  } catch {
    return false;
  }
}
export async function libgenFileResponse(id, format) {
  const edition = await libgenEdition(id);
  if (!edition.downloads.some((f) => f.format === format))
    throw new Error("No matching LibGen file format");
  const { value: url, origin } = await mirrorRequest(
    `/ads.php?md5=${id}`,
    (html, origin) => {
      const { document } = parseHTML(html);
      const href = document
        .querySelector('a[href^="get.php?"]')
        ?.getAttribute("href");
      const url = new URL(href || "", origin).href;
      if (!libgenDownloadUrl(url, id))
        throw new Error("LibGen has no public download link for this file");
      return url;
    },
  );
  let next = url;
  for (let hop = 0; hop < 3; hop++) {
    if (!libgenDownloadUrl(next, id))
      throw new Error("Unsupported LibGen download host or file");
    const response = await request(next, {
      timeoutMs: 25000,
      headers: {
        Referer: `${origin}/ads.php?md5=${id}`,
        "Accept-Encoding": "identity",
      },
    });
    if (response.ok) return { response, size: edition.size };
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location)
      throw new Error("LibGen redirect is missing its destination");
    next = new URL(location, next).href;
  }
  throw new Error("Too many LibGen download redirects");
}
