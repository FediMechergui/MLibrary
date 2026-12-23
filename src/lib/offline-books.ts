import { Capacitor, registerPlugin } from "@capacitor/core";
import { del, get, keys, set } from "idb-keyval";
import type { AppState, Book, BookContent } from "../types";
import { nativeLibrary } from "./device-library";

type Header = {
  id: string;
  type: "text" | "pdf" | "epub";
  book: Book;
  attribution?: string;
  sourceUrl?: string;
};
type Stored = { path?: string; size?: number; metadata?: string };
const files = registerPlugin<{
  begin(args: {
    id: string;
    size: number;
    metadata: string;
  }): Promise<{ token: string }>;
  append(args: { token: string; offset: number; data: string }): Promise<void>;
  finish(args: { token: string }): Promise<void>;
  abort(args: { token: string }): Promise<void>;
  get(args: { id: string }): Promise<Stored>;
  list(): Promise<{ ids: string[] }>;
  remove(args: { id: string }): Promise<void>;
}>("OfflineBooks");

const key = (id: string) => `book:${id}`;
const legacy = (id: string) => get<BookContent>(key(id));

async function locate(id: string) {
  const { path, size, metadata } = await files.get({ id });
  if (!path) return;
  const header: Header = JSON.parse(metadata || "null");
  if (header?.id !== id || !path.startsWith("file:///") || !size)
    throw new Error("Invalid offline book");
  return { header, path, size };
}

export async function offlineBook(
  id: string,
): Promise<BookContent | undefined> {
  if (!nativeLibrary) return legacy(id);
  const stored = await locate(id);
  if (!stored) return legacy(id).catch(() => undefined);
  const { path, size, header } = stored;
  const response = await fetch(Capacitor.convertFileSrc(path), {
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Cannot open offline book");
  const blob = await response.blob();
  if (blob.size !== size) throw new Error("Incomplete offline book");
  const { type, attribution, sourceUrl } = header;
  if (type === "text") return JSON.parse(await blob.text());
  if (type === "pdf")
    return {
      type,
      attribution,
      sourceUrl,
      data: blob.slice(0, size, "application/pdf"),
    };
  return { type, attribution, sourceUrl, data: await blob.arrayBuffer() };
}

/** Discovery and prefetch should not read a whole scan to see whether it exists. */
export async function offlineFormat(id: string) {
  if (nativeLibrary) {
    const stored = await locate(id);
    if (stored) return stored.header.type;
  }
  const content = await legacy(id);
  if (content?.type === "text" && content.text?.trim()) return content.type;
  if (content?.type === "pdf" || content?.type === "epub") {
    const { data } = content;
    if (data instanceof Blob ? data.size : data.byteLength) return content.type;
  }
}

// Queue operations on the same book only. In particular a late migration must
// never overwrite a fresh download, nor resurrect a deletion.
const operations = new Map<string, Promise<void>>();
function enqueue(id: string, work: () => Promise<void>) {
  const previous = operations.get(id);
  const next = (previous ? previous.then(work, work) : work()).finally(() => {
    if (operations.get(id) === next) operations.delete(id);
  });
  operations.set(id, next);
  return next;
}

function base64(part: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(part);
  });
}

async function store(book: Book, content: BookContent) {
  if (content.type === "pdf-url" || content.type === "source")
    throw new Error("Offline copy requires a complete file");
  const { id } = book;
  const payload =
    content.type === "text"
      ? new Blob([JSON.stringify(content)])
      : content.data instanceof Blob
        ? content.data
        : new Blob([content.data]);
  const metadata = JSON.stringify({
    id,
    book,
    type: content.type,
    attribution: content.attribution,
    sourceUrl: content.sourceUrl,
  } satisfies Header);
  const { token } = await files.begin({ id, size: payload.size, metadata });
  try {
    const chunk = 384 * 1024;
    for (let offset = 0; offset < payload.size; offset += chunk) {
      const data = await base64(payload.slice(offset, offset + chunk));
      await files.append({ token, offset, data });
    }
    await files.finish({ token });
  } catch (error) {
    await files.abort({ token }).catch(() => {});
    throw error;
  }
}

export function saveOffline(book: Book, content: BookContent) {
  if (!nativeLibrary) return set(key(book.id), content);
  return enqueue(book.id, () => store(book, content));
}

export function deleteOffline(id: string) {
  if (!nativeLibrary) return del(key(id));
  return enqueue(id, async () => {
    await files.remove({ id });
    await del(key(id)).catch(() => {});
  });
}

/** Resume an interrupted upgrade one book at a time without blocking the UI. */
export async function migrateBooks(
  snapshot: AppState,
  present: (book: Book) => void,
  active: (id: string) => boolean,
  progress: (step: string) => void,
) {
  const native = new Set((await files.list()).ids);
  for (const id of native) {
    const entry = snapshot.shelf[id];
    if (entry) {
      if (!entry.offline && active(id)) present(entry.book);
    } else if (!snapshot.sync?.clocks[`shelf:${id}`]) {
      // Process killed between publishing the bytes and creating the shelf row.
      const book = (await locate(id))?.header.book;
      if (book?.id === id) present(book);
    }
  }
  const outstanding = Object.keys(snapshot.shelf).filter(
    (id) => !native.has(id),
  );
  if (!outstanding.length) return;
  const available = new Set(await keys());
  const total = outstanding.filter((id) => available.has(key(id))).length;
  let index = 0;
  let failed = false;
  for (const id of outstanding) {
    if (!available.has(key(id))) {
      if (snapshot.shelf[id].offline && active(id)) failed = true;
      continue;
    }
    try {
      progress(`${++index} / ${total}`);
      await enqueue(id, async () => {
        if (!active(id) || (await locate(id))) return;
        const original = await legacy(id);
        if (!original) throw new Error("Missing legacy book");
        await store(snapshot.shelf[id].book, original);
        if (active(id)) present(snapshot.shelf[id].book);
        // Only retire a legacy copy after the new manifest is durable.
        await del(key(id)).catch(() => {});
      });
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error("Some offline copies could not be protected");
}
