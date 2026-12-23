import { clear, createStore, del, delMany, entries, set } from "idb-keyval";
import type { Book, ReaderFormat } from "../types";
import { day } from "./catalogue-cache";

export type Proof =
  | { format: ReaderFormat; use: ReaderFormat }
  | { alternative?: Book }
  | null;
type Entry = { proof: Proof; saved: number; id: string };
const db = createStore("mlibrary-verified-v1", "proofs");
// Some private WebViews throw synchronously when opening a database.
const store: typeof db = async (mode, callback) => db(mode, callback);
const cache = new Map<string, Entry>();
const limit = 512;
const freshFor = 10 * 60 * 1000;
let hydration: Promise<void> | undefined;
let revision = 0;

export function verificationKey(
  api: string,
  book: Book,
  format: ReaderFormat,
  excluded: string,
) {
  return JSON.stringify([
    api,
    book.id,
    book.language,
    format,
    book.source === "openlibrary" ? excluded : "",
  ]);
}

export function lookupProof(key: string) {
  const hit = cache.get(key);
  if (!hit) return;
  const age = Date.now() - hit.saved;
  const verified = hit.proof && "format" in hit.proof;
  if (age < 0 || age >= (verified ? day : 60000)) return;
  return { proof: hit.proof, fresh: age < freshFor };
}

function trim() {
  const removed: string[] = [];
  while (cache.size > limit) {
    const key = cache.keys().next().value!;
    cache.delete(key);
    removed.push(key);
  }
  if (removed.length) void delMany(removed, store).catch(() => {});
}

function valid(key: string, entry: Entry, api: string) {
  try {
    const fields = JSON.parse(key);
    const age = Date.now() - entry.saved;
    return (
      Array.isArray(fields) &&
      fields[0] === api &&
      fields[1] === entry.id &&
      Number.isFinite(entry.saved) &&
      age >= 0 &&
      age < day &&
      entry.proof &&
      "format" in entry.proof &&
      ["text", "epub", "pdf"].includes(entry.proof.format) &&
      ["auto", "text", "epub", "pdf"].includes(entry.proof.use)
    );
  } catch {
    return false;
  }
}

// Restore successful checks once. A reader error or a newer check always wins.
export function restoreProofs(api: string, blocked: (id: string) => boolean) {
  const start = revision;
  return (hydration ??= entries<string, Entry>(store)
    .then((rows) => {
      if (revision !== start) return;
      const removed: string[] = [];
      const saved = rows
        .filter(([key, entry]) => {
          if (cache.has(key)) return false;
          if (!valid(key, entry, api) || blocked(entry.id)) {
            removed.push(key);
            return false;
          }
          return true;
        })
        .sort((a, b) => a[1].saved - b[1].saved);
      if (removed.length) void delMany(removed, store).catch(() => {});
      const recent = [...cache];
      cache.clear();
      for (const [key, entry] of saved) cache.set(key, entry);
      for (const [key, entry] of recent) cache.set(key, entry);
      trim();
    })
    .catch(() => {}));
}

export function storeProof(key: string, id: string, proof: Proof) {
  const entry = { id, proof, saved: Date.now() };
  cache.delete(key);
  cache.set(key, entry);
  trim();
  if (proof && "format" in proof) {
    void set(key, entry, store).catch(() => {});
  } else {
    // A slow disk restore may still be reading an earlier success for this key.
    void del(key, store).catch(() => {});
  }
}

export function removeProofs(id: string) {
  const removed: string[] = [];
  for (const [key, entry] of cache)
    if (entry.id === id) {
      cache.delete(key);
      removed.push(key);
    }
  if (removed.length) void delMany(removed, store).catch(() => {});
}

export async function clearProofs() {
  revision++;
  cache.clear();
  await clear(store);
}
