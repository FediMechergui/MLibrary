import { fetchUpstream, wikiCoverBatch } from "./catalog.mjs";
import { coverAuthor, coverBylineMatches } from "./covers.mjs";
const cache = new Map(),
  pending = new Map();
const normalize = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const titleKey = (value) => normalize(value);
const isWikisource = (book) =>
  /^wikisource:(en|fr|ar):[1-9]\d{0,15}$/.test(book.id) &&
  book.id.split(":")[1] === book.language;
const identity = (book) =>
  JSON.stringify([
    book.title,
    book.author,
    book.language,
    isWikisource(book) ? book.id : "",
  ]);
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
      author: coverAuthor(book.author),
      language: ["en", "fr", "ar"].includes(book.language)
        ? book.language
        : "en",
    };
  });
}
// Direct work links bridge different scripts (e.g. مقدمة ابن خلدون and
// The Muqaddimah). Accept only a sitelink for the exact Wikisource title
// and language, plus a book, literary work or written work classification.
async function linkedWorks(books) {
  const links = new Map();
  const groups = new Map();
  for (const book of books) {
    if (
      !isWikisource(book) ||
      (book.author && book.language !== "ar") ||
      /[|:/\u0000-\u001f]/.test(book.title) ||
      book.title.length > 240
    )
      continue;
    if (!groups.has(book.language)) groups.set(book.language, []);
    groups.get(book.language).push(book);
  }
  if (!groups.size) return links;
  const signal = AbortSignal.timeout(2500);
  const literary = new Set(["Q571", "Q7725634", "Q47461344", "Q8261"]);
  const values = (entity, property) =>
    (entity.claims?.[property] || [])
      .filter((claim) => claim.rank !== "deprecated")
      .map((claim) => claim.mainsnak?.datavalue?.value);
  await Promise.allSettled(
    [...groups].map(async ([language, group]) => {
      const site = language + "wikisource";
      const params = new URLSearchParams({
        action: "wbgetentities",
        format: "json",
        props: "claims|sitelinks",
        sites: site,
        sitefilter: site,
        titles: group.map((b) => b.title).join("|"),
      });
      const response = await fetchUpstream(
        "https://www.wikidata.org/w/api.php?" + params,
        {
          signal,
          timeoutMs: 2500,
          retries: 0,
        },
      );
      const { entities } = await response.json();
      for (const item of Object.values(entities || {})) {
        const title = item.sitelinks?.[site]?.title;
        const types = values(item, "P31").map((type) => type?.id);
        // A disambiguation page cannot become a book by title matching.
        if (types.includes("Q4167410")) {
          for (const book of group)
            if (book.title === title) links.set(book, null);
          continue;
        }
        if (!types.some((type) => literary.has(type))) continue;
        const ids = values(item, "P648")
          .filter(
            (id) => typeof id === "string" && /^OL[1-9]\d{0,15}W$/.test(id),
          )
          .slice(0, 3);
        if (ids.length)
          for (const book of group)
            if (book.title === title) links.set(book, ids);
      }
    }),
  );
  return links;
}
export function automaticCover(book, docs, workIds = []) {
  if (workIds === null) return null;
  const key = titleKey(book.title),
    author = coverAuthor(book.author);
  const covered = docs
    .filter(
      (doc) =>
        Number.isSafeInteger(doc.cover_i) &&
        doc.cover_i > 0 &&
        /^\/?(?:works\/)?OL\d+W$/.test(doc.key),
    )
    .sort((a, b) => (b.edition_count || 0) - (a.edition_count || 0));
  const linked = covered.find((doc) =>
    workIds.includes(doc.key.split("/").pop()),
  );
  const matches = covered.filter(
    (doc) =>
      titleKey(doc.title) === key &&
      coverBylineMatches(author, doc.author_name),
  );
  // Common short titles and ambiguous authorless matches need a manual choice.
  if (
    !linked &&
    !author &&
    (key.split(" ").length < 3 ||
      !matches[0]?.author_name?.length ||
      new Set(
        matches.map((doc) => normalize((doc.author_name || []).join(" "))),
      ).size !== 1)
  )
    return null;
  const choice = linked || matches[0];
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
        const links = await linkedWorks(missing);
        // One batch search instead of a request for every book or edition.
        const quoted = (value) => `"${normalize(value)}"`;
        const q = missing
          .flatMap((book) => [
            ...(links.get(book) || []).map((id) => 'key:"/works/' + id + '"'),
            `(title:${quoted(book.title)}${book.author ? ` AND author:${quoted(book.author)}` : ""})`,
          ])
          .join(" OR ");
        const response = await fetchUpstream(
          `https://openlibrary.org/search.json?${new URLSearchParams({ q, fields: "key,title,author_name,cover_i,edition_count", limit: "100" })}`,
          { timeoutMs: 8000, retries: 0 },
        );
        const data = await response.json();
        for (const book of missing) {
          if (cache.size >= 512) cache.delete(cache.keys().next().value);
          cache.set(identity(book), {
            value: automaticCover(book, data.docs || [], links.get(book)),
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
    const catalogue =
      new URL(request.url).searchParams.get("scope") === "catalogue";
    // Catalogue searches have already checked the Wikimedia page. Only
    // revisit it for older shelf entries that predate native thumbnails.
    const wiki = catalogue ? [] : books.filter(isWikisource);
    const direct = wiki.length
      ? await wikiCoverBatch(wiki, AbortSignal.timeout(3000)).catch(() => [])
      : [];
    const missing = books.filter(
      (book) => !direct.some((match) => match.id === book.id),
    );
    let result;
    try {
      result = await backfillCovers(missing);
    } catch {
      if (!direct.length)
        return Response.json(
          { error: "Cover matching is temporarily unavailable" },
          { status: 503, headers },
        );
    }
    if (!direct.length) return Response.json(result, { headers });
    return Response.json(
      {
        matches: [...direct, ...(result?.matches || [])],
        attribution: result?.matches.length
          ? "Wikisource, Open Library"
          : "Wikisource",
        checkedAt: new Date().toISOString(),
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Invalid cover metadata batch" },
      { status: 400, headers },
    );
  }
}
