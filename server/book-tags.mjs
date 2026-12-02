import { fetchUpstream } from "./catalog.mjs";
import { meaningfulTags, hasSpecificTags } from "../shared/book-taxonomy.mjs";
const cache = new Map(),
  pending = new Map();
const normalized = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function cleanSubjects(values) {
  const seen = new Set(),
    tags = [];
  for (const value of values || []) {
    if (typeof value !== "string") continue;
    for (const part of value.split(/\s+\/\s+|--/)) {
      const tag = part.replace(/^#+/, "").trim().slice(0, 32),
        key = normalized(tag);
      if (
        !key ||
        seen.has(key) ||
        /^(accessible book|protected daisy|in library|inlibrary|overdrive|large type books|lending library|internet archive wishlist|nyt bestseller.*)$/i.test(
          key,
        )
      )
        continue;
      seen.add(key);
      tags.push(tag);
      if (tags.length === 12) return tags;
    }
  }
  return tags;
}
export function tagsInput(params) {
  const title = (params.get("title") || "").trim(),
    author = (params.get("author") || "").trim(),
    work = params.get("work") || "",
    isbn = (params.get("isbn") || "").replace(/[-\s]/g, "");
  if (
    !title ||
    title.length > 500 ||
    author.length > 500 ||
    (work && !/^OL\d+W$/.test(work)) ||
    (isbn && !/^(?:\d{9}[\dXx]|\d{13})$/.test(isbn))
  )
    throw Object.assign(new Error("Invalid tag search"), { status: 400 });
  return {
    title,
    author,
    work,
    isbn,
    language: ["en", "fr", "ar"].includes(params.get("language"))
      ? params.get("language")
      : "en",
  };
}
export function matchingBook(input, candidate) {
  if (
    input.isbn &&
    candidate.isbn?.some(
      (id) =>
        String(id).replace(/[-\s]/g, "").toUpperCase() ===
        input.isbn.toUpperCase(),
    )
  )
    return true;
  const title = (value) => normalized(String(value).split(":")[0]);
  if (title(input.title) !== title(candidate.title)) return false;
  if (!input.author) return true;
  const requested = normalized(input.author).split(" ").sort().join(" ");
  return (candidate.authors || []).some(
    (author) => normalized(author).split(" ").sort().join(" ") === requested,
  );
}
export async function bookTags(input) {
  const key = JSON.stringify(input),
    hit = cache.get(key);
  if (hit?.expires > Date.now()) return hit.value;
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    let partial = false;
    const tags = [],
      sources = [];
    const json = async (url) =>
      (await fetchUpstream(url, { timeoutMs: 5000, retries: 0 })).json();
    const add = (values, name, url) => {
      const found = meaningfulTags(values);
      if (found.length) {
        tags.push(...found);
        sources.push({ name, url });
      }
    };
    try {
      if (input.work) {
        const url = `https://openlibrary.org/works/${input.work}`;
        const data = await json(`${url}.json`);
        add(data.subjects, "Open Library", url);
      } else {
        const query = new URLSearchParams({
          ...(input.isbn
            ? { isbn: input.isbn }
            : {
                title: input.title,
                ...(input.author ? { author: input.author } : {}),
              }),
          lang: input.language,
          fields: "key,title,author_name,subject,isbn",
          limit: "6",
        });
        const data = await json(`https://openlibrary.org/search.json?${query}`);
        const matches = (data.docs || []).filter(
          (b) =>
            /^\/works\/OL\d+W$/.test(b.key) &&
            matchingBook(input, {
              title: b.title,
              authors: b.author_name,
              isbn: b.isbn,
            }),
        );
        if (input.author || input.isbn || matches.length === 1)
          for (const b of matches)
            add(b.subject, "Open Library", `https://openlibrary.org${b.key}`);
      }
    } catch {
      partial = true;
    }
    if (!hasSpecificTags(tags))
      try {
        const quote = (s) => s.replace(/["\\]/g, " ");
        const query = new URLSearchParams({
          q: input.isbn
            ? `isbn:${input.isbn}`
            : `intitle:"${quote(input.title)}"${input.author ? ` inauthor:"${quote(input.author)}"` : ""}`,
          maxResults: "5",
          fields:
            "items(id,volumeInfo(title,authors,categories,industryIdentifiers))",
        });
        const data = await json(
          `https://www.googleapis.com/books/v1/volumes?${query}`,
        );
        const matches = (data.items || []).filter(
          (b) =>
            /^[\w-]+$/.test(b.id) &&
            matchingBook(input, {
              ...b.volumeInfo,
              isbn: b.volumeInfo?.industryIdentifiers?.map(
                (id) => id.identifier,
              ),
            }),
        );
        if (input.author || input.isbn || matches.length === 1)
          for (const b of matches)
            add(
              b.volumeInfo.categories,
              "Google Books",
              `https://books.google.com/books?id=${b.id}`,
            );
      } catch {
        partial = true;
      }
    const value = {
      tags: meaningfulTags(tags),
      sources: sources.slice(0, 6),
      partial,
    };
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, {
      value,
      expires:
        Date.now() + (partial ? 300000 : tags.length ? 86400000 : 3600000),
    });
    return value;
  })();
  if (pending.size < 256) pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}
