import { readerCache, mayWarmManifest } from "./reader-cache";
import { cataloguePage } from "./catalogue-cache";
import { publisherEdition } from "../../shared/edition-lookup.mjs";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { collectionKey } from "../../shared/collections.mjs";
import { groupBooks } from "../../shared/catalog-books.mjs";
import type {
  Book,
  BookContent,
  Language,
  SearchResult,
  Source,
  ReaderFormat,
} from "../types";
import { offlineBook, offlineFormat, saveOffline } from "./offline-books";
import {
  canSearch,
  catalogueBooks,
  isOfflineOnly,
  sourceNames,
} from "./catalogue-sources";
import { trustedSourceUrl } from "./source-view";
import { cachedRequest } from "./request-cache";
import { remainingRanges } from "./range-download";
export const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
export type DownloadProgress = {
  received: number;
  total: number;
  phase: "downloading" | "saving";
};
type DownloadOptions = {
  file?: {
    source: string;
    id: string;
    format: "pdf" | "epub";
  };
  signal?: AbortSignal;
  format?: ReaderFormat;
  exclude?: string;
  bypassOffline?: boolean;
  onProgress?: (progress: DownloadProgress) => void;
};
function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(45000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
async function request<T>(
  path: string,
  signal?: AbortSignal,
  cache?: RequestCache,
): Promise<T> {
  const response = await fetch(`${API}/api${path}`, {
    cache,
    signal: requestSignal(signal),
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(body.error || "The source is temporarily unavailable.");
  return body;
}
export const searchBooks = async (
  filters: {
    q: string;
    language: string;
    source: string;
    page: number;
    exclude?: string;
    lane?: "indexed";
  },
  signal?: AbortSignal,
  onPartial?: (result: SearchResult) => void,
): Promise<SearchResult> => {
  const mapped = publisherEdition(filters.q);
  if (mapped) {
    const allowed =
      filters.page === 1 &&
      ["all", mapped.source].includes(filters.source) &&
      ["all", mapped.language].includes(filters.language) &&
      !filters.exclude?.split(",").includes(mapped.source);
    return {
      books: allowed ? [mapped] : [],
      sources: [],
      errors: [],
      hasMore: false,
      page: filters.page,
      updatedAt: new Date().toISOString(),
    };
  }
  // Never include the query string or fragment of a pasted link in a request.
  const q = /^https?:\/\//i.test(filters.q.trim())
    ? filters.q.trim().split(/[?#]/, 1)[0]
    : filters.q;
  const fetchLane = (lane?: string, cached?: (value: SearchResult) => void) => {
    const path = `/search?${new URLSearchParams(Object.entries({ ...filters, q, ...(lane ? { lane } : {}) }).map(([k, v]) => [k, String(v)]))}`;
    const key = JSON.stringify([
      "search",
      API,
      q.trim().toLowerCase(),
      filters.language,
      filters.source,
      filters.page,
      filters.exclude || "",
      lane || filters.lane || "",
    ]);
    return cataloguePage<SearchResult>(
      key,
      () =>
        cachedRequest(
          path,
          async (shared) => {
            const result = await request<SearchResult>(path, shared);
            const excluded = new Set(filters.exclude?.split(","));
            return {
              ...result,
              books: catalogueBooks(result.books, excluded),
              sources: result.sources.filter(
                (s) => canSearch(s.source) && !excluded.has(s.source),
              ),
              errors: result.errors.filter(
                (s) => canSearch(s.source) && !excluded.has(s.source),
              ),
            };
          },
          signal,
        ),
      {
        signal,
        cached,
        persist: !/(?:https?:|md5:|annas:|[a-f0-9]{32})/i.test(q),
        // Keep useful partial results, and retry incomplete providers promptly.
        freshFor: (r) => (r.errors.length || r.stale ? 5000 : 180000),
        keep: (r) =>
          Array.isArray(r?.books) &&
          r.books.length > 0 &&
          Array.isArray(r.errors) &&
          Array.isArray(r.sources),
      },
    );
  };
  const hasLiveSearch =
    ["all", "archive", "wikisource", "openlibrary"].includes(filters.source) ||
    (filters.source === "aco" &&
      !!q &&
      ["ar", "all"].includes(filters.language));
  if (filters.lane || !hasLiveSearch || !onPartial)
    return fetchLane(undefined, onPartial);
  const lanes = new Map<string, SearchResult>();
  const merge = (): SearchResult => {
    // Preserve the order of already visible matches when a slower lane arrives.
    const arrived = [...lanes.values()];
    return {
      ...arrived[0],
      books: groupBooks(arrived.flatMap((r) => r.books)),
      sources: [
        ...new Map(
          arrived
            .flatMap((r) => r.sources)
            .sort((a, b) => a.count - b.count)
            .map((s) => [s.source + ":" + (s.language || ""), s]),
        ).values(),
      ],
      errors: arrived.flatMap((r) => r.errors),
      page: filters.page,
      hasMore: arrived.some((r) => r.hasMore),
      updatedAt: new Date().toISOString(),
    };
  };
  let resolved = 0;
  const outcomes = await Promise.allSettled(
    ["indexed", "live"].map(async (lane) => {
      const result = await fetchLane(lane, (old) => {
        if (signal?.aborted) return;
        lanes.set(lane, old);
        onPartial(merge());
      });
      signal?.throwIfAborted();
      lanes.set(lane, result);
      if (++resolved === 1) onPartial(merge());
    }),
  );
  signal?.throwIfAborted();
  if (!lanes.size)
    throw (
      outcomes.find((r) => r.status === "rejected") as PromiseRejectedResult
    ).reason;
  const result = merge();
  if (outcomes.some((r) => r.status === "rejected"))
    result.errors.push({
      source: "catalogue",
      message: "Some sources could not be reached. Retry to check them.",
    });
  return result;
};

// A work can have many unrelated translations or similarly titled editions.
// Match each pair independently so a third record cannot bridge two works.
export async function matchingReaderEdition(
  book: Book,
  editions: Book[],
  offered: Book | null | undefined,
  exclude: string,
  signal: AbortSignal,
) {
  if (
    !["openlibrary", "loyalbooks"].includes(book.source) ||
    !["en", "fr", "ar"].includes(book.language)
  )
    return;
  const { alternatives, ...work } = book;
  const disabled = new Set(exclude.split(","));
  const match = (books: Book[]) =>
    catalogueBooks(books, disabled)
      .flatMap<Book>((card) => [card, ...(card.alternatives || [])])
      .map(({ alternatives, ...edition }) => edition)
      .find(
        (edition) =>
          edition.access === "read" &&
          edition.source !== work.source &&
          edition.source !== "openlibrary" &&
          typeof edition.id === "string" &&
          edition.id.startsWith(edition.source + ":") &&
          edition.language === work.language &&
          groupBooks([work, edition]).length === 1,
      );
  const grouped = editions.some((item) => item.id === work.id)
    ? editions
    : alternatives || [];
  const existing = match(grouped);
  if (existing || offered === null) return existing;
  if (offered) return match([offered]);

  // Older content responses omit "alternative". Only consult the indexed
  // catalogue once, and skip directory-only sources with no direct files.
  const q = work.title.trim().slice(0, 160);
  if (!q || /^https?:\/\//i.test(q)) return;
  try {
    const result = await searchBooks(
      {
        q,
        language: work.language,
        source: "all",
        page: 1,
        lane: "indexed",
        exclude: [exclude, "oapen", "doab"].filter(Boolean).join(","),
      },
      AbortSignal.any([signal, AbortSignal.timeout(3500)]),
    );
    return match(result.books);
  } catch {
    signal.throwIfAborted();
    // The source link and import controls still work without this lookup.
  }
}
export const getSources = () =>
  cachedRequest(
    "sources",
    async (signal) => {
      const { sources } = await request<{ sources: Source[] }>(
        "/sources",
        signal,
      );
      return {
        sources: sources.filter(
          (s) =>
            s.id !== "local" &&
            Object.hasOwn(sourceNames, s.id) &&
            trustedSourceUrl(s.url),
        ),
      };
    },
    undefined,
    300000,
  );
export const getDiscoveryPreview = <T>(
  language: Language,
  signal?: AbortSignal,
  cached?: (value: T) => void,
) => {
  const path = "/discovery-preview?language=" + language;
  return cataloguePage<T>(
    API + path,
    () =>
      cachedRequest(path, (shared) => request<T>(path, shared), signal, 300000),
    {
      signal,
      cached,
      freshFor: 900000,
      keep: (value) =>
        !!value &&
        typeof value === "object" &&
        Object.keys(value).length > 0 &&
        Object.values(value).every((section) => Array.isArray(section?.books)),
    },
  );
};
export type TrendingFeed = {
  books: Book[];
  updatedAt: string | null;
  sourceUrl: string;
  stale?: boolean;
};
export function getTrending(
  language: Language | "all",
  signal: AbortSignal,
  cached?: (feed: TrendingFeed) => void,
) {
  const url = "/trending?language=" + language;
  return cataloguePage<TrendingFeed>(
    API + url,
    () =>
      cachedRequest(
        url,
        (shared) => request<TrendingFeed>(url, shared),
        signal,
        300000,
      ),
    {
      signal,
      cached,
      freshFor: 300000,
      keep: (feed) =>
        Array.isArray(feed?.books) && !!feed.books.length && !feed.stale,
    },
  );
}
export const importStandardBook = (url: string, signal?: AbortSignal) =>
  request<{ book: Book }>(
    `/import-standard?${new URLSearchParams({ url })}`,
    signal,
  );
export const importOpenAccessBook = (url: string, signal?: AbortSignal) =>
  request<{ book: Book }>(
    `/import-openaccess?${new URLSearchParams({ url })}`,
    signal,
  );
export const getSyncStatus = () =>
  request<{ status: string; records: number; lastSuccess?: string }>(
    "/sync-status",
  );
export const importCollectionBook = (
  url: string,
  source: string,
  signal?: AbortSignal,
) =>
  request<{ book: Book }>(
    `/import-collection?${new URLSearchParams({ url, source })}`,
    signal,
  );
export type RemoteBook = {
  type: "remote";
  format: "epub" | "pdf";
  url: string;
  attribution?: string;
  sourceUrl?: string;
  file?: DownloadOptions["file"];
};
type Proof = { type: "verified"; format: Exclude<ReaderFormat, "auto"> };

// Keep verification separate from loadBook. Browsing should never write files
// into the library or advance someone's reading position.
export async function probeEdition(
  book: Book,
  format: ReaderFormat,
  exclude: string,
  signal: AbortSignal,
) {
  const nativeLoyal =
    book.source === "loyalbooks" && Capacitor.getPlatform() === "android";
  const params = new URLSearchParams({
    id: book.id,
    language: book.language,
    reader: "3",
    format,
    ...(nativeLoyal ? {} : { probe: "1" }),
    ...(book.source === "openlibrary" && exclude ? { exclude } : {}),
  });
  const response = await request<BookContent | RemoteBook | Proof>(
    "/content?" + params,
    signal,
  );
  if (
    response.type === "verified" &&
    ["epub", "pdf", "text"].includes(response.format)
  )
    return response;
  if (response.type === "source") return response;
  // A previous deployment may still return a normal content response.
  if (
    response.type === "text" &&
    response.text?.trim() &&
    Array.isArray(response.chapters) &&
    !/^\s*<(?:!doctype|html|head|body|\?xml)\b/i.test(response.text) &&
    !response.text.includes("\0")
  )
    return { type: "verified", format: "text" } as const;
  if (response.type !== "remote" || !["pdf", "epub"].includes(response.format))
    return null;
  if (
    response.file &&
    (response.file.source !== book.source ||
      book.id !== response.file.source + ":" + response.file.id ||
      response.file.format !== response.format)
  )
    return null;
  let bytes: Uint8Array;
  if (nativeLoyal) {
    if (
      response.format !== "epub" ||
      !loyalAddress(response.url) ||
      response.file?.source !== "loyalbooks" ||
      book.id !== "loyalbooks:" + response.file.id
    )
      return null;
    const sample = await CapacitorHttp.get({
      url: response.url,
      disableRedirects: true,
      headers: { Range: "bytes=0-127", "Accept-Encoding": "identity" },
      responseType: "arraybuffer",
      connectTimeout: 6000,
      readTimeout: 6000,
    });
    signal.throwIfAborted();
    if (
      ![200, 206].includes(sample.status) ||
      sample.url !== response.url ||
      typeof sample.data !== "string"
    )
      return null;
    bytes = Uint8Array.from(
      atob(sample.data.replace(/\s/g, "").slice(0, 172)),
      (c) => c.charCodeAt(0),
    );
  } else {
    const part = await readerFileChunk(
      response.url,
      0,
      128,
      signal,
      response.file,
    );
    bytes = part.bytes;
  }
  // A ZIP signature alone can also be a document or an unrelated archive.
  const header = new TextDecoder("latin1").decode(bytes);
  const valid =
    response.format === "pdf"
      ? bytes.length >= 32 &&
        /^%PDF-[12]\.\d/.test(header) &&
        !header.includes("/Encrypt ")
      : bytes.length >= 58 &&
        header.startsWith("PK\x03\x04") &&
        !(bytes[6] & 1) &&
        (header.includes("mimetypeapplication/epub+zip") ||
          header.includes("META-INF/container.xml"));
  return valid
    ? ({ type: "verified", format: response.format } as const)
    : null;
}

export async function loadBook(
  book: Book,
  chapter?: string,
  options: DownloadOptions = {},
): Promise<{ content: BookContent; offline: boolean }> {
  options.signal?.throwIfAborted();
  const archived = isOfflineOnly(book);
  const local =
    options.bypassOffline && !archived && book.source !== "local"
      ? undefined
      : await offlineBook(book.id);
  options.signal?.throwIfAborted();
  if (
    local &&
    (!archived || (local.type !== "source" && local.type !== "pdf-url")) &&
    (!chapter ||
      (local.type === "text" &&
        (local.chapter === chapter ||
          Object.hasOwn(local.sections || {}, chapter))))
  )
    return {
      content:
        local.type === "text" && chapter && local.sections?.[chapter]
          ? { ...local, text: local.sections[chapter], chapter }
          : local,
      offline: true,
    };
  if (archived)
    return {
      content: {
        type: "source",
        available: false,
        url: "",
        message: "",
        attribution: book.rights,
      },
      offline: false,
    };
  if (book.source === "local")
    throw new Error(
      "The imported file is missing from this device. Please import it again.",
    );
  const data = await readerResponse(book, chapter, options);
  options.signal?.throwIfAborted();
  const downloadedText =
    data.type === "text" &&
    ["archive", "openlibrary", "oapen", "doab", "gallica", "openiti"].includes(
      book.source,
    ) &&
    !data.chapters.length;
  if (data.type !== "remote" && !downloadedText)
    return { content: data, offline: false };
  let content: BookContent;
  try {
    content =
      data.type === "remote"
        ? {
            ...(await downloadReaderFile(data.url, data.format, {
              ...options,
              file: data.file,
            })),
            attribution: data.attribution,
            sourceUrl: data.sourceUrl,
          }
        : data;
  } catch (error) {
    options.signal?.throwIfAborted();
    readerCache.invalidate(book.id);
    if (!(error instanceof SourceAccessError)) throw error;
    return {
      offline: false,
      content: {
        type: "source",
        reason: "restricted",
        available: false,
        url:
          (book.source === "openlibrary" &&
            data.sourceUrl &&
            trustedSourceUrl(data.sourceUrl)) ||
          trustedSourceUrl(book.sourceUrl) ||
          "",
        message: error.message,
        attribution: book.rights,
      },
    };
  }
  options.signal?.throwIfAborted();
  options.onProgress?.({ received: 1, total: 1, phase: "saving" });
  try {
    // Publish only a complete file. Interrupted downloads never become offline books.
    await saveOffline(book, content);
  } catch {
    readerCache.invalidate(book.id);
    throw new Error(
      "The downloaded book could not be saved. Free some device storage and try again.",
    );
  }
  return { content, offline: true };
}

function readerResponse(
  book: Book,
  chapter: string | undefined,
  options: DownloadOptions,
) {
  const path = `/content?${new URLSearchParams({
    id: book.id,
    language: book.language,
    reader: "3",
    format: options.format || "auto",
    ...(chapter ? { chapter } : {}),
    ...(book.source === "openlibrary" && options.exclude
      ? { exclude: options.exclude }
      : {}),
  })}`;
  const load = async (
    signal?: AbortSignal,
  ): Promise<BookContent | RemoteBook> => {
    const cache = options.bypassOffline ? "reload" : undefined;
    if (book.id === "gutenberg:1342" || book.id === "gutenberg:11") {
      const response = await fetch(`/data/${book.id.replace(":", "-")}.json`, {
        signal: requestSignal(signal),
        cache,
      });
      if (response.ok) return response.json();
    }
    return request<BookContent | RemoteBook>(path, signal, cache);
  };
  // Explicit retries need a fresh response. Bulk section downloads also pass
  // bypassOffline and should not fill the cache with the entire book.
  if (options.bypassOffline) {
    readerCache.invalidate(book.id);
    return load(options.signal);
  }
  if (options.exclude?.split(",").includes(book.source))
    return load(options.signal);
  return readerCache.read(book, path, load, options.signal);
}

export async function warmReaderManifest(
  book: Book,
  options: Pick<DownloadOptions, "format" | "exclude" | "signal"> = {},
) {
  if (
    options.signal?.aborted ||
    !mayWarmManifest(book, options.format, options.exclude)
  )
    return;
  try {
    if ((await offlineFormat(book.id)) || options.signal?.aborted) return;
    // Stop at the small manifest. Only loadBook may download or save a file.
    await readerResponse(book, undefined, options);
  } catch {
    // A speculative failure should never prevent an explicit open.
  }
}

export async function downloadTextSections(
  book: Book,
  content: Extract<BookContent, { type: "text" }>,
  signal?: AbortSignal,
) {
  if (book.source !== "openiti" || !content.chapters.length || content.sections)
    return content;
  const sections: Record<string, string> = {};
  for (const chapter of content.chapters) {
    if (!chapter.id || !/^part-[1-9]\d{0,3}$/.test(chapter.id))
      throw new Error("Invalid book section");
    signal?.throwIfAborted();
    const part =
      chapter.id === content.chapter
        ? content
        : (await loadBook(book, chapter.id, { signal, bypassOffline: true }))
            .content;
    if (part.type !== "text" || part.chapter !== chapter.id)
      throw new Error("Incomplete book section");
    sections[chapter.id] = part.text;
  }
  return { ...content, sections };
}
function archiveFileUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "archive.org" ||
    url.username ||
    url.password ||
    url.port ||
    !url.pathname.startsWith("/download/")
  )
    throw new Error("Unsupported source file");
  return url;
}
// The public Loyal Books EPUB endpoint accepts ordinary Android downloads,
// but may reject requests originating from cloud providers. Only download a
// canonical catalogue file. Never follow redirects or save a web response.
function loyalAddress(url: string) {
  return /^https:\/\/www\.loyalbooks\.com\/download\/epub\/[a-z0-9_-]+\.epub$/i.test(
    url,
  );
}
async function loyalEpub(url: string, options: DownloadOptions) {
  const unavailable = () =>
    new SourceAccessError(
      "The publisher did not supply this EPUB. Try another edition.",
    );
  if (!loyalAddress(url)) throw unavailable();
  options.signal?.throwIfAborted();
  try {
    const response = await CapacitorHttp.get({
      url,
      disableRedirects: true,
      responseType: "arraybuffer",
      connectTimeout: 12000,
      readTimeout: 25000,
    });
    options.signal?.throwIfAborted();
    if (
      response.status !== 200 ||
      response.url !== url ||
      typeof response.data !== "string"
    )
      throw unavailable();
    const bytes = Uint8Array.from(atob(response.data), (c) => c.charCodeAt(0));
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(bytes);
    if (!zip.file("META-INF/container.xml")) throw unavailable();
    options.signal?.throwIfAborted();
    options.onProgress?.({
      received: bytes.length,
      total: bytes.length,
      phase: "downloading",
    });
    return { type: "epub" as const, data: bytes.buffer };
  } catch {
    options.signal?.throwIfAborted();
    throw unavailable();
  }
}
export async function downloadReaderFile(
  value: string,
  format: "epub" | "pdf",
  options: DownloadOptions = {},
): Promise<Extract<BookContent, { type: "epub" | "pdf" }>> {
  options.onProgress?.({ received: 0, total: 0, phase: "downloading" });
  if (
    options.file?.source === "loyalbooks" &&
    format === "epub" &&
    Capacitor.getPlatform() === "android"
  )
    return loyalEpub(value, options);
  const first = await readerFileChunk(
    value,
    0,
    1024 * 1024,
    options.signal,
    options.file,
  );
  if (
    format === "pdf"
      ? new TextDecoder().decode(first.bytes.slice(0, 5)) !== "%PDF-"
      : first.bytes[0] !== 80 || first.bytes[1] !== 75
  )
    throw new Error("The source did not return a valid book file");
  // Blobs avoid allocating one enormous contiguous PDF buffer on a phone.
  options.onProgress?.({
    received: first.bytes.length,
    total: first.size,
    phase: "downloading",
  });
  const parts = await remainingRanges(
    first,
    (start, end, signal) =>
      readerFileChunk(value, start, end, signal, options.file),
    {
      signal: options.signal,
      concurrency: options.file?.source === "hindawi" ? 1 : 2,
      onProgress: (received) =>
        options.onProgress?.({
          received,
          total: first.size,
          phase: "downloading",
        }),
    },
  );
  options.signal?.throwIfAborted();
  const file = new Blob(parts, {
    type: format === "pdf" ? "application/pdf" : "application/epub+zip",
  });
  return format === "pdf"
    ? { type: "pdf", data: file }
    : { type: "epub", data: await file.arrayBuffer() };
}

export async function readerFileChunk(
  value: string,
  start: number,
  end: number,
  signal?: AbortSignal,
  file?: DownloadOptions["file"],
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (file) {
        if (
          !(
            collectionKey(file.source, file.id) ||
            (["oapen", "doab", "unglue", "fadedpage", "globalgrey"].includes(
              file.source,
            ) &&
              (file.source === "globalgrey"
                ? /^[a-z0-9][a-z0-9-]{0,220}$/
                : file.source === "fadedpage"
                  ? /^\d{6}[A-Z0-9]{2}$/
                  : /^\d{1,10}$/
              ).test(file.id))
          ) ||
          !["epub", "pdf"].includes(file.format)
        )
          throw new Error("Unsupported repository file");
        return await fetchFileRange(
          new URLSearchParams({
            ...file,
            start: String(start),
            end: String(end - 1),
          }),
          start,
          end,
          signal,
        );
      }
      return await fetchReaderFileChunk(value, start, end, signal);
    } catch (error) {
      if (
        attempt ||
        signal?.aborted ||
        !(
          error instanceof TypeError ||
          (error instanceof Error && error.name === "TimeoutError") ||
          error instanceof TemporaryDownloadError
        )
      )
        throw error;
    }
  }
  throw new Error("The book download could not be completed.");
}
class SourceAccessError extends Error {}
class TemporaryDownloadError extends Error {}
async function fetchReaderFileChunk(
  value: string,
  start: number,
  end: number,
  signal?: AbortSignal,
) {
  const candidate = new URL(value);
  if (
    candidate.origin === "https://standardebooks.org" &&
    !candidate.username &&
    !candidate.password
  ) {
    const match =
      /^\/ebooks\/([a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,4})\/downloads\/[-a-z0-9_]+\.epub$/.exec(
        candidate.pathname,
      );
    if (!match) throw new Error("Unsupported publisher file");
    return fetchFileRange(
      new URLSearchParams({
        source: "standardebooks",
        id: match[1],
        start: String(start),
        end: String(end - 1),
      }),
      start,
      end,
      signal,
    );
  }
  const url = archiveFileUrl(value);
  const parts = url.pathname.split("/");
  if (parts.length !== 4) throw new Error("Unsupported source file");
  const query = new URLSearchParams({
    id: decodeURIComponent(parts[2]),
    name: decodeURIComponent(parts[3]),
    start: String(start),
    end: String(end - 1),
  });
  return fetchFileRange(query, start, end, signal);
}
async function fetchFileRange(
  query: URLSearchParams,
  start: number,
  end: number,
  signal?: AbortSignal,
) {
  const response = await fetch(`${API}/api/file?${query}`, {
    signal: requestSignal(signal),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const message = error.error || "The book file could not be loaded.";
    if ([401, 403].includes(response.status))
      throw new SourceAccessError(message);
    throw [502, 503, 504].includes(response.status)
      ? new TemporaryDownloadError(message)
      : new Error(message);
  }
  const size = Number(response.headers.get("X-Book-Length"));
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    bytes.length !== Math.min(end, size) - start
  )
    throw new Error("The source returned an incomplete book file.");
  return { bytes, size };
}

export async function importCommunityBook(url: string, signal?: AbortSignal) {
  const safe = trustedSourceUrl(url);
  if (!safe) throw new Error("Unsupported publisher link");
  const result = await request<{ book: Book }>(
    `/import-community?${new URLSearchParams({ url: safe })}`,
    signal,
  );
  if (isOfflineOnly(result.book)) throw new Error("Unsupported publisher link");
  return result;
}
