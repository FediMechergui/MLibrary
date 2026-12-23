import { clear, createStore, delMany, get, keys, set } from "idb-keyval";

// Catalogue metadata is disposable and independent of the shelf and offline files.
// The directory contains only timestamps and opaque keys, never raw search inputs.
type Key = [number, string];
type Snapshot<T> = { saved: number; value: T };
const pages = new Map<string, Snapshot<unknown>>();
const store = createStore("mlibrary-catalogue-v1", "pages");
const maxPages = 20;
export const day = 24 * 60 * 60 * 1000;
let revision = 0;
// Open the tiny directory alongside startup. A new query can miss immediately
// without a separate IndexedDB round trip for each search lane.
async function pageDirectory(): Promise<Key[]> {
  try {
    const directory = (await keys<Key>(store)).reverse();
    const now = Date.now();
    const seen = new Set<string>();
    const discard: Key[] = [];
    const current = directory.filter((key) => {
      const [stamp, id] = key;
      if (
        seen.has(id) ||
        seen.size >= maxPages ||
        now - stamp >= day ||
        stamp > now
      ) {
        discard.push(key);
        return false;
      }
      seen.add(id);
      return true;
    });
    if (discard.length) void delMany(discard, store).catch(() => {});
    return current;
  } catch {
    return [];
  }
}
let directory =
  typeof window === "undefined" ? Promise.resolve<Key[]>([]) : pageDirectory();
// Some Android WebViews need several frames to deserialize a cached page.
// This is a deadline for stalled storage, not a delay on a miss.
export const storageDeadline = 350;

async function digest(key: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function remember(key: string, page: Snapshot<unknown>) {
  pages.delete(key);
  if (pages.size >= maxPages) pages.delete(pages.keys().next().value!);
  pages.set(key, page);
}

async function readPage<T>(
  key: string,
  version: number,
): Promise<Snapshot<T> | undefined> {
  if (pages.has(key)) return pages.get(key) as Snapshot<T>;
  try {
    const [hash, keys] = await Promise.all([digest(key), directory]);
    const hit = keys.find(([, id]) => id === hash);
    if (!hit || revision !== version) return;
    const value = await get<T>(hit, store);
    if (!value || revision !== version) return;
    const snapshot = { saved: hit[0], value };
    if (!pages.has(key)) remember(key, snapshot);
    return snapshot;
  } catch {
    return;
  }
}

async function writePage(key: string, value: unknown, version: number) {
  // Keep both disk usage and cloning cost bounded on broad all-source searches.
  if (revision !== version || JSON.stringify(value).length > 384 * 1024) return;
  const saved = Date.now();
  remember(key, { saved, value });
  const hash = await digest(key);
  if (revision !== version) return;
  await set([saved, hash], value, store);
  if (revision === version) directory = pageDirectory();
}

type PageOptions<T> = {
  signal?: AbortSignal;
  cached?: (value: T) => void;
  freshFor?: number | ((value: T) => number);
  keep?: (value: T) => boolean;
  persist?: boolean;
};

// A late disk read must never block a cold search or replace a newer network result.
export async function cataloguePage<T>(
  key: string,
  load: () => Promise<T>,
  {
    signal,
    cached,
    freshFor = 180000,
    keep,
    persist = true,
  }: PageOptions<T> = {},
): Promise<T> {
  signal?.throwIfAborted();
  if (!persist) return load();
  const version = revision;
  const read = readPage<T>(key, version);
  const usable = (page?: Snapshot<T>) => {
    if (!page || version !== revision) return;
    const age = Date.now() - page.saved;
    if (age >= 0 && age < day && (!keep || keep(page.value))) return page;
  };
  let timer: number | undefined;
  let old = usable(
    await Promise.race([
      read,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(resolve, storageDeadline);
      }),
    ]),
  );
  clearTimeout(timer);
  signal?.throwIfAborted();
  let pending = true;
  if (old) {
    const lifetime =
      typeof freshFor === "function" ? freshFor(old.value) : freshFor;
    if (Date.now() - old.saved < lifetime || navigator.onLine === false)
      return old.value;
    cached?.(old.value);
  } else {
    void read.then((page) => {
      if (!pending || signal?.aborted) return;
      old = usable(page);
      if (old) cached?.(old.value);
    });
  }
  try {
    const next = await load();
    signal?.throwIfAborted();
    if (!keep || keep(next)) void writePage(key, next, version).catch(() => {});
    return next;
  } catch (error) {
    signal?.throwIfAborted();
    if (old && revision === version) return old.value;
    throw error;
  } finally {
    pending = false;
  }
}

export async function clearCataloguePages() {
  revision++;
  pages.clear();
  directory = Promise.resolve([]);
  await clear(store);
}
