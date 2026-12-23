import { collectionRow } from "./collections.mjs";
import { createBookFileCache } from "./book-file-cache.mjs";
import { upstreamFetch } from "./upstream.mjs";
import { probeSize, readProbe } from "./file-probe.mjs";

const hosts = {
  aco: ["mc.dlib.nyu.edu"],
  bibebook: ["www.bibebook.com"],
  commons: ["upload.wikimedia.org"],
  storybooks: ["www.storybookscanada.ca"],
  worldbank: ["openknowledge.worldbank.org"],
  beq: ["beq.ebooksgratuits.com"],
  bnr: ["ebooks-bnr.com"],
  openstax: ["assets.openstax.org"],
  thoth: [
    "mayflybooks.org",
    "books.punctumbooks.com",
    "books.openaccess.pub",
    "books.edizionicafoscari.it",
    "books.uolpress.co.uk",
  ],
  wellcome: ["iiif.wellcomecollection.org"],
  hindawi: ["downloads.hindawi.org"],
  opentextbooks: [
    "richardhammack.github.io",
    "2012books.lardbucket.org",
    "www.faa.gov",
    "stephendavies.org",
    "www.stitz-zeager.com",
  ],
  sherlock: ["sherlock-holm.es"],
  loyalbooks: ["www.loyalbooks.com"],
  exclassics: ["www.exclassics.com"],
  efele: ["efele.net"],
  elg: ["www.ebooksgratuits.com"],
  openedition: ["books.openedition.org"],
  wsexport: ["ws-export.wmcloud.org"],
};
const files = createBookFileCache();

export function allowedFile(source, value) {
  const url = new URL(value);
  if (
    !Object.hasOwn(hosts, source) ||
    !hosts[source].includes(url.hostname) ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port
  )
    throw Error("Invalid publisher file address");
  return url.href;
}

async function fetchPart(source, url, start, end) {
  const signal = AbortSignal.timeout(26000);
  for (let hop = 0; hop <= 4; hop++) {
    const response = await upstreamFetch(allowedFile(source, url), {
      signal,
      timeoutMs: 26000,
      retries: source === "aco" ? 1 : 0,
      redirect: "manual",
      headers: {
        ...(start === undefined ? {} : { Range: "bytes=" + start + "-" + end }),
        "Accept-Encoding": "identity",
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const next = response.headers.get("location");
      if (!next) break;
      url = new URL(next, url).href;
      continue;
    }
    if (
      ![200, 206].includes(response.status) ||
      !response.body ||
      /text\/html|application\/(?:json|xhtml)/i.test(
        response.headers.get("content-type") || "",
      )
    ) {
      await response.body?.cancel();
      throw Object.assign(
        Error("Publisher did not return a book (HTTP " + response.status + ")"),
        { status: response.ok ? 502 : response.status },
      );
    }
    return response;
  }
  throw Error("Publisher download redirect failed");
}

async function readPartial(response, format, start, end) {
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
    response.headers.get("content-range") || "",
  );
  const size = Number(range?.[3]);
  const last = Math.min(end, size - 1);
  if (
    !range ||
    !Number.isSafeInteger(size) ||
    start >= size ||
    Number(range[1]) !== start ||
    Number(range[2]) !== last
  ) {
    await response.body.cancel();
    throw Error("Invalid publisher file range");
  }
  const bytes = Buffer.alloc(last - start + 1);
  let offset = 0;
  for await (const chunk of response.body) {
    if (offset + chunk.length > bytes.length)
      throw Error("Oversized publisher range");
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== bytes.length) throw Error("Incomplete publisher range");
  const signature =
    format === "pdf" ? Buffer.from("%PDF-") : Buffer.from([80, 75, 3, 4]);
  if (
    start < signature.length &&
    !bytes
      .subarray(0, signature.length - start)
      .equals(signature.subarray(start, last + 1))
  )
    throw Error("Publisher did not return a valid book file");
  return { bytes, size };
}

async function collectionFileUrl(source, id, format) {
  const row = await collectionRow(source, id);
  if (!["epub", "pdf"].includes(format) || !row.files[format])
    throw Error("Invalid collection format");
  return allowedFile(source, row.files[format]);
}

export async function probeCollectionFile(source, id, format) {
  const url = await collectionFileUrl(source, id, format);
  const cached = await files.cachedRange(url, 0, probeSize - 1);
  if (cached) return cached;
  if (source === "wsexport") {
    const response = await fetchPart(source, url);
    if (response.status !== 200) {
      await response.body.cancel();
      throw Error("Incomplete EPUB export");
    }
    return readProbe(response);
  }
  return readProbe(await fetchPart(source, url, 0, probeSize - 1));
}

export async function collectionFileChunk(source, id, format, start, end) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end - start >= 1048576
  )
    throw Error("Invalid reader file range");
  const url = await collectionFileUrl(source, id, format);
  // An export is regenerated per request. Pin its bytes before serving any chunks.
  if (source === "wsexport")
    return files.range(url, start, end, async () => {
      const response = await fetchPart(source, url);
      if (response.status !== 200) {
        await response.body.cancel();
        throw Error("Incomplete EPUB export");
      }
      return { response, format };
    });
  const cached = await files.cachedRange(url, start, end);
  if (cached) return cached;
  // NYU often takes several seconds per request. Fetch a modest scan once
  // on the initial request, but keep byte serving for large scans and resumes.
  let response;
  if (source === "aco" && start === 0) {
    response = await fetchPart(source, url);
    const size = Number(response.headers.get("content-length"));
    if (!size || size > 24 * 1024 * 1024) {
      await response.body.cancel();
      response = null;
    }
  }
  response ??= await fetchPart(source, url, start, end);
  if (response.status === 206) return readPartial(response, format, start, end);
  // Export services may ignore Range. Store their complete response once, on disk.
  let consumed = false;
  try {
    return await files.range(url, start, end, async () => {
      consumed = true;
      return { response, format };
    });
  } finally {
    if (!consumed) await response.body.cancel();
  }
}
