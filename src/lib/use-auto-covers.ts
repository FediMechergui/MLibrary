import { useEffect, useRef } from "react";
import type { AppState, Book } from "../types";
import { coverIdentity, lookupCovers } from "./cover-lookup";
import { updateBookDetails } from "./book-metadata";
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
        matches = await lookupCovers(books, controller.signal, "shelf");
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
