// Legacy references are local title aliases. Never pass an archive locator to a publisher.
import { readFileSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export const indexFile = "server/data/annas.json.gz";
export const maxReferences = 100_000;
export const maxIndexBytes = 16 * 1024 * 1024;
const direct = /^(?:(?:annas|md5):)?([a-f0-9]{32})$/i;
const link =
  /^https:\/\/(?:(?:[a-z]{2}|www)\.)?annas-archive\.(?:gd|gl|pk|org)\/md5\/([a-f0-9]{32})\/?(?:[?#]\S*)?$/i;
const locator =
  /(?:annas|md5)\s*:|annas-archive\.|\/md5\/|:\/\/|(?:^|\s)www\.|[a-f0-9]{24,}|^[a-z0-9]{32}$/i;

export function referenceId(value) {
  return typeof value === "string"
    ? direct.exec(value)?.[1].toLowerCase()
    : undefined;
}

export function referenceTitle(title) {
  if (typeof title !== "string" || !title || title.length > 4096) return null;
  const text = title
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(text) || /[<>]/.test(text) || locator.test(text))
    return null;
  return Array.from(text).slice(0, 160).join("").trim();
}

export function readReferenceIndex() {
  if (statSync(indexFile).size > maxIndexBytes)
    throw new Error("Reference index exceeds capacity");
  const data = JSON.parse(
    gunzipSync(readFileSync(indexFile), { maxOutputLength: maxIndexBytes }),
  );
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length > maxReferences
  )
    throw new Error("Invalid reference index");
  for (const [id, title] of Object.entries(data)) {
    if (referenceId(id) !== id || !title || referenceTitle(title) !== title)
      throw new Error("Invalid reference entry");
  }
  return data;
}

let titles;
export function resolveLegacyQuery(query) {
  if (typeof query !== "string") return null;
  const value = query.trim();
  const id = referenceId(value) || link.exec(value)?.[1].toLowerCase();
  if (!id) return locator.test(value) ? null : query;
  try {
    titles ??= readReferenceIndex();
  } catch {
    // An absent or damaged optional index must not disable ordinary catalogue searches.
    titles = {};
  }
  return titles[id] ?? null;
}
