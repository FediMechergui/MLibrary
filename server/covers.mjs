import { fetchUpstream } from "./catalog.mjs";
const cache = new Map(),
  pending = new Map();
const MAX = 128;
export function coverAuthor(value) {
  const name = String(value || "").trim();
  // The site label is a placeholder, not a byline. Library records also
  // commonly use inverted names and append their authors' life dates.
  if (/^(wikisource|ويكي مصدر)$/iu.test(name)) return "";
  return name
    .replace(/,\s*(?:ca\. )?\d{3,4}\s*[-–]\s*\d{0,4}$/, "")
    .replace(/(,\s*[^(),]*\b[A-Z]\.[^(),]*)\s+\([^()]*\)$/, "$1")
    .replace(/^([^,]+),\s*([^,]+)$/, "$2 $1")
    .trim();
}
export function coverOptionsInput(params) {
  const title = (params.get("title") || "").trim(),
    author = (params.get("author") || "").trim(),
    work = params.get("work") || "";
  if (
    !title ||
    title.length > 500 ||
    author.length > 500 ||
    (work && !/^OL\d+W$/.test(work))
  )
    throw Object.assign(new Error("Invalid cover search"), { status: 400 });
  return {
    title,
    author: coverAuthor(author),
    work,
    language: ["en", "fr", "ar"].includes(params.get("language"))
      ? params.get("language")
      : "en",
  };
}
const tokens = (s) =>
  new Set(
    String(s)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\p{M}\u0640]/gu, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((s) => s.length > 1),
  );
export function matchingTitle(a, b) {
  const x = tokens(a),
    y = tokens(b);
  return (
    x.size &&
    y.size &&
    [...x].filter((t) => y.has(t)).length / Math.max(x.size, y.size) >= 0.75
  );
}
export function coverBylineMatches(author, names) {
  const words = [...tokens(coverAuthor(author))].filter(
    (w) => !/^\d+$/.test(w),
  );
  return (
    !words.length ||
    (Array.isArray(names) &&
      names.some((name) => {
        const candidate = tokens(name);
        return words.every((w) => candidate.has(w));
      }))
  );
}
export async function coverOptions(input) {
  const key = JSON.stringify(input),
    cached = cache.get(key);
  if (cached && cached.expires > Date.now())
    return { ...cached.value, cached: true };
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    const json = async (path) =>
      (
        await fetchUpstream(`https://openlibrary.org${path}`, {
          timeoutMs: 7000,
          retries: 0,
        })
      ).json();
    const options = [],
      seen = new Set();
    const add = (id, title, work, edition) => {
      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        seen.has(id) ||
        options.length >= 16
      )
        return;
      seen.add(id);
      options.push({
        id: String(id),
        url: `https://covers.openlibrary.org/b/id/${id}-L.jpg?default=false`,
        thumbnail: `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`,
        title,
        provider: "Open Library",
        sourceUrl: `https://openlibrary.org/${edition ? `books/${edition}` : `works/${work}`}`,
      });
    };
    let work = input.work;
    if (!work) {
      const author = coverAuthor(input.author);
      const query = new URLSearchParams({
        title: input.title,
        ...(author ? { author } : {}),
        lang: input.language,
        fields: "key,title,author_name,cover_i,edition_count",
        limit: "6",
      });
      const data = await json(`/search.json?${query}`);
      const matches = (data.docs || [])
        .filter(
          (b) =>
            matchingTitle(input.title, b.title) &&
            (!b.author_name?.length ||
              coverBylineMatches(author, b.author_name)) &&
            /^\/?(?:works\/)?OL\d+W$/.test(b.key),
        )
        .sort((a, b) => (b.edition_count || 0) - (a.edition_count || 0));
      for (const b of matches) add(b.cover_i, b.title, b.key.split("/").pop());
      work = matches[0]?.key.split("/").pop();
    }
    let partial = false;
    if (work) {
      try {
        const data = await json(`/works/${work}/editions.json?limit=20`);
        for (const edition of data.entries || [])
          for (const id of edition.covers || [])
            add(
              id,
              edition.title || input.title,
              work,
              /^\/books\/OL\d+M$/.test(edition.key)
                ? edition.key.split("/").pop()
                : undefined,
            );
      } catch (error) {
        if (!options.length) throw error;
        partial = true;
      }
    }
    const value = {
      options,
      partial,
      attribution: "Open Library",
      attributionUrl: "https://openlibrary.org/dev/docs/api/covers",
      checkedAt: new Date().toISOString(),
    };
    if (cache.size >= MAX) cache.delete(cache.keys().next().value);
    cache.set(key, {
      value,
      expires: Date.now() + (options.length && !partial ? 86400000 : 300000),
    });
    return value;
  })();
  if (pending.size < MAX) pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}
