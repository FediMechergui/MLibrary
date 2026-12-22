import { collectionNames } from "../../shared/collections.mjs";
import type { Book } from "../types";

export const searchableSources: Record<string, string> = {
  openiti: "OpenITI · KITAB",
  unglue: "Unglue.it",
  fadedpage: "Faded Page",
  globalgrey: "Global Grey",
  gutenberg: "Project Gutenberg",
  wikisource: "Wikisource",
  openlibrary: "Open Library",
  archive: "Internet Archive",
  standardebooks: "Standard Ebooks",
  oapen: "OAPEN Library",
  gallica: "Gallica · BnF",
  doab: "Directory of Open Access Books",
  ...collectionNames,
};
export const sourceNames: Record<string, string> = {
  ...searchableSources,
  qdl: "Qatar Digital Library",
  local: "MLibrary",
};

export const canSearch = (source: string) =>
  Object.hasOwn(searchableSources, source);

// A saved book may outlive its provider. Keep the content and reading history,
// but never use a retired provider to fetch new content or alternate editions.
export function isOfflineOnly(book: Book) {
  return (
    !Object.hasOwn(sourceNames, book.source) ||
    /^(annas|libgen|memory):/.test(book.id)
  );
}

export function catalogueBooks(books: Book[], excluded = new Set<string>()) {
  const allowed = (book: Book) =>
    canSearch(book.source) &&
    !isOfflineOnly(book) &&
    !excluded.has(book.source);
  return books.filter(allowed).map((book) => {
    if (!book.alternatives) return book;
    return {
      ...book,
      alternatives: book.alternatives
        .filter(allowed)
        .map(({ alternatives, ...edition }) => edition),
    };
  });
}

export function visibleCover(book: Book, value: string | null) {
  if (!value || !isOfflineOnly(book)) return value;
  // Retain uploaded covers and Open Library choices without contacting an
  // archived provider's old image host when a shelf or backup is reopened.
  return /^(data:image\/|https:\/\/covers\.openlibrary\.org\/)/i.test(value)
    ? value
    : null;
}
