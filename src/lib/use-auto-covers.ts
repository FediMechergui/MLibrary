import { useEffect, useRef } from "react";
import type { AppState, Book } from "../types";
import { API } from "./api";
import { updateBookDetails } from "./book-metadata";
export const coverIdentity = (book: Book) =>
  JSON.stringify([book.id, book.title, book.authors, book.language]);
async function usableCover(url: string, signal: AbortSignal): Promise<boolean> {
  if (
    !/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-L\.jpg\?default=false$/.test(
      url,
    ) ||
    signal.aborted
  )
    return false;
  return new Promise((resolve) => {
    const image = new Image();
    const done = (valid: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      if (!valid) image.src = "";
      resolve(valid);
    };
    const abort = () => done(false);
    const timer = setTimeout(() => done(false), 6000);
    image.onload = () =>
      done(image.naturalWidth > 10 && image.naturalHeight > 10);
    image.onerror = () => done(false);
    signal.addEventListener("abort", abort, { once: true });
    image.src = url;
  });
}
export function useAutoCovers(
  state: AppState,
  update: (fn: (s: AppState) => AppState) => void,
  enabled: boolean,
) {
  const current = useRef(state);
  current.current = state;
  const candidates = Object.values(state.shelf)
    .filter(
      (entry) =>
        !entry.book.cover &&
        entry.book.coverMode !== "custom" &&
        (!entry.coverLookup ||
          entry.coverLookup.identity !== coverIdentity(entry.book) ||
          entry.coverLookup.checkedAt < Date.now() - 86400000),
    )
    .slice(0, 8);
  const key = JSON.stringify(
    candidates.map((entry) => coverIdentity(entry.book)),
  );
  useEffect(() => {
    if (!enabled || state.preferences.autoCovers === false || key === "[]")
      return;
    const identities: string[] = JSON.parse(key);
    const books = Object.values(current.current.shelf)
      .filter((entry) => identities.includes(coverIdentity(entry.book)))
      .map((entry) => entry.book);
    const controller = new AbortController();
    const run = async () => {
      let matches: { id: string; cover: string; coverSource: string }[] = [];
      try {
        const response = await fetch(`${API}/api/cover-backfill`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            books: books.map((book) => ({
              id: book.id,
              title: book.title.slice(0, 500),
              author: book.authors[0]?.slice(0, 500) || "",
              language: book.language,
            })),
          }),
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15000),
          ]),
        });
        if (response.ok) {
          const data = await response.json();
          for (const match of (data.matches || []).slice(0, 8)) {
            if (controller.signal.aborted) return;
            if (
              books.some((book) => book.id === match.id) &&
              (await usableCover(match.cover, controller.signal))
            )
              matches.push(match);
          }
        }
      } catch {
        /* Reading and existing covers remain usable when the provider is offline. */
      }
      if (controller.signal.aborted) return;
      update((original) => {
        let next = original;
        for (const book of books) {
          const entry = next.shelf[book.id];
          if (
            !entry ||
            entry.book.cover ||
            entry.book.coverMode === "custom" ||
            coverIdentity(entry.book) !== coverIdentity(book)
          )
            continue;
          const match = matches.find((match) => match.id === book.id);
          if (match)
            next = updateBookDetails(next, {
              ...entry.book,
              ...match,
              originalCover: entry.book.originalCover ?? null,
              coverMode: "auto",
            });
          next = {
            ...next,
            shelf: {
              ...next.shelf,
              [book.id]: {
                ...next.shelf[book.id],
                coverLookup: {
                  identity: coverIdentity(book),
                  checkedAt: Date.now(),
                },
              },
            },
          };
        }
        return next;
      });
    };
    const timer = setTimeout(() => void run(), 2000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, enabled, state.preferences.autoCovers, update]);
}
