import { parseHTML } from "linkedom";
import { fetchUpstream } from "./catalog.mjs";
import { createBookFileCache } from "./book-file-cache.mjs";
import { probeSize, readProbe } from "./file-probe.mjs";
const host = "https://standardebooks.org";
const cache = new Map();
const files = createBookFileCache();
export function standardPath(value) {
  if (
    typeof value !== "string" ||
    !/^[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,4}$/.test(value) ||
    value.length > 240
  )
    throw new Error("Invalid Standard Ebooks edition");
  return value;
}
export function standardUrlPath(value) {
  const url = new URL(value);
  if (
    url.origin !== host ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.startsWith("/ebooks/")
  )
    throw new Error("Paste an individual Standard Ebooks book page URL.");
  return standardPath(url.pathname.slice(8).replace(/\/$/, ""));
}
export async function standardBook(path) {
  standardPath(path);
  const cached = cache.get(path);
  if (cached && cached.expires > Date.now()) return cached.value;
  const sourceUrl = `${host}/ebooks/${path}`;
  // No arbitrary redirects, credentials, feed crawling or authenticated OPDS.
  const response = await fetchUpstream(sourceUrl, {
    redirect: "error",
    headers: { Accept: "text/html" },
  });
  const html = await limitedBytes(response, 1024 * 1024);
  const { document } = parseHTML(html.toString("utf8"));
  const href = [...document.querySelectorAll("a.epub[href]")]
    .map((a) => a.getAttribute("href"))
    .find(
      (p) =>
        p.startsWith(`/ebooks/${path}/downloads/`) &&
        p.endsWith(".epub") &&
        !p.endsWith("_advanced.epub") &&
        !p.endsWith(".kepub.epub"),
    );
  if (!href)
    throw new Error(
      "This page does not offer a compatible public EPUB. Import a downloaded copy instead.",
    );
  const file = new URL(href, host);
  const filename = file.pathname.split("/").pop();
  if (
    file.origin !== host ||
    file.hash ||
    file.search ||
    file.pathname !== `/ebooks/${path}/downloads/${filename}` ||
    !/^[-a-z0-9_]+\.epub$/.test(filename)
  )
    throw new Error("Unsupported publisher download link");
  // Keep the public link in the app, never the publisher's temporary URL.
  file.search = "source=download";
  const title = document
    .querySelector('h1[property="schema:name"]')
    ?.textContent.trim();
  if (!title) throw new Error("The publisher did not return book metadata");
  const authors = [
    ...document.querySelectorAll(
      '[property="schema:author"] [property="schema:name"]',
    ),
  ].map((e) => e.textContent.trim());
  const value = {
    book: {
      id: `standardebooks:${path}`,
      title,
      authors,
      language: "en",
      languages: ["en"],
      source: "standardebooks",
      sourceUrl,
      cover: `${sourceUrl}/downloads/cover.jpg`,
      subjects: [],
      description:
        "An individual Standard Ebooks edition, downloaded into your MLibrary reader.",
      access: "read",
      rights:
        "Standard Ebooks · Public-domain status based on US law; see the edition's rights statement.",
      formats: ["EPUB"],
    },
    content: {
      type: "remote",
      format: "epub",
      url: file.href,
      sourceUrl,
      attribution:
        "Standard Ebooks · CC0 for original contributions. Underlying work public-domain status is based on US law. Original edition and credits retained in the EPUB.",
    },
  };
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  cache.set(path, { expires: Date.now() + 300000, value });
  return value;
}
async function limitedBytes(response, limit) {
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Publisher response exceeds the download limit");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function isDownloadPage(response) {
  return /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(
    response.headers.get("content-type") || "",
  );
}

// The public download sometimes returns a thank-you page with an immediate
// refresh. Follow exactly one refresh to this same file, with no script,
// arbitrary redirect, or persistent storage of the temporary URL.
async function publisherFile(url, start, end) {
  const options = {
    redirect: "error",
    headers: {
      Range: `bytes=${start}-${end}`,
      Accept:
        "application/epub+zip, application/octet-stream, application/xhtml+xml, text/html",
      "Accept-Encoding": "identity",
    },
  };
  const response = await fetchUpstream(url, options);
  if (response.status !== 200 || !isDownloadPage(response)) return response;
  const html = await limitedBytes(response, 1024 * 1024);
  const { document } = parseHTML(html.toString("utf8"));
  const refresh = document
    .querySelector('meta[http-equiv="refresh" i]')
    ?.getAttribute("content");
  const href = /^\s*0\s*;\s*url\s*=\s*(\S+)\s*$/i.exec(refresh || "")?.[1];
  const expected = new URL(url);
  const target =
    href && URL.canParse(href, expected) ? new URL(href, expected) : null;
  if (
    !target ||
    target.origin !== host ||
    target.username ||
    target.password ||
    target.hash ||
    target.pathname !== expected.pathname ||
    !/^\?download-token=[a-z0-9._~-]{1,512}$/i.test(target.search)
  )
    throw new Error("The publisher did not offer a valid EPUB download");
  return fetchUpstream(target.href, options);
}

export async function probeStandardFile(path) {
  const { content } = await standardBook(path);
  const cached = await files.cachedRange(content.url, 0, probeSize - 1);
  if (cached) return cached;
  return readProbe(await publisherFile(content.url, 0, probeSize - 1));
}

export async function standardFileChunk(path, start, end) {
  standardPath(path);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end - start >= 1024 * 1024
  )
    throw new Error("Invalid reader file range");
  const { content } = await standardBook(path);
  const cached = await files.cachedRange(content.url, start, end);
  if (cached) return cached;
  const response = await publisherFile(content.url, start, end);
  if (isDownloadPage(response)) {
    await response.body?.cancel();
    throw new Error("The publisher returned a page instead of a book file");
  }
  if (response.status === 200 && !response.headers.has("content-range")) {
    // A whole-file response is streamed once and validated before serving ranges.
    let consumed = false;
    try {
      return await files.range(content.url, start, end, async () => {
        consumed = true;
        return { response, format: "epub" };
      });
    } finally {
      if (!consumed) await response.body?.cancel();
    }
  }
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
    response.headers.get("content-range") || "",
  );
  const size = Number(range?.[3]);
  if (
    response.status !== 206 ||
    !range ||
    Number(range[1]) !== start ||
    Number(range[2]) !== Math.min(end, size - 1) ||
    !Number.isSafeInteger(size) ||
    size <= start
  ) {
    await response.body?.cancel();
    throw new Error(
      "The publisher did not provide a valid EPUB download range",
    );
  }
  const bytes = await limitedBytes(
    response,
    Math.min(end, size - 1) - start + 1,
  );
  if (bytes.length !== Math.min(end, size - 1) - start + 1)
    throw new Error("The publisher returned an incomplete EPUB file");
  if (start === 0 && (bytes[0] !== 80 || (bytes.length > 1 && bytes[1] !== 75)))
    throw new Error("The publisher did not return an EPUB file");
  return { bytes, size };
}
