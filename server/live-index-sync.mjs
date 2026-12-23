import { gzipSync, gunzipSync } from "node:zlib";
import { normalizeIsbn } from "../shared/catalog-books.mjs";
import { searchProviders } from "./catalog.mjs";
import { store } from "./storage.mjs";

export const LIVE_INDEX_KEY = "catalog/unified/live.json.gz";
const languages = ["en", "fr", "ar"];
const maxPerSourceLanguage = 1500;
const maxCompressed = 5 * 1024 * 1024;
const maxDecoded = 24 * 1024 * 1024;

// Fixed public terms let a scheduled job grow the index independently of
// readers' searches. One provider request per language rotation, page one only.
const topics = {
  en: "history poetry fiction science art drama essays philosophy astronomy travel revolution education mathematics geography medicine architecture mystery adventure nature biography politics economics culture mythology folklore music literature engineering botany physics law sociology children romance detective archaeology Shakespeare Austen Shelley Dickens Twain Wells Doyle Brontë Stevenson Melville Wilde Poe Darwin Stoker geology algebra dictionary psychology agriculture classics sculpture chemistry anthropology religion".split(
    " ",
  ),
  fr: "histoire poésie roman sciences arts théâtre essais philosophie astronomie voyage révolution éducation mathématiques géographie médecine architecture mystère aventure nature biographie politique économie culture mythologie légendes musique physique botanique droit sociologie jeunesse amour policier archéologie Hugo Verne Balzac Dumas Flaubert Zola Sand Molière Voltaire Rousseau Baudelaire Maupassant Stendhal géologie algèbre dictionnaire psychologie agriculture classiques littérature chimie anthropologie religion".split(
    " ",
  ),
  ar: "التاريخ الشعر الأدب العلوم الفن المسرح رسائل الفلسفة الفلك الرحلات الثورة التربية الرياضيات الجغرافيا الطب العمارة الألغاز المغامرات الطبيعة التراجم السياسة الاقتصاد الثقافة الأساطير الحكايات الموسيقى الفيزياء النبات القانون الاجتماع الأطفال الحب القصص الآثار الجاحظ المتنبي طه حسين العقاد شوقي خلدون سينا المقفع الخوارزمي المعري الشافعي الفارابي الغزالي الجبر المعجم النفس الزراعة البلاغة اللغة الكيمياء الحضارة النحو".split(
    " ",
  ),
};

function rotation(now) {
  const hour = Math.floor(now / 3_600_000);
  const language = languages[hour % languages.length];
  const terms = topics[language];
  const q = terms[Math.floor(hour / languages.length) % terms.length];
  const sources = ["wikisource", "archive", "openlibrary"];
  if (language === "ar") sources.push("aco");
  return sources.map((source) => ({
    source,
    language,
    q,
    page: 1,
    lane: "live",
  }));
}

// Only store public catalogue fields, never arbitrary upstream objects, file
// links, signed URLs or a claim that a file passed the reader's content probe.
function sourcePage(source, id, language) {
  if (typeof id !== "string" || !id.startsWith(source + ":")) return;
  const key = id.slice(source.length + 1);
  switch (source) {
    case "openlibrary":
      if (/^OL[1-9]\d{0,12}W$/.test(key))
        return "https://openlibrary.org/works/" + key;
      break;
    case "archive":
      if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(key) && !key.includes(".."))
        return "https://archive.org/details/" + key;
      break;
    case "wikisource":
      if (
        /^(en|fr|ar):[1-9]\d{0,9}$/.test(key) &&
        key.startsWith(language + ":")
      )
        return "https://" + language + ".wikisource.org/?curid=" + key.slice(3);
      break;
    case "aco":
      if (language === "ar" && /^[a-z][a-z0-9]*_aco\d{5,9}$/.test(key))
        return "https://aco.dlib.nyu.edu/book/" + key + "/1?lang=ar";
  }
}

const label = (value, limit) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";
const labels = (values, count) =>
  Array.isArray(values)
    ? values
        .slice(0, count)
        .map((value) => label(value, 160))
        .filter(Boolean)
    : [];

function publicBook(book) {
  const { source, id, language } = book ?? {};
  if (!languages.includes(language)) return;
  const sourceUrl = sourcePage(source, id, language);
  const title = label(book.title, 500);
  if (!sourceUrl || sourceUrl !== book.sourceUrl || !title) return;
  const allowed = languages.filter(
    (l) =>
      l === language ||
      (source === "openlibrary" &&
        Array.isArray(book.languages) &&
        book.languages.includes(l)),
  );
  const result = {
    source,
    id,
    language,
    languages: allowed,
    title,
    sourceUrl,
    authors: labels(book.authors, 12),
    subjects: labels(book.subjects, 16),
    rights: label(book.rights, 500),
    description: label(book.description, 500),
    access: "source",
    formats: [],
    cover: null,
  };
  if (source === "wikisource") {
    result.access = "read";
    result.formats = ["TXT"];
    result.editionKey = id;
    if (
      typeof book.cover === "string" &&
      /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^?#\s]{1,1200}$/.test(
        book.cover,
      )
    ) {
      result.cover = book.cover;
      if (
        typeof book.coverSource === "string" &&
        book.coverSource.startsWith(
          "https://" + language + ".wikisource.org/wiki/File:",
        ) &&
        !/[?#]/.test(book.coverSource)
      )
        result.coverSource = book.coverSource.slice(0, 1200);
    }
  } else if (source === "aco") {
    result.access = "read";
    result.formats = ["PDF"];
  } else if (source === "archive") {
    result.cover = "https://archive.org/services/img/" + id.slice(8);
    result.formats = ["SCAN"];
  } else {
    if (book.access === "borrow") result.access = "borrow";
    if (
      typeof book.cover === "string" &&
      /^https:\/\/covers\.openlibrary\.org\/b\/id\/[1-9]\d*-M\.jpg$/.test(
        book.cover,
      )
    )
      result.cover = book.cover;
  }
  for (const key of ["year", "editionCount", "wordCount"]) {
    const value = Number(book[key]);
    if (Number.isSafeInteger(value) && value > 0) result[key] = value;
  }
  const isbn = labels(book.isbn, 8).map(normalizeIsbn).filter(Boolean);
  if (isbn.length) result.isbn = isbn;
  if (typeof book.publisher === "string")
    result.publisher = label(book.publisher, 160);
  return result;
}

export function decodeLiveSnapshot(bytes) {
  if (!bytes?.byteLength || bytes.byteLength > maxCompressed)
    throw Error("Invalid live catalogue size");
  const { updatedAt, books } = JSON.parse(
    gunzipSync(Buffer.from(bytes), { maxOutputLength: maxDecoded }),
  );
  if (
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt)) ||
    !Array.isArray(books) ||
    !books.length ||
    books.length > 10 * maxPerSourceLanguage
  )
    throw Error("Invalid live catalogue");
  return {
    updatedAt,
    books: books.map((book) => {
      const valid = publicBook(book);
      if (!valid) throw Error("Invalid live catalogue entry");
      return valid;
    }),
  };
}

function merge(fresh, prior) {
  const seen = new Map();
  const counts = new Map();
  for (const book of [...fresh, ...prior]) {
    if (seen.has(book.id)) continue;
    const bucket = book.source + ":" + book.language;
    const count = counts.get(bucket) || 0;
    if (count >= maxPerSourceLanguage) continue;
    counts.set(bucket, count + 1);
    seen.set(book.id, book);
  }
  return [...seen.values()];
}

export async function refreshLiveIndex({
  storage = store(),
  search = searchProviders,
  now = Date.now(),
} = {}) {
  const bytes = await storage.get(LIVE_INDEX_KEY, { type: "arrayBuffer" });
  const prior = bytes == null ? [] : decodeLiveSnapshot(bytes).books;
  const jobs = rotation(now);
  const results = await Promise.allSettled(
    jobs.map(async (job) => search(job)),
  );
  const fresh = [];
  for (const [i, result] of results.entries()) {
    if (result.status !== "fulfilled" || !Array.isArray(result.value?.books))
      continue;
    const { source, language } = jobs[i];
    for (const card of result.value.books) {
      for (const edition of [
        card,
        ...(Array.isArray(card?.alternatives) ? card.alternatives : []),
      ]) {
        if (edition?.source !== source || edition.language !== language)
          continue;
        const book = publicBook(edition);
        if (book) fresh.push(book);
      }
    }
  }
  if (!fresh.length) return { changed: false, records: prior.length };
  const updatedAt = new Date(now).toISOString();
  const books = merge(fresh, prior);
  // Cap both decompression work and storage. Entries are newest first.
  while (books.length) {
    const json = JSON.stringify({ updatedAt, books });
    if (Buffer.byteLength(json) <= maxDecoded) {
      const packed = gzipSync(json, { level: 3 });
      if (packed.length <= maxCompressed) {
        await storage.set(LIVE_INDEX_KEY, packed);
        return { changed: true, records: books.length, updatedAt };
      }
    }
    books.length = Math.floor(books.length * 0.9);
  }
  throw Error("Live catalogue exceeds size limit");
}
