import type {
  Book,
  BookContent,
  SearchResult,
  Source,
  ReaderFormat,
} from "../types";
import { offlineBook, saveOffline } from "./state";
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
    source:
      | "oapen"
      | "doab"
      | "hindawi"
      | "unglue"
      | "fadedpage"
      | "memory"
      | "libgen"
      | "globalgrey";
    id: string;
    format: "pdf" | "epub";
  };
  signal?: AbortSignal;
  format?: ReaderFormat;
  bypassOffline?: boolean;
  onProgress?: (progress: DownloadProgress) => void;
};
function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(45000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API}/api${path}`, {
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
  },
  signal?: AbortSignal,
  onPartial?: (result: SearchResult) => void,
): Promise<SearchResult> => {
  const fetchLane = (lane?: string) => {
    const path = `/search?${new URLSearchParams(Object.entries({ ...filters, ...(lane ? { lane } : {}) }).map(([k, v]) => [k, String(v)]))}`;
    return cachedRequest(
      path,
      (shared) => request<SearchResult>(path, shared),
      signal,
    );
  };
  if (filters.source !== "all" || !onPartial) return fetchLane();
  const arrived: SearchResult[] = [];
  const merge = (): SearchResult => ({
    ...arrived[0],
    books: [
      ...new Map(
        arrived.flatMap((r) => r.books).map((b) => [b.id, b]),
      ).values(),
    ],
    sources: arrived.flatMap((r) => r.sources),
    errors: arrived.flatMap((r) => r.errors),
    page: filters.page,
    hasMore: arrived.some((r) => r.hasMore),
    updatedAt: new Date().toISOString(),
  });
  const outcomes = await Promise.allSettled(
    ["indexed", "live"].map(async (lane) => {
      const result = await fetchLane(lane);
      signal?.throwIfAborted();
      arrived.push(result);
      onPartial(merge());
    }),
  );
  signal?.throwIfAborted();
  if (!arrived.length)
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
export const getSources = () =>
  cachedRequest(
    "sources",
    (signal) => request<{ sources: Source[] }>("/sources", signal),
    undefined,
    300000,
  );
export const getDiscoveryPreview = <T>(signal?: AbortSignal) =>
  cachedRequest(
    "discovery-preview",
    (shared) => request<T>("/discovery-preview", shared),
    signal,
    300000,
  );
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
export async function loadBook(
  book: Book,
  chapter?: string,
  options: DownloadOptions = {},
): Promise<{ content: BookContent; offline: boolean }> {
  const local = options.bypassOffline ? undefined : await offlineBook(book.id);
  options.signal?.throwIfAborted();
  if (
    local &&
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
  if (["gutenberg:1342", "gutenberg:11"].includes(book.id)) {
    const response = await fetch(`/data/${book.id.replace(":", "-")}.json`, {
      signal: requestSignal(options.signal),
    });
    if (response.ok) return { content: await response.json(), offline: false };
  }
  if (book.source === "local")
    throw new Error(
      "The imported file is missing from this device. Please import it again.",
    );
  const data = await request<
    | BookContent
    | {
        type: "remote";
        format: "epub" | "pdf";
        url: string;
        attribution?: string;
        sourceUrl?: string;
        file?: DownloadOptions["file"];
      }
  >(
    `/content?${new URLSearchParams({ id: book.id, language: book.language, reader: "3", format: options.format || "auto", ...(chapter ? { chapter } : {}) })}`,
    options.signal,
  );
  const downloadedText =
    data.type === "text" &&
    ["archive", "openlibrary", "oapen", "doab", "gallica", "openiti"].includes(
      book.source,
    ) &&
    !data.chapters.length;
  if (data.type !== "remote" && !downloadedText)
    return { content: data, offline: false };
  const content: BookContent =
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
  options.signal?.throwIfAborted();
  options.onProgress?.({ received: 1, total: 1, phase: "saving" });
  try {
    // Publish only a complete file. Interrupted downloads never become offline books.
    await saveOffline(book.id, content);
  } catch {
    throw new Error(
      "The downloaded book could not be saved. Free some device storage and try again.",
    );
  }
  return { content, offline: true };
}
export async function downloadTextSections(
  book: Book,
  content: Extract<BookContent, { type: "text" }>,
  signal?: AbortSignal,
) {
  if (book.source !== "openiti" || !content.chapters.length || content.sections)
    return content;
  const sections: Record<string, string> = {};
  let total = 0;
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
    total += new TextEncoder().encode(part.text).length;
    if (total > 50 * 1024 * 1024)
      throw new Error("This book exceeds the offline text limit");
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
export async function downloadReaderFile(
  value: string,
  format: "epub" | "pdf",
  options: DownloadOptions = {},
): Promise<Extract<BookContent, { type: "epub" | "pdf" }>> {
  options.onProgress?.({ received: 0, total: 0, phase: "downloading" });
  const first = await readerFileChunk(
    value,
    0,
    1024 * 1024,
    options.signal,
    options.file,
  );
  if (first.size > (format === "pdf" ? 500 : 50) * 1024 * 1024)
    throw new Error(
      `This file exceeds the ${format === "pdf" ? 500 : 50} MB download limit.`,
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
          ![
            "oapen",
            "doab",
            "hindawi",
            "unglue",
            "fadedpage",
            "globalgrey",
            "memory",
            "libgen",
          ].includes(file.source) ||
          !(
            file.source === "libgen"
              ? /^[a-f0-9]{32}$/
              : file.source === "memory"
                ? /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
                : file.source === "globalgrey"
                  ? /^[a-z0-9][a-z0-9-]{0,220}$/
                  : file.source === "fadedpage"
                    ? /^\d{6}[A-Z0-9]{2}$/
                    : /^\d{1,10}$/
          ).test(file.id) ||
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
    throw [502, 503, 504].includes(response.status)
      ? new TemporaryDownloadError(message)
      : new Error(message);
  }
  const size = Number(response.headers.get("X-Book-Length"));
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > 500 * 1024 * 1024 ||
    bytes.length !== Math.min(end, size) - start
  )
    throw new Error("The source returned an incomplete book file.");
  return { bytes, size };
}

export const importCommunityBook = (url: string, signal?: AbortSignal) =>
  request<{ book: Book }>(
    `/import-community?${new URLSearchParams({ url })}`,
    signal,
  );
