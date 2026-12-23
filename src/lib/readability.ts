import { useEffect, useMemo, useState } from "react";
import { groupBooks } from "../../shared/catalog-books.mjs";
import type { Book, ReaderFormat, SourcePreference } from "../types";
import { matchingReaderEdition, probeEdition } from "./api";
import { canSearch, isOfflineOnly } from "./catalogue-sources";
import { cachedRequest } from "./request-cache";
import { offlineBook } from "./state";

type Preferences = Record<string, SourcePreference>;
type Proof =
  | { format: ReaderFormat; use: ReaderFormat }
  | { alternative?: Book }
  | null;
const cache = new Map<string, { proof: Proof; expires: number; id: string }>();
const failed = new Map<string, number>();
const blocked = (id: string) => (failed.get(id) || 0) > Date.now();
const bundled = (id: string) =>
  id === "gutenberg:1342" || id === "gutenberg:11";

function cacheKey(book: Book, format: ReaderFormat, excluded: string) {
  return JSON.stringify([
    book.id,
    book.language,
    format,
    book.source === "openlibrary" ? excluded : "",
  ]);
}

// A reader error takes precedence over both a cached search and a recent probe.
// Never discard an existing saved copy, bookmark or annotation.
export function noteUnreadable(id: string) {
  if (failed.size >= 256) failed.delete(failed.keys().next().value!);
  failed.set(id, Date.now() + 90000);
  for (const [key, entry] of cache) if (entry.id === id) cache.delete(key);
}

export function initialReaderFormat(
  book: Book,
  preferred: ReaderFormat,
  excluded: string,
) {
  const hit = cache.get(cacheKey(book, preferred, excluded));
  return hit && hit.expires > Date.now() && hit.proof && "use" in hit.proof
    ? hit.proof.use
    : preferred;
}

async function check(
  book: Book,
  preferred: ReaderFormat,
  excluded: string,
  signal: AbortSignal,
): Promise<Proof> {
  const key = cacheKey(book, preferred, excluded);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.proof;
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
      if (cache.size >= 512) cache.delete(cache.keys().next().value!);
      const readable = proof && "format" in proof;
      cache.set(key, {
        id: book.id,
        proof,
        expires: Date.now() + (readable ? 600000 : 60000),
      });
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
  excluded: string;
};

export function useReadableBooks(
  candidates: Book[],
  options: ReadabilityOptions,
  concurrency = 4,
) {
  const { sources, offline, online, active, excluded } = options;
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
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const items = new Map<string, Book>();
    const queue = editions.filter((book) => {
      if (blocked(book.id)) return false;
      if (bundled(book.id)) {
        items.set(book.id, confirmed(book, "text"));
        return false;
      }
      if (offline.has(book.id)) return true;
      if (!online) return false;
      const hit = cache.get(
        cacheKey(book, sources[book.source]?.format || "auto", excluded),
      );
      if (
        hit &&
        hit.expires > Date.now() &&
        hit.proof &&
        "format" in hit.proof
      ) {
        items.set(book.id, confirmed(book, hit.proof.format));
        return false;
      }
      return true;
    });
    const publish = (pending: boolean) =>
      setState({ items: new Map(items), pending, input: editions });
    publish(queue.length > 0);
    if (!queue.length) return;
    // Keep each publisher's work bounded, including on broad all-source searches.
    const running = new Map<string, number>();
    let inflight = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pump = () => {
      if (signal.aborted) return;
      while (queue.length && inflight < concurrency) {
        const i = queue.findIndex(
          (book) => (running.get(book.source) || 0) < 2,
        );
        if (i < 0) break;
        const [book] = queue.splice(i, 1);
        inflight++;
        running.set(book.source, (running.get(book.source) || 0) + 1);
        void resolve(book, sources, excluded, offline, online, signal, true)
          .then((result) => {
            if (!result || signal.aborted) return;
            items.set(book.id, result);
            timer ??= setTimeout(() => {
              timer = undefined;
              if (!signal.aborted) publish(true);
            }, 65);
          })
          .catch(() => {}) // An unavailable edition must never hide another result.
          .finally(() => {
            if (signal.aborted) return;
            running.set(book.source, (running.get(book.source) || 1) - 1);
            inflight--;
            if (!inflight && !queue.length) {
              clearTimeout(timer);
              publish(false);
            } else pump();
          });
      }
    };
    pump();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [editions, sources, excluded, offline, online, active, concurrency]);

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
  }, [state, editions, active, online, offline, sources]);
}
