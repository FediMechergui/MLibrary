import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { groupBooks } from "../../shared/catalog-books.mjs";
import type { Book, ReaderFormat, SourcePreference } from "../types";
import { API, matchingReaderEdition, probeEdition } from "./api";
import { canSearch, isOfflineOnly } from "./catalogue-sources";
import { cachedRequest } from "./request-cache";
import { offlineBook } from "./state";
import { storageDeadline } from "./catalogue-cache";
import { readerCache } from "./reader-cache";
import {
  lookupProof,
  removeProofs,
  restoreProofs,
  storeProof,
  verificationKey,
  type Proof,
} from "./verification-cache";
type Preferences = Record<string, SourcePreference>;
const failed = new Map<string, number>();
const listeners = new Set<() => void>();
let failureRevision = 0;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const failureSnapshot = () => failureRevision;
const blocked = (id: string) => (failed.get(id) || 0) > Date.now();
const bundled = (id: string) =>
  id === "gutenberg:1342" || id === "gutenberg:11";

// A reader error takes precedence over both a cached search and a recent probe.
// Never discard an existing saved copy, bookmark or annotation.
export function noteUnreadable(id: string) {
  if (failed.size >= 256) failed.delete(failed.keys().next().value!);
  failed.set(id, Date.now() + 90000);
  readerCache.invalidate(id);
  removeProofs(id);
  failureRevision++;
  listeners.forEach((listener) => listener());
}

export function initialReaderFormat(
  book: Book,
  preferred: ReaderFormat,
  excluded: string,
) {
  const hit = lookupProof(verificationKey(API, book, preferred, excluded));
  return hit?.proof && "use" in hit.proof ? hit.proof.use : preferred;
}

async function check(
  book: Book,
  preferred: ReaderFormat,
  excluded: string,
  signal: AbortSignal,
): Promise<Proof> {
  const key = verificationKey(API, book, preferred, excluded);
  const cached = lookupProof(key);
  if (cached?.fresh) return cached.proof;
  return cachedRequest<Proof>(
    "reader-proof:" + key,
    async (shared) => {
      const deadline = AbortSignal.any([shared, AbortSignal.timeout(15500)]);
      let proof: Proof = null;
      for (const format of new Set<ReaderFormat>([preferred, "auto"])) {
        const result = await probeEdition(
          book,
          format,
          excluded,
          deadline,
        ).catch(() => null);
        shared.throwIfAborted();
        if (result?.type === "verified") {
          proof = { format: result.format, use: format };
          break;
        }
        if (result?.type === "source")
          proof = { alternative: result.alternative || undefined };
        if (deadline.aborted) break;
      }
      if (blocked(book.id)) return null;
      storeProof(key, book.id, proof);
      return proof;
    },
    signal,
    0,
  );
}

function confirmed(book: Book, format: ReaderFormat): Book {
  const label = format === "text" ? "TXT" : format.toUpperCase();
  return { ...book, access: "read", formats: [label] };
}

async function resolve(
  book: Book,
  prefs: Preferences,
  excluded: string,
  offline: Set<string>,
  online: boolean,
  signal: AbortSignal,
  allowReplacement: boolean,
): Promise<Book | null> {
  if (
    !canSearch(book.source) ||
    isOfflineOnly(book) ||
    !book.id.startsWith(book.source + ":") ||
    blocked(book.id)
  )
    return null;
  if (bundled(book.id)) return confirmed(book, "text");
  if (offline.has(book.id)) {
    const content = await offlineBook(book.id).catch(() => undefined);
    if (content?.type === "text" && content.text?.trim())
      return confirmed(book, "text");
    if (content?.type === "pdf" || content?.type === "epub") {
      const data = content.data;
      if (data instanceof Blob ? data.size : data.byteLength)
        return confirmed(book, content.type);
    }
  }
  if (!online) return null;
  const proof = await check(
    book,
    prefs[book.source]?.format || "auto",
    excluded,
    signal,
  );
  if (proof && "format" in proof) return confirmed(book, proof.format);
  if (
    !allowReplacement ||
    (book.source !== "loyalbooks" && book.source !== "openlibrary")
  )
    return null;
  // Only follow a matched edition, and verify it independently under its own ID.
  const offered = proof?.alternative;
  if (!offered && book.source !== "loyalbooks") return null;
  const replacement = await matchingReaderEdition(
    book,
    [],
    offered,
    excluded,
    signal,
  );
  return replacement
    ? resolve(replacement, prefs, excluded, offline, online, signal, false)
    : null;
}

export type ReadabilityOptions = {
  sources: Preferences;
  offline: Set<string>;
  online: boolean;
  active: boolean;
  refresh?: number;
  excluded: string;
};

// After the visible batch settles, prepare just the first few titles behind Load more.
// No new search pages, downloads or alternative-edition searches are started here.
export function useNextEditions(
  books: Book[],
  start: number,
  options: ReadabilityOptions,
  idle: boolean,
) {
  const { active, sources, offline, online, excluded } = options;
  useEffect(() => {
    if (!active || !idle || !online) return;
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      for (const book of books.slice(start, start + 4)) {
        if (signal.aborted || document.hidden) return;
        if (offline.has(book.id) || sources[book.source]?.enabled === false)
          continue;
        await resolve(
          book,
          sources,
          excluded,
          offline,
          true,
          signal,
          false,
        ).catch(() => null);
      }
    };
    const timer = window.setTimeout(() => void run(), 1500);
    return () => {
      clearTimeout(timer);
      queueMicrotask(() => controller.abort());
    };
  }, [books, start, active, sources, offline, online, excluded, idle]);
}

export function useReadableBooks(
  candidates: Book[],
  options: ReadabilityOptions,
  concurrency = 4,
) {
  const { sources, offline, online, active, excluded, refresh } = options;
  const failures = useSyncExternalStore(subscribe, failureSnapshot);
  const capacity = useRef(concurrency);
  const resume = useRef<(() => void) | null>(null);
  useEffect(() => {
    capacity.current = concurrency;
    resume.current?.();
  }, [concurrency]);
  const [restored, setRestored] = useState<"waiting" | "slow" | "ready">(
    "waiting",
  );
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      if (live) setRestored("slow");
    }, storageDeadline);
    void restoreProofs(API, blocked).then(() => {
      if (live) {
        clearTimeout(timer);
        setRestored("ready");
      }
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  const editions = useMemo(
    () =>
      candidates.flatMap((card) =>
        [card, ...(card.alternatives || [])].map(
          ({ alternatives, ...edition }) => edition,
        ),
      ),
    [candidates],
  );
  const [state, setState] = useState<{
    items: Map<string, Book>;
    pending: boolean;
    input: Book[];
  }>({ items: new Map(), pending: false, input: [] });
  useEffect(() => {
    if (!active) {
      setState({ items: new Map(), pending: false, input: editions });
      return;
    }
    let stopped = false;
    const controller = new AbortController();
    const { signal } = controller;
    const items = new Map<string, Book>();
    const stale = new Map<string, Book>();
    const queue = editions.filter((book) => {
      if (
        blocked(book.id) ||
        !canSearch(book.source) ||
        isOfflineOnly(book) ||
        !book.id.startsWith(book.source + ":")
      )
        return false;
      if (bundled(book.id)) {
        items.set(book.id, confirmed(book, "text"));
        return false;
      }
      if (offline.has(book.id)) return true;
      if (!online) return false;
      const hit = lookupProof(
        verificationKey(
          API,
          book,
          sources[book.source]?.format || "auto",
          excluded,
        ),
      );
      if (hit?.proof && "format" in hit.proof) {
        const target = hit.fresh ? items : stale;
        target.set(book.id, confirmed(book, hit.proof.format));
        return !hit.fresh;
      }
      return true;
    });
    const publish = (pending: boolean) =>
      setState({ items: new Map(items), pending, input: editions });
    publish(queue.length > 0);
    if (!queue.length || restored === "waiting") return;
    // Recheck older successes first and only show one while its check is actually in flight.
    if (stale.size)
      queue.sort((a, b) => Number(stale.has(b.id)) - Number(stale.has(a.id)));
    // Keep each publisher's work bounded, including on broad all-source searches.
    const running = new Map<string, number>();
    let inflight = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pump = () => {
      if (stopped) return;
      let showCached = false;
      while (queue.length && inflight < capacity.current) {
        const i = queue.findIndex(
          (book) => (running.get(book.source) || 0) < 2,
        );
        if (i < 0) break;
        const [book] = queue.splice(i, 1);
        const prior = stale.get(book.id);
        if (prior) {
          items.set(book.id, prior);
          showCached = true;
        }
        inflight++;
        running.set(book.source, (running.get(book.source) || 0) + 1);
        void resolve(book, sources, excluded, offline, online, signal, true)
          .catch(() => null)
          .then((result) => {
            if (stopped) return;
            if (result) items.set(book.id, result);
            else if (!items.delete(book.id)) return;
            timer ??= setTimeout(() => {
              timer = undefined;
              if (!stopped) publish(true);
            }, 65);
          })
          .finally(() => {
            if (stopped) return;
            running.set(book.source, (running.get(book.source) || 1) - 1);
            inflight--;
            if (!inflight && !queue.length) {
              clearTimeout(timer);
              publish(false);
            } else pump();
          });
      }
      if (showCached) publish(true);
    };
    resume.current = pump;
    pump();
    return () => {
      stopped = true;
      resume.current = null;
      // A second search lane can add editions. Let its queue join current reads first.
      queueMicrotask(() => controller.abort());
      clearTimeout(timer);
    };
  }, [editions, sources, excluded, offline, online, active, restored, refresh]);

  return useMemo(() => {
    const originals = new Map<string, string>();
    const ready = editions.flatMap((book) => {
      const result = state.items.get(book.id);
      if (
        !result ||
        (book.id !== result.id && sources[result.source]?.enabled === false) ||
        blocked(result.id) ||
        (!online && !offline.has(result.id) && !bundled(result.id))
      )
        return [];
      if (!originals.has(result.id)) originals.set(result.id, book.source);
      return [result];
    });
    return {
      books: groupBooks(ready),
      originals,
      busy:
        active &&
        !!editions.length &&
        (state.input !== editions || state.pending),
    };
  }, [state, editions, active, online, offline, sources, failures]);
}
