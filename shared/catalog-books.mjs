import { collectionSources } from "./collections.mjs";
function checkDigit(firstTwelve) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(firstTwelve[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

export function normalizeIsbn(value) {
  const digits = String(value ?? "")
    .toUpperCase()
    .replace(/^ISBN(?:-1[03])?:?\s*/, "")
    .replace(/[-\s]/g, "");
  if (/^97[89]\d{10}$/.test(digits))
    return checkDigit(digits) === digits[12] ? digits : null;
  if (!/^\d{9}[\dX]$/.test(digits)) return null;
  let sum = 0;
  for (let i = 0; i < 10; i++)
    sum += (digits[i] === "X" ? 10 : Number(digits[i])) * (10 - i);
  if (sum % 11) return null;
  const prefix = "978" + digits.slice(0, 9);
  return prefix + checkDigit(prefix);
}

// Keep words, volume numbers and subtitles distinct. Fuzzy matches are unsafe
// for bookmarks and for choosing which provider's file a reader intended.
function words(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function workKey(book) {
  const title = words(book.title);
  if (!title || !book.authors?.length) return null;
  const authors = book.authors
    .map((name) =>
      words(
        String(name)
          .replace(/,\s*(?:ca\. )?\d{3,4}\s*[-–]\s*\d{0,4}$/, "")
          // Library records often expand initials, e.g. Wells, H. G. (Herbert George).
          .replace(/(,\s*[^(),]*\b[A-Z]\.[^(),]*)\s+\([^()]*\)$/, "$1")
          .replace(/^([^,]+),\s*([^,]+)$/, "$2 $1"),
      ),
    )
    .sort();
  if (
    authors.some(
      (name) =>
        !name ||
        /^(?:unknown(?: author)?|anonymous|anon|various|wikisource|anonyme|inconnu|مجهول)$/.test(
          name,
        ),
    )
  )
    return null;
  return [title, ...authors].join("|");
}

const preference = [
  "standardebooks",
  "gutenberg",
  "openiti",
  "gallica",
  "unglue",
  ...collectionSources,
  "oapen",
  "doab",
  "wikisource",
  "fadedpage",
  "globalgrey",
  "archive",
  "openlibrary",
];
function rank(b) {
  const order = preference.indexOf(b.source);
  return (
    (b.access === "read" ? 0 : b.access === "borrow" ? 200 : 100) +
    (order < 0 ? 90 : order)
  );
}

// Shared by the server, parallel indexed/live responses, and Load more.
// Alternatives remain independent editions. Never copy a URL, license,
// file format or reading position from one record onto another.
export function groupBooks(books) {
  const seen = new Set(),
    groups = [],
    keys = new Map();
  for (const card of books) {
    for (const record of [card, ...(card.alternatives || [])]) {
      const id = record.source + ":" + record.id;
      if (seen.has(id)) continue;
      seen.add(id);
      const { alternatives, ...book } = record;
      const language = book.language;
      const identities = [];
      if (language && language !== "und" && book.source !== "local") {
        if (book.editionKey) identities.push("edition:" + book.editionKey);
        for (const raw of book.isbn || []) {
          const isbn = normalizeIsbn(raw);
          if (isbn) identities.push("isbn:" + isbn);
        }
        const work = workKey(book);
        if (work) identities.push("work:" + work);
      }
      const matches = new Set();
      for (const key of identities) {
        const group = keys.get(language + ":" + key);
        if (group) matches.add(group);
      }
      let group = matches.values().next().value;
      if (!group) {
        group = { books: [], keys: [], index: groups.length };
        groups.push(group);
      } else if (matches.size > 1) {
        // A later provider may supply the ISBN connecting two earlier cards.
        for (const match of matches)
          if (match.index < group.index) group = match;
        for (const match of matches) {
          if (group === match) continue;
          group.books.push(...match.books);
          for (const k of match.keys) {
            keys.set(k, group);
            group.keys.push(k);
          }
          groups[match.index] = null;
        }
      }
      group.books.push(book);
      for (const identity of identities) {
        const key = language + ":" + identity;
        if (!keys.has(key)) {
          keys.set(key, group);
          group.keys.push(key);
        }
      }
    }
  }
  return groups.filter(Boolean).map(({ books }) => {
    if (books.length === 1) return books[0];
    const [first, ...alternatives] = books.sort(
      (a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id, "en"),
    );
    return { ...first, alternatives };
  });
}
