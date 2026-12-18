import {
  deduplicate,
  fetchUpstream,
  openLibraryEditionFields,
  openLibraryWork,
} from "./catalog.mjs";
import { readLimited } from "./content.mjs";
import { store } from "./storage.mjs";
import { withUpstreamDeadline } from "./upstream.mjs";

const sourceUrl = "https://openlibrary.org/trending/daily";
const feed = sourceUrl + ".json?limit=60&fields=" + openLibraryEditionFields;
const cacheKey = "openlibrary/trending-daily-v1";
const hour = 3600000;
const freshFor = 3 * hour;
const keepFor = 24 * hour;
const retryAfter = 5 * 60000;

async function fetchDaily() {
  const response = await fetchUpstream(feed, { redirect: "error", retries: 0 });
  const data = JSON.parse(await readLimited(response, 2 * 1024 * 1024));
  const books = data.works
    .slice(0, 60)
    .map((work) => openLibraryWork(work))
    .filter(Boolean);
  if (!books.length) throw new Error("No usable Open Library works");
  return books;
}

// The same small, public snapshot serves all languages. Coalesce cold reads
// and refreshes, including callers requesting different language filters.
export function createTrendingFeed({
  now = Date.now,
  storage = store,
  load = fetchDaily,
} = {}) {
  let snapshot,
    pending,
    retryAt = 0;
  const recent = (age) => snapshot && now() - snapshot.savedAt < age;
  async function refresh() {
    try {
      const stored = await storage().get(cacheKey, { type: "json" });
      if (
        stored?.savedAt > (snapshot?.savedAt || 0) &&
        stored.savedAt <= now() &&
        Array.isArray(stored.books) &&
        stored.books.length &&
        stored.books.length <= 60 &&
        stored.books.every(
          (book) =>
            book?.source === "openlibrary" && Array.isArray(book.languages),
        )
      )
        snapshot = stored;
    } catch {
      // A cache outage should not disable the provider.
    }
    if (recent(freshFor)) return;
    try {
      const books = await withUpstreamDeadline(6000, load);
      snapshot = { books, savedAt: now() };
    } catch {
      // Never replace a good snapshot with an access page or an empty result.
      retryAt = now() + retryAfter;
      return;
    }
    try {
      await storage().setJSON(cacheKey, snapshot);
    } catch {
      // Keep the in-memory copy on a failed cache write.
    }
  }
  return async (language = "all") => {
    if (!recent(freshFor) && now() >= retryAt) {
      pending ??= refresh().finally(() => {
        pending = undefined;
      });
      await pending;
    }
    const current = recent(keepFor) ? snapshot : null;
    const books = current?.books || [];
    const matching =
      language === "all"
        ? books
        : books
            .filter((book) => book.languages.includes(language))
            .map((book) => ({ ...book, language }));
    return {
      books: deduplicate(matching).slice(0, 18),
      sourceUrl,
      updatedAt: current ? new Date(current.savedAt).toISOString() : null,
      ...(!recent(freshFor) ? { stale: true } : {}),
    };
  };
}

export const trending = createTrendingFeed();
