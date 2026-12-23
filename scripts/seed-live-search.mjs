import { readFile, rename, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";
import { searchProviders } from "../server/catalog.mjs";
import { collectionIndex } from "../server/collections.mjs";
import { parseBookId } from "../server/content.mjs";

// One public metadata page per editorial topic. These are fixed terms, never
// reader searches. The reader still checks each file before displaying a card.
const topics = {
  en: [
    "Frankenstein",
    "Jane Austen",
    "Shakespeare",
    "Dracula",
    "Sherlock Holmes",
    "history",
    "poetry",
    "adventure",
  ],
  fr: [
    "Victor Hugo",
    "Alexandre Dumas",
    "Jules Verne",
    "Les Misérables",
    "Gustave Flaubert",
    "histoire",
    "poésie",
    "roman",
  ],
  ar: [
    "ابن خلدون",
    "ألف ليلة وليلة",
    "المتنبي",
    "الجاحظ",
    "طه حسين",
    "تاريخ",
    "شعر",
    "الأدب العربي",
  ],
};
const sources = ["wikisource", "openlibrary", "archive", "aco"];
const destination = "server/data/live-search.json.gz";
const localAco = collectionIndex("aco").byId;
const selected = process.argv.slice(2);
if (selected.some((key) => !sources.includes(key)))
  throw new Error("Choose one or more live sources: " + sources.join(", "));
const requested = selected.length ? [...new Set(selected)] : sources;

function valid(book) {
  const { id, source, language, title } = book;
  if (
    !Object.hasOwn(topics, language) ||
    typeof title !== "string" ||
    !title.trim() ||
    typeof id !== "string" ||
    !sources.includes(source) ||
    !Array.isArray(book.authors) ||
    !book.authors.every((name) => typeof name === "string")
  )
    return false;
  try {
    const parsed = parseBookId(id);
    return (
      parsed.source === source &&
      (!parsed.language || parsed.language === language) &&
      (source !== "aco" || !localAco.has(parsed.id))
    );
  } catch {
    return false;
  }
}

const prior = new Map();
let previousCount = 0;
try {
  const snapshot = JSON.parse(gunzipSync(await readFile(destination)));
  previousCount = snapshot.books.length;
  for (const book of snapshot.books) if (valid(book)) prior.set(book.id, book);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

async function collect(source) {
  const fresh = new Map();
  let searches = 0,
    failures = 0;
  outer: for (const [language, queries] of Object.entries(topics)) {
    if (source === "aco" && language !== "ar") continue;
    for (const q of queries) {
      if (searches++) await delay(500);
      const result = await searchProviders({ source, q, language, page: 1 });
      const issue = result.errors[0];
      if (issue) {
        failures++;
        console.warn(source, language, issue.code);
        if (["access", "rate-limit"].includes(issue.code)) break outer;
        continue;
      }
      for (const card of result.books) {
        for (const { alternatives, ...book } of [
          card,
          ...(card.alternatives || []),
        ]) {
          if (book.source !== source || !valid(book) || fresh.has(book.id))
            continue;
          if (!book.languages?.length) book.languages = [book.language];
          fresh.set(book.id, book);
        }
      }
    }
    console.log(source, language, fresh.size, "unique records so far");
  }
  return { source, searches, failures, fresh };
}

// Serialize calls per publisher. Keep previous good rows when a request fails.
const results = await Promise.all(requested.map(collect));
const merged = new Map(prior);
for (const { source, searches, failures, fresh } of results) {
  const old = [...prior.values()].filter((row) => row.source === source);
  if (!failures && fresh.size >= 0.8 * old.length) {
    for (const row of old) merged.delete(row.id);
  }
  for (const [id, row] of fresh) merged.set(id, row);
  console.log(source, { searches, failures, received: fresh.size });
}
const books = [...merged.values()].sort((a, b) =>
  a.id.localeCompare(b.id, "en"),
);
for (const source of sources)
  console.log(
    source,
    Object.fromEntries(
      Object.keys(topics).map((language) => [
        language,
        books.filter((b) => b.source === source && b.language === language)
          .length,
      ]),
    ),
  );
if (!results.some((r) => r.fresh.size))
  throw new Error("No live metadata received; previous seed retained.");
if (
  previousCount !== books.length ||
  JSON.stringify(books) !== JSON.stringify([...prior.values()])
) {
  const temp = destination + "." + process.pid + ".tmp";
  await writeFile(
    temp,
    gzipSync(JSON.stringify({ updatedAt: new Date().toISOString(), books })),
  );
  await rename(temp, destination);
}
