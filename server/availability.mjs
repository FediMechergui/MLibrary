import { createHash } from "node:crypto";
import { collectionSources } from "../shared/collections.mjs";
import { probeCollectionFile } from "./collection-files.mjs";
import { communitySources } from "./community-parsers.mjs";
import { probeCommunityFile } from "./community.mjs";
import { getContent, parseBookId, readLimited, textLimit } from "./content.mjs";
import { hasBookPrefix, probeSize, readProbe } from "./file-probe.mjs";
import { probeHindawiFile } from "./hindawi.mjs";
import { probeOpenAccessFile } from "./openaccess.mjs";
import { probeOpenITI } from "./openiti.mjs";
import { getReaderFileChunk } from "./reading.mjs";
import { probeStandardFile } from "./standardebooks.mjs";
import { withUpstreamDeadline } from "./upstream.mjs";

const timeoutMs = 9000;
const pending = new Map();
const unavailable = { type: "source", available: false };
const noProof = { data: unavailable, maxAge: 0 };
const proofMaxAge = 600;
const warmTtlMs = 120_000;
const capacity = 512;
const recent = new Map();

function proofKey(
  id,
  { collectionOrigin, language, chapter, format, excluded },
) {
  // Bound the retained key size even for long chapter titles. Only the order
  // of equivalent exclusions may differ between two matching requests.
  return createHash("sha256")
    .update(
      JSON.stringify([
        id,
        collectionOrigin,
        language,
        chapter,
        format,
        [...new Set(excluded)].sort(),
      ]),
    )
    .digest("base64url");
}

function recentProof(key) {
  const hit = recent.get(key);
  if (!hit) return;
  recent.delete(key);
  const elapsed = Date.now() - hit.checkedAt;
  if (elapsed < 0 || elapsed >= warmTtlMs) return;
  // Update recency without renewing the original verification time.
  recent.set(key, hit);
  return {
    data: { type: "verified", format: hit.format },
    maxAge: proofMaxAge - Math.ceil(elapsed / 1000),
  };
}

async function probeText(response) {
  const size = Number(response.headers.get("content-length"));
  if (
    response.status !== 200 ||
    response.headers.has("content-range") ||
    /text\/html|application\/(?:json|xhtml)/i.test(
      response.headers.get("content-type") || "",
    )
  ) {
    await response.body?.cancel();
    throw Error("Missing or incomplete text");
  }
  // Only a known uncompressed length guarantees that the full text will
  // fit through the reader. Otherwise enforce its usual streaming limit.
  if (
    size > probeSize &&
    size <= textLimit &&
    !response.headers.has("content-encoding")
  ) {
    const { bytes } = await readProbe(response);
    return bytes.toString("utf8");
  }
  return readLimited(response);
}

async function remotePrefix(book, content) {
  const { source, id } = book;
  const { format } = content;
  if (source === "standardebooks") return probeStandardFile(id);
  if (source === "archive" || source === "openlibrary") {
    // Archive downloads can be reached via a matched Open Library edition.
    // The reader rechecks the file's name, license, size and exact range.
    const match =
      /^https:\/\/archive\.org\/download\/([^/?#]+)\/([^/?#]+)$/.exec(
        content.url,
      );
    if (!match) throw Error("Invalid Archive edition");
    const archiveId = decodeURIComponent(match[1]);
    if (source === "archive" && archiveId !== id)
      throw Error("Mismatched Archive edition");
    return getReaderFileChunk(
      archiveId,
      decodeURIComponent(match[2]),
      0,
      probeSize - 1,
    );
  }
  const file = content.file;
  if (file?.source !== source || file.id !== id || file.format !== format)
    throw Error("Mismatched publisher edition");
  if (communitySources.includes(source))
    return probeCommunityFile(source, id, format);
  if (collectionSources.includes(source))
    return probeCollectionFile(source, id, format);
  if (source === "doab" || source === "oapen")
    return probeOpenAccessFile(source, id, format);
  throw Error("Unsupported reader file");
}

async function check(id, book, options) {
  const accepts = (format) =>
    options.format === "auto" || options.format === format;
  const verified = (format) => ({ type: "verified", format });
  // These two resolvers normally fetch the entire book before returning even
  // the first page. Check the same publisher response without importing it.
  if (book.source === "hindawi")
    return accepts("pdf") &&
      hasBookPrefix(await probeHindawiFile(book.id), "pdf")
      ? verified("pdf")
      : unavailable;
  if (book.source === "openiti" && !options.chapter)
    return accepts("text") && (await probeOpenITI(book.id))
      ? verified("text")
      : unavailable;

  const content = await getContent(id, { ...options, readText: probeText });
  if (content.type === "text") {
    return accepts("text") &&
      content.text?.trim() &&
      !/^\s*<(?:!doctype|html|head|body|\?xml)\b/i.test(content.text) &&
      !content.text.includes("\0")
      ? verified("text")
      : unavailable;
  }
  if (
    content.type === "remote" &&
    ["pdf", "epub"].includes(content.format) &&
    accepts(content.format) &&
    hasBookPrefix(await remotePrefix(book, content), content.format)
  )
    return verified(content.format);

  // indexedEdition has matched author, title and language. The client must
  // verify that independent file before showing its own card.
  const other = content.alternative;
  if (
    book.source === "openlibrary" &&
    content.type === "source" &&
    other?.access === "read" &&
    other.language === options.language &&
    other.source !== "openlibrary" &&
    !options.excluded.includes(other.source)
  )
    return { ...unavailable, alternative: other };
  return unavailable;
}

// Coalesce concurrent checks for exactly the same edition. One abandoned
// search must not cancel a verification still needed by another page.
export async function verifyContent(id, options, signal) {
  const book = parseBookId(id);
  if (!["auto", "text", "epub", "pdf"].includes(options.format))
    throw Error("Invalid reader format");
  if (signal?.aborted || options.excluded?.includes(book.source))
    return noProof;
  const key = proofKey(id, options);
  const hit = recentProof(key);
  if (hit) return hit;
  let job = pending.get(key);
  if (!job) {
    const controller = new AbortController();
    const budget = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(timeoutMs),
    ]);
    job = {
      controller,
      budget,
      users: 0,
      result: withUpstreamDeadline(
        timeoutMs,
        () => check(id, book, options),
        budget,
      ).catch(() => unavailable),
    };
    pending.set(key, job);
  }
  job.users++;
  const stop = signal ? AbortSignal.any([signal, job.budget]) : job.budget;
  let cancel;
  try {
    const aborted = new Promise((resolve) => {
      cancel = () => resolve(unavailable);
      stop.addEventListener("abort", cancel, { once: true });
    });
    const result = await Promise.race([job.result, aborted]);
    if (stop.aborted) return noProof;
    if (result.type !== "verified") return { data: result, maxAge: 0 };
    // Cache only a successful format observed by a live caller. No URLs,
    // credentials, alternatives, or book content survive the verification.
    if (!recent.has(key)) {
      if (recent.size >= capacity) recent.delete(recent.keys().next().value);
      recent.set(key, { format: result.format, checkedAt: Date.now() });
    }
    return { data: result, maxAge: proofMaxAge };
  } finally {
    stop.removeEventListener("abort", cancel);
    if (!--job.users) {
      pending.delete(key);
      job.controller.abort();
    }
  }
}
