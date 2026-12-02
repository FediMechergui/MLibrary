import { useEffect, useRef } from "react";
import type { AppState } from "../types";
import { lookupTags, sourceTags, tagIdentity } from "./book-tags";
import {
  meaningfulTags,
  hasSpecificTags,
} from "../../shared/book-taxonomy.mjs";
export function useAutoTags(
  state: AppState,
  update: (fn: (state: AppState) => AppState) => void,
  enabled = true,
) {
  const current = useRef(state);
  current.current = state;
  const candidate = Object.values(state.shelf).find(
    (e) =>
      e.tagsMode !== "custom" &&
      ((e.tagsMode === "auto" && e.tagsVersion !== 1) ||
        (!e.tags?.length &&
          (!e.tagsCheckedAt || e.tagsCheckedAt < Date.now() - 86400000))),
  );
  const key = candidate ? tagIdentity(candidate.book) : "";
  useEffect(() => {
    if (!key || !enabled) return;
    const book = Object.values(current.current.shelf).find(
      (e) => tagIdentity(e.book) === key,
    )?.book;
    if (!book) return;
    const controller = new AbortController();
    const run = async () => {
      let tags = sourceTags(book);
      try {
        if (!hasSpecificTags(tags))
          tags = meaningfulTags([
            ...(await lookupTags(book, controller.signal)).tags,
            ...tags,
          ]);
      } catch {
        /* Lookup must never block reading or overwrite personal tags. */
      }
      if (controller.signal.aborted) return;
      update((s) => {
        const e = s.shelf[book.id];
        if (!e || e.tagsMode === "custom" || tagIdentity(e.book) !== key)
          return s;
        return {
          ...s,
          shelf: {
            ...s.shelf,
            [book.id]: {
              ...e,
              tags: meaningfulTags([...tags, ...(e.tags || [])]),
              tagsMode: "auto",
              tagsVersion: 1,
              tagsCheckedAt: Date.now(),
            },
          },
        };
      });
    };
    const timer = setTimeout(() => void run(), 1100);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, update, enabled]);
}
