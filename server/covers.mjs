import { fetchUpstream } from "./catalog.mjs";
const cache = new Map(),
  pending = new Map();
const MAX = 128;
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
    author,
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
      .replace(/\p{M}/gu, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((s) => s.length > 1),
  );
export function matchingTitle(a, b) {
  const x = tokens(a),
    y = tokens(b);
  return (
    x.size &&
    y.size &&
    [...x].filter((t) => y.has(t)).length / Math.min(x.size, y.size) >= 0.75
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
      const query = new URLSearchParams({
        title: input.title,
        ...(input.author ? { author: input.author } : {}),
        lang: input.language,
        fields: "key,title,author_name,cover_i",
        limit: "6",
      });
      const data = await json(`/search.json?${query}`);
      const matches = (data.docs || []).filter(
        (b) =>
          matchingTitle(input.title, b.title) &&
          /^\/?(?:works\/)?OL\d+W$/.test(b.key),
      );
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
              edition.key?.split("/").pop(),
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
