import { fetchUpstream } from "./catalog.mjs";
const cache = new Map(),
  pending = new Map();
const normalize = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const titleKey = (value) => normalize(value);
const identity = (book) =>
  JSON.stringify([book.title, book.author, book.language]);
export function coverBatchInput(value) {
  if (
    !Array.isArray(value?.books) ||
    !value.books.length ||
    value.books.length > 8
  )
    throw new Error("Choose one to eight books");
  const ids = new Set();
  return value.books.map((book) => {
    if (
      !book ||
      typeof book.id !== "string" ||
      !book.id ||
      book.id.length > 500 ||
      ids.has(book.id) ||
      typeof book.title !== "string" ||
      !book.title.trim() ||
      book.title.length > 500 ||
      typeof book.author !== "string" ||
      book.author.length > 500
    )
      throw new Error("Invalid book metadata");
    ids.add(book.id);
    return {
      id: book.id,
      title: book.title.trim(),
      author: book.author.trim(),
      language: ["en", "fr", "ar"].includes(book.language)
        ? book.language
        : "en",
    };
  });
}
export function automaticCover(book, docs) {
  const key = titleKey(book.title),
    author = normalize(book.author)
      .split(" ")
      .filter((word) => word.length > 1 && !/^\d+$/.test(word));
  const matches = docs.filter((doc) => {
    if (
      titleKey(doc.title) !== key ||
      !Number.isSafeInteger(doc.cover_i) ||
      doc.cover_i <= 0 ||
      !/^\/?(?:works\/)?OL\d+W$/.test(doc.key)
    )
      return false;
    if (!author.length) return true;
    return (doc.author_name || []).some((name) => {
      const words = new Set(normalize(name).split(" "));
      return author.every((word) => words.has(word));
    });
  });
  // Common short titles and ambiguous authorless matches need a manual choice.
  if (
    !author.length &&
    (key.split(" ").length < 3 ||
      new Set(
        matches.map((doc) => normalize((doc.author_name || []).join(" "))),
      ).size !== 1)
  )
    return null;
  const choice = matches[0];
  return choice
    ? {
        cover: `https://covers.openlibrary.org/b/id/${choice.cover_i}-L.jpg?default=false`,
        coverSource: `https://openlibrary.org/works/${choice.key.split("/").pop()}`,
      }
    : null;
}
export async function backfillCovers(books) {
  const fresh = (book) => {
    const found = cache.get(identity(book));
    return found && found.until > Date.now() ? found : undefined;
  };
  const missing = books.filter((book) => !fresh(book));
  if (missing.length) {
    const jobKey = missing.map(identity).sort().join("|");
    let job = pending.get(jobKey);
    if (!job) {
      job = (async () => {
        // One batch search instead of a request for every book or edition.
        const quoted = (value) => `"${normalize(value)}"`;
        const q = missing
          .map(
            (book) =>
              `(title:${quoted(book.title)}${book.author ? ` AND author:${quoted(book.author)}` : ""})`,
          )
          .join(" OR ");
        const response = await fetchUpstream(
          `https://openlibrary.org/search.json?${new URLSearchParams({ q, fields: "key,title,author_name,cover_i", limit: "100" })}`,
          { timeoutMs: 8000, retries: 0 },
        );
        const data = await response.json();
        for (const book of missing) {
          if (cache.size >= 512) cache.delete(cache.keys().next().value);
          cache.set(identity(book), {
            value: automaticCover(book, data.docs || []),
            until: Date.now() + 86400000,
          });
        }
      })();
      if (pending.size < 32) pending.set(jobKey, job);
    }
    try {
      await job;
    } finally {
      pending.delete(jobKey);
    }
  }
  return {
    matches: books.flatMap((book) => {
      const value = fresh(book)?.value;
      return value ? [{ id: book.id, ...value }] : [];
    }),
    attribution: "Open Library",
    checkedAt: new Date().toISOString(),
  };
}
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
export async function coverBackfillRequest(request) {
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (request.method !== "POST")
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers },
    );
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing request body");
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.length;
        if (bytes > 20000) {
          await reader.cancel();
          throw new Error("Metadata batch is too large");
        }
        chunks.push(Buffer.from(part.value));
      }
    } finally {
      reader.releaseLock();
    }
    const books = coverBatchInput(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    try {
      return Response.json(await backfillCovers(books), { headers });
    } catch {
      return Response.json(
        { error: "Cover matching is temporarily unavailable" },
        { status: 503, headers },
      );
    }
  } catch {
    return Response.json(
      { error: "Invalid cover metadata batch" },
      { status: 400, headers },
    );
  }
}
