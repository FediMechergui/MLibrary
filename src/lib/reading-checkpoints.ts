import type { AppState, Bookmark, Progress } from "../types";

type Checkpoint = {
  id: string;
  at: number;
  progress?: Progress;
  bookmarks: Bookmark[];
};
let database: IDBDatabase | undefined;
let opening: Promise<IDBDatabase> | undefined;
const failure = () => window.dispatchEvent(new Event("mlibrary-storage-error"));

function open() {
  if (database) return Promise.resolve(database);
  if (!opening)
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mlibrary-reading", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("positions", { keyPath: "id" });
      request.onerror = () => {
        opening = undefined;
        reject(request.error);
      };
      request.onblocked = () => {
        opening = undefined;
        reject(new Error("Reading storage is busy"));
      };
      request.onsuccess = () => {
        database = request.result;
        database.onversionchange = () => {
          database?.close();
          database = undefined;
          opening = undefined;
        };
        resolve(database);
      };
    });
  return opening;
}

/** Restore before mounting the reader: WebView localStorage can lag behind disk. */
export async function restoreReadingCheckpoints() {
  const original = localStorage.getItem("mlibrary:v1");
  try {
    const db = await open();
    if (original == null) return null;
    const records = await new Promise<Checkpoint[]>((resolve, reject) => {
      const request = db
        .transaction("positions")
        .objectStore("positions")
        .getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const raw = JSON.parse(original);
    if (raw?.version !== 1 || !raw.shelf) return original;
    let changed = false;
    for (const record of records) {
      if (!Object.hasOwn(raw.shelf, record.id)) continue;
      const entry = raw.shelf[record.id];
      // Never resurrect a removed book or roll back a newer backup/sync result.
      if (
        !entry ||
        !Number.isFinite(record.at) ||
        !Array.isArray(record.bookmarks) ||
        record.at <=
          Math.max(entry.readingUpdatedAt || 0, entry.progress?.updatedAt || 0)
      )
        continue;
      raw.shelf[record.id] = {
        ...entry,
        progress: record.progress,
        bookmarks: record.bookmarks,
        readingUpdatedAt: record.at,
      };
      changed = true;
    }
    if (changed) {
      const recovered = JSON.stringify(raw);
      try {
        localStorage.setItem("mlibrary:v1", recovered);
      } catch {
        // Android can still migrate the newer positions even at browser quota.
      }
      return recovered;
    }
  } catch {
    // Existing shelves remain readable if IndexedDB is unavailable.
  }
  return original;
}

export function stampReadingChanges(
  previous: AppState,
  next: AppState,
): AppState {
  if (previous === next) return next;
  let shelf = next.shelf;
  for (const [id, entry] of Object.entries(next.shelf)) {
    const before = previous.shelf[id];
    const sameProgress =
      before?.progress === entry.progress ||
      (before?.progress?.updatedAt === entry.progress?.updatedAt &&
        JSON.stringify(before?.progress) === JSON.stringify(entry.progress));
    const sameBookmarks =
      before?.bookmarks === entry.bookmarks ||
      JSON.stringify(before?.bookmarks) === JSON.stringify(entry.bookmarks);
    if (sameProgress && sameBookmarks) continue;
    if (shelf === next.shelf) shelf = { ...shelf };
    shelf[id] = {
      ...entry,
      readingUpdatedAt: Math.max(
        Date.now(),
        (before?.readingUpdatedAt || 0) + 1,
        entry.progress?.updatedAt || 0,
      ),
    };
  }
  return shelf === next.shelf ? next : { ...next, shelf };
}

/** Small transactions only: never rewrite covers, book files or quote artwork. */
export function persistReadingCheckpoints(previous: AppState, next: AppState) {
  const changed = Object.entries(next.shelf).filter(
    ([id, entry]) =>
      entry.readingUpdatedAt !== previous.shelf[id]?.readingUpdatedAt,
  );
  const removed = Object.keys(previous.shelf).filter((id) => !next.shelf[id]);
  if (!changed.length && !removed.length) return;
  const write = (db: IDBDatabase) => {
    let transaction: IDBTransaction;
    try {
      // A strict transaction requests a disk flush before completion, unlike
      // localStorage's deferred commit after Android pauses the WebView.
      try {
        transaction = db.transaction("positions", "readwrite", {
          durability: "strict",
        });
      } catch {
        transaction = db.transaction("positions", "readwrite");
      }
      transaction.onabort = failure;
      const store = transaction.objectStore("positions");
      for (const [id, entry] of changed)
        store.put({
          id,
          at: entry.readingUpdatedAt!,
          progress: entry.progress,
          bookmarks: entry.bookmarks,
        } satisfies Checkpoint);
      for (const id of removed) store.delete(id);
      // Begin committing before the WebView can suspend its event loop.
      transaction.commit?.();
    } catch {
      failure();
    }
  };
  // The connection is opened at startup. Issue writes immediately, including
  // inside Android's background event, without waiting for another JS task.
  if (database) write(database);
  else void open().then(write, failure);
}
