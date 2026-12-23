import { collectionKey } from "../../shared/collections.mjs";
import type { Book, BookContent, ReaderFormat } from "../types";
import type { RemoteBook } from "./api";
import { canSearch, isOfflineOnly } from "./catalogue-sources";
import { cachedRequest } from "./request-cache";

type ResponseData = BookContent | RemoteBook;
type Entry = {
  id: string;
  sequence: number;
  expires: number;
  value?: ResponseData;
};

// Keep only a few recent chapters or manifests, never the PDF/EPUB bytes.
const entries = new Map<string, Entry>();
const maxEntries = 4;
const maxText = 512 * 1024;
const maxMetadata = 32 * 1024;
let sequence = 0;

function publicEdition(book: Book) {
  return (
    canSearch(book.source) &&
    !isOfflineOnly(book) &&
    book.access === "read" &&
    /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i.test(book.language) &&
    book.id.startsWith(book.source + ":") &&
    /^[a-z0-9]+:[a-z0-9][a-z0-9:._/-]{0,320}$/i.test(book.id) &&
    !book.id.includes("..") &&
    !book.id.includes("://")
  );
}

// Only endpoints that return file metadata without first downloading a book.
// For example Hindawi builds its response by retrieving the entire PDF.
export function mayWarmManifest(
  book: Book,
  format: ReaderFormat = "auto",
  exclude = "",
) {
  if (
    !publicEdition(book) ||
    exclude.split(",").includes(book.source) ||
    format === "text" ||
    !Array.isArray(book.formats) ||
    !book.formats.some(
      (f) =>
        (f === "PDF" || f === "EPUB") &&
        (format === "auto" || f === format.toUpperCase()),
    )
  )
    return false;
  const key = book.id.slice(book.source.length + 1);
  switch (book.source) {
    case "standardebooks":
      return /^[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,4}$/.test(key);
    case "unglue":
      return /^\d{1,10}$/.test(key);
    case "fadedpage":
      return /^\d{6}[A-Z0-9]{2}$/.test(key);
    case "globalgrey":
      return /^[a-z0-9][a-z0-9-]{0,220}$/.test(key);
    default:
      return (
        !["hindawi", "loyalbooks"].includes(book.source) &&
        collectionKey(book.source, key)
      );
  }
}

function reusable(book: Book, data: ResponseData) {
  if (data?.type === "text") {
    const { text, ...metadata } = data;
    return (
      typeof text === "string" &&
      text.length <= maxText &&
      !!text.trim() &&
      !/^\s*<(?:!doctype|html|head|body|\?xml)\b/i.test(text) &&
      !text.includes("\0") &&
      !data.sections &&
      typeof data.attribution === "string" &&
      typeof data.sourceUrl === "string" &&
      Array.isArray(data.chapters) &&
      data.chapters.length <= 512 &&
      data.chapters.every(
        (c) => typeof c?.title === "string" && typeof c.url === "string",
      ) &&
      JSON.stringify(metadata).length <= maxMetadata
    );
  }
  if (
    data?.type !== "remote" ||
    !["pdf", "epub"].includes(data.format) ||
    typeof data.url !== "string" ||
    !/^https:\/\/[a-z0-9.-]+\/[^?#\s]+$/i.test(data.url) ||
    JSON.stringify(data).length > maxMetadata
  )
    return false;
  if (data.file)
    return (
      data.file.source === book.source &&
      data.file.format === data.format &&
      book.id === data.file.source + ":" + data.file.id
    );
  if (book.source === "standardebooks")
    return (
      data.format === "epub" &&
      data.url.startsWith(
        "https://standardebooks.org/ebooks/" +
          book.id.slice(15) +
          "/downloads/",
      ) &&
      /\/downloads\/[-a-z0-9_]+\.epub$/.test(data.url)
    );
  return (
    ["archive", "openlibrary"].includes(book.source) &&
    data.url.startsWith("https://archive.org/download/")
  );
}

export const readerCache = {
  invalidate(id: string) {
    for (const [key, entry] of entries)
      if (entry.id === id) entries.delete(key);
  },
  async read(
    book: Book,
    path: string,
    load: (signal?: AbortSignal) => Promise<ResponseData>,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    if (!publicEdition(book) || path.length > 4096) return load(signal);
    const hit = entries.get(path);
    entries.delete(path);
    const entry: Entry =
      hit && hit.expires > Date.now()
        ? hit
        : { id: book.id, sequence: ++sequence, expires: Date.now() + 120_000 };
    if (entries.size >= maxEntries)
      entries.delete(entries.keys().next().value!);
    entries.set(path, entry);
    if (entry.value) return entry.value;

    // cachedRequest only shares the in-flight work. A retry gets a fresh
    // sequence so even an older request finishing late cannot repopulate it.
    return cachedRequest(
      "reader-content:" + entry.sequence,
      async (shared) => {
        shared.throwIfAborted();
        const value = await load(shared);
        if (
          !shared.aborted &&
          entries.get(path) === entry &&
          reusable(book, value)
        )
          entry.value = value;
        return value;
      },
      signal,
      0,
    );
  },
};
