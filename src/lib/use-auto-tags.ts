import { useEffect, useRef } from "react";
import type { AppState, ShelfEntry } from "../types";
import { lookupTags, sourceTags, tagIdentity } from "./book-tags";
import {
  meaningfulTags,
  hasSpecificTags,
  tagSourcesFor,
} from "../../shared/book-taxonomy.mjs";
// Keep existing automatic tags without re-querying the entire shelf on upgrade.
const tagsVersion = 1;
export function useAutoTags(
  state: AppState,
  update: (fn: (state: AppState) => AppState) => void,
  enabled = true,
) {
  const current = useRef(state);
  current.current = state;
  const candidate =
    enabled &&
    Object.values(state.shelf).find(
      (e) =>
        e.tagsMode !== "custom" &&
        ((e.tagsMode === "auto" && e.tagsVersion !== tagsVersion) ||
          (!e.tags?.length &&
            (!e.tagsCheckedAt || e.tagsCheckedAt < Date.now() - 86400000))),
    );
  const key = candidate ? tagIdentity(candidate.book) : "";
  const id = candidate ? candidate.book.id : "";
  useEffect(() => {
    if (!key || !enabled) return;
    const book = current.current.shelf[id]?.book;
    if (!book) return;
    const controller = new AbortController();
    const run = async () => {
      let tags = sourceTags(book);
      let sources: ShelfEntry["tagSources"];
      try {
        if (!hasSpecificTags(tags)) {
          const found = await lookupTags(book, controller.signal);
          tags = meaningfulTags([...found.tags, ...tags]);
          sources = found.sources;
        }
      } catch {
        /* Lookup must never block reading or overwrite personal tags. */
      }
      if (controller.signal.aborted) return;
      update((s) => {
        const e = s.shelf[book.id];
        if (!e || e.tagsMode === "custom" || tagIdentity(e.book) !== key)
          return s;
        const selected = meaningfulTags([...tags, ...(e.tags || [])]);
        return {
          ...s,
          shelf: {
            ...s.shelf,
            [book.id]: {
              ...e,
              tags: selected,
              tagSources: tagSourcesFor(sources ?? e.tagSources, selected),
              tagsMode: "auto",
              tagsVersion,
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
  }, [id, key, update, enabled]);
}
