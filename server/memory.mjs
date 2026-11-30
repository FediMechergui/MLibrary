import { baseBook, clean, communityId } from "./community-parsers.mjs";
import { upstreamFetch } from "./upstream.mjs";
const languages = {
  eng: "en",
  en: "en",
  fre: "fr",
  fra: "fr",
  fr: "fr",
  ara: "ar",
  ar: "ar",
};
export const MEMORY_ORIGIN = "https://library.memoryoftheworld.org";
const editions = new Map();
export function memoryFileUrl(value) {
  try {
    const u = new URL(value);
    return (
      u.origin === MEMORY_ORIGIN &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname.startsWith("/files/") &&
      !/%2f|%5c|%2e|\\/i.test(u.pathname) &&
      /\.(epub|pdf)$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}
export function parseMemoryRecord(row) {
  const id = communityId("memory", row?._id);
  if (typeof row.title !== "string" || !row.title.trim())
    throw new Error("Invalid Memory of the World metadata");
  const langs = [
    ...new Set(
      (row.languages || [])
        .map((l) => languages[String(l).toLowerCase()])
        .filter(Boolean),
    ),
  ];
  const book = baseBook(
    "memory",
    id,
    row.title.slice(0, 500),
    (row.authors || []).slice(0, 20).map(String),
    langs[0] || "und",
  );
  book.languages = langs;
  book.access = "source";
  book.subjects = (row.tags || [])
    .slice(0, 20)
    .map((t) => clean(String(t)).slice(0, 100));
  book.description = clean(row.abstract || "").slice(0, 700);
  book.isbn = (row.identifiers || [])
    .filter((i) => i.scheme === "isbn" && /^[\dXx-]{10,20}$/.test(i.code))
    .map((i) => i.code);
  const year = Number(String(row.pubdate || "").slice(0, 4));
  if (year > 1000 && year <= 2100) book.year = year;
  const base = new URL(row.library_url || `${row.baseurl}/`, MEMORY_ORIGIN);
  if (
    base.origin !== MEMORY_ORIGIN ||
    base.username ||
    base.password ||
    !base.pathname.startsWith("/files/")
  )
    throw new Error("Unsupported Memory of the World file host");
  const cover = new URL(row.cover_url || "", base);
  book.cover =
    cover.origin === MEMORY_ORIGIN && /\.(jpg|png|webp)$/i.test(cover.pathname)
      ? cover.href
      : null;
  const downloads = (row.formats || [])
    .filter((f) => ["epub", "pdf"].includes(f.format))
    .flatMap((f) => {
      const url = new URL(`${f.dir_path || ""}${f.file_name || ""}`, base).href;
      return memoryFileUrl(url) ? [{ format: f.format, url }] : [];
    });
  book.formats = [...new Set(downloads.map((f) => f.format.toUpperCase()))];
  return { book, downloads };
}
async function json(path) {
  const r = await upstreamFetch(`${MEMORY_ORIGIN}${path}`, {
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw Object.assign(new Error(`Memory of the World returned ${r.status}`), {
      status: r.status,
    });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024)
      throw new Error("Catalogue response is too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
export async function memoryEdition(id) {
  communityId("memory", id);
  if (editions.get(id)?.expires > Date.now()) return editions.get(id).value;
  const value = parseMemoryRecord(await json(`/book/${id}`));
  if (value.book.id !== `memory:${id}`)
    throw new Error("Publisher returned a different edition");
  remember(value);
  return value;
}
function remember(value) {
  if (editions.size >= 192) editions.delete(editions.keys().next().value);
  editions.set(value.book.id.slice(7), { value, expires: Date.now() + 300000 });
}
export async function searchMemory({ q = "", language = "all", page = 1 }) {
  const path = q ? `/search/all/${encodeURIComponent(q)}` : "/books";
  const data = await json(`${path}?offset=${(page - 1) * 48}&limit=48`);
  if (data._items === null && data._meta?.total === 0) data._items = [];
  if (!Array.isArray(data._items) || !Number.isFinite(data._meta?.total))
    throw new Error("Invalid Memory of the World catalogue");
  const books = data._items.flatMap((row) => {
    try {
      const value = parseMemoryRecord(row);
      remember(value);
      return language === "all" || value.book.languages.includes(language)
        ? [value.book]
        : [];
    } catch {
      return [];
    }
  });
  // The provider has no language filter. Keep pagination tied to its raw rows.
  return {
    source: "memory",
    count: books.length,
    hasMore: page * 48 < data._meta.total,
    books,
    upstreamTotal: data._meta.total,
  };
}
