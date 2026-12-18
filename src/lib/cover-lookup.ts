import type { Book } from "../types";
import { API } from "./api";
import { canSearch, isOfflineOnly } from "./catalogue-sources";
import { displayAuthor } from "./citations";

type Match = { id: string; cover: string; coverSource: string };
type Result = { match?: Match; until: number };

// Bound the cache and never put a reader's catalogue history in localStorage.
const results = new Map<string, Result>();
const cached = (key: string) => {
  const hit = results.get(key);
  if (hit && hit.until > Date.now()) return hit;
  results.delete(key);
};
export const coverIdentity = (book: Book) =>
  JSON.stringify([
    book.id,
    book.title,
    book.authors,
    book.language,
    ...(book.source === "wikisource" ? ["v2"] : []),
  ]);
export function coverAuthor(name?: string) {
  const author = displayAuthor(name);
  return /^(?:Wikisource|Unknown(?: author)?|Wikisource contributors|ويكي مصدر|Wikisource,? l[’']édition libre)$/i.test(
    author,
  )
    ? ""
    : author;
}
export const canFillCatalogueCover = (book: Book) =>
  canSearch(book.source) &&
  !isOfflineOnly(book) &&
  book.coverMode !== "custom" &&
  !!book.title.trim();

export function resolvedBook(book: Book): Book {
  if (book.coverMode === "custom" || book.cover) return book;
  const match = cached(coverIdentity(book))?.match;
  return match
    ? {
        ...book,
        ...match,
        coverMode: "auto",
        originalCover: book.originalCover ?? null,
      }
    : book;
}
const validMatch = (match: Match) =>
  typeof match?.id === "string" &&
  ((typeof match.cover === "string" &&
    /^https:\/\/covers\.openlibrary\.org\/b\/id\/[1-9]\d{0,15}-L\.jpg\?default=false$/.test(
      match.cover,
    ) &&
    typeof match.coverSource === "string" &&
    /^https:\/\/openlibrary\.org\/works\/OL\d{1,16}W$/.test(
      match.coverSource,
    )) ||
    (/^wikisource:(en|fr|ar):[1-9]\d*$/.test(match.id) &&
      typeof match.cover === "string" &&
      /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/(?:wikipedia\/commons|wikisource\/(?:en|fr|ar))\/thumb\/[^?#\\\s]+\.(?:png|jpe?g|webp)$/i.test(
        match.cover,
      ) &&
      typeof match.coverSource === "string" &&
      match.coverSource.startsWith(
        "https://" + match.id.split(":")[1] + ".wikisource.org/wiki/File:",
      )));

async function usableCover(url: string, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  return new Promise((resolve) => {
    const image = new Image();
    const done = (valid: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      if (!valid) image.removeAttribute("src");
      resolve(valid);
    };
    const abort = () => done(false);
    const timer = setTimeout(abort, 6000);
    image.referrerPolicy = "no-referrer";
    image.onload = () =>
      done(image.naturalWidth > 10 && image.naturalHeight > 10);
    image.onerror = abort;
    signal.addEventListener("abort", abort, { once: true });
    image.src = url;
  });
}

export async function lookupCovers(
  books: Book[],
  signal: AbortSignal,
  scope: "shelf" | "catalogue",
) {
  const missing = books.filter((b) => {
    const hit = cached(coverIdentity(b));
    return (
      !hit || (scope === "shelf" && !hit.match && b.source === "wikisource")
    );
  });
  if (missing.length) {
    const response = await fetch(
      API +
        "/api/cover-backfill" +
        (scope === "catalogue" ? "?scope=catalogue" : ""),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          books: missing.map((b) => ({
            id: b.id,
            title: b.title.slice(0, 500),
            author: coverAuthor(b.authors[0]).slice(0, 500),
            language: b.language,
          })),
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      },
    );
    if (!response.ok) throw Error("Cover search unavailable");
    const data = await response.json();
    const matches: Match[] = Array.isArray(data.matches)
      ? data.matches.slice(0, 8).filter(validMatch)
      : [];
    await Promise.all(
      missing.map(async (book) => {
        const found = matches.find(
          (m) => m.id === book.id && m.cover !== book.cover,
        );
        const valid = found && (await usableCover(found.cover, signal));
        if (signal.aborted) return;
        if (results.size >= 256) results.delete(results.keys().next().value!);
        // Only the validated image and its credit may supplement a record.
        const match =
          valid && found
            ? {
                id: book.id,
                cover: found.cover,
                coverSource: found.coverSource,
              }
            : undefined;
        results.set(coverIdentity(book), {
          match,
          until: Date.now() + (match ? 86400000 : 3600000),
        });
      }),
    );
  }
  return books.flatMap((book) => cached(coverIdentity(book))?.match || []);
}

type Listener = (match: Match) => void;
type Request = { book: Book; listeners: Set<Listener> };
const visible = new Map<string, Request>();
let timer: ReturnType<typeof setTimeout> | undefined;
let running: AbortController | undefined;
let nextBatch = 0;

function schedule() {
  if (timer || running || !visible.size) return;
  timer = setTimeout(
    () => {
      timer = undefined;
      void flush();
    },
    Math.max(200, nextBatch - Date.now()),
  );
}
async function flush() {
  const batch = [...visible.entries()].slice(0, 8);
  if (!batch.length) return;
  const controller = new AbortController();
  running = controller;
  nextBatch = Date.now() + 1200;
  try {
    const matches = await lookupCovers(
      batch.map(([, r]) => r.book),
      controller.signal,
      "catalogue",
    );
    if (controller.signal.aborted) return;
    for (const [key, request] of batch) {
      const found = matches.find((m) => m.id === request.book.id);
      if (found)
        visible.get(key)?.listeners.forEach((receive) => receive(found));
    }
  } catch {
    // During an outage, leave the local art visible and pause the queue.
    if (!controller.signal.aborted) nextBatch = Date.now() + 30000;
  } finally {
    for (const [key, r] of batch)
      if (visible.get(key) === r) visible.delete(key);
    running = undefined;
    schedule();
  }
}

// Requests are shared by the home desk, results and details. Off-screen
// cards are removed from the queue before any metadata leaves the device.
export function observeCover(
  element: HTMLElement,
  book: Book,
  receive: Listener,
) {
  const key = coverIdentity(book);
  const hit = cached(key);
  if (hit) {
    if (hit.match) receive(hit.match);
    return;
  }
  const add = () => {
    const hit = cached(key);
    if (hit) {
      if (hit.match) receive(hit.match);
      return;
    }
    let entry = visible.get(key);
    if (!entry) {
      entry = { book, listeners: new Set() };
      visible.set(key, entry);
    }
    entry.listeners.add(receive);
    schedule();
  };
  const remove = () => {
    const entry = visible.get(key);
    entry?.listeners.delete(receive);
    if (entry && !entry.listeners.size) visible.delete(key);
    if (!visible.size) {
      clearTimeout(timer);
      timer = undefined;
      running?.abort();
    }
  };
  if (typeof IntersectionObserver === "undefined") {
    add();
    return remove;
  }
  const observer = new IntersectionObserver(
    ([event]) => (event.isIntersecting ? add() : remove()),
    { rootMargin: "90px" },
  );
  observer.observe(element);
  return () => {
    observer.disconnect();
    remove();
  };
}
