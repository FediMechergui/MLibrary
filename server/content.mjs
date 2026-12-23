import { collectionKey, collectionSources } from "../shared/collections.mjs";
import { collectionContent } from "./collections.mjs";
import { communityContent } from "./community.mjs";
import { communitySources, communityId } from "./community-parsers.mjs";
import { fetchUpstream, fetchWithRetry } from "./catalog.mjs";
import { upstreamSignal } from "./upstream.mjs";
import { parseHTML } from "linkedom";
import { standardBook, standardPath } from "./standardebooks.mjs";
import { openAccessContent } from "./openaccess.mjs";
import { hindawiEdition } from "./hindawi.mjs";
import { gallicaBook } from "./gallica.mjs";
import { openitiContent, openitiId } from "./openiti.mjs";
import {
  archiveIdentifier,
  resolveArchive,
  resolveOpenLibrary,
} from "./reading.mjs";
export const textLimit = 4 * 1024 * 1024;
export async function readLimited(response, maxBytes = textLimit) {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error(
      "This book is too large for the text reader. Use the source edition.",
    );
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("This book exceeds the reader download limit.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
export function parseBookId(id) {
  const [provider, key] = id.split(":");
  if (id.split(":").length === 2 && collectionKey(provider, key))
    return { source: provider, id: key };
  if (communitySources.includes(provider) && id.split(":").length === 2)
    return { source: provider, id: communityId(provider, key) };
  if (id.startsWith("openiti:") && openitiId.test(id.slice(8)))
    return { source: "openiti", id: id.slice(8) };
  if (/^gallica:bpt6k\d+[a-z0-9]$/.test(id))
    return { source: provider, id: key };
  const openAccess = /^(oapen|doab):(\d{1,10})$/.exec(id);
  if (openAccess) return { source: openAccess[1], id: openAccess[2] };
  if (id.startsWith("standardebooks:"))
    return { source: "standardebooks", id: standardPath(id.slice(15)) };
  if (/^gutenberg:[1-9]\d{0,6}$/.test(id))
    return { source: "gutenberg", id: id.split(":")[1] };
  const wiki = /^wikisource:(en|fr|ar):([1-9]\d{0,9})$/.exec(id);
  if (wiki) return { source: "wikisource", language: wiki[1], id: wiki[2] };
  if (/^openlibrary:OL[1-9]\d{0,12}W$/.test(id))
    return { source: "openlibrary", id: id.split(":")[1] };
  if (
    id.startsWith("archive:") &&
    archiveIdentifier.test(id.slice(8)) &&
    !id.includes("..")
  )
    return { source: "archive", id: id.slice(8) };
  throw new Error("Unsupported book identifier");
}

async function gutenbergContent(id, readText) {
  // ODU is listed by Project Gutenberg in MIRRORS.ALL. Both URLs are
  // derived from the validated numeric edition, never from search results.
  const canonical = `https://www.gutenberg.org/ebooks/${id}`;
  const generated = `https://www.gutenberg.org/cache/epub/${id}/pg${id}`;
  const mirror = `https://mirror.cs.odu.edu/gutenberg-epub/${id}/pg${id}`;
  let useMirror = false;
  let preview = false;
  async function load(kind) {
    const metadata = kind === "rdf";
    const primary = metadata ? canonical + ".rdf" : generated + ".txt";
    const request = async () => {
      const options = {
        redirect: "manual",
        retries: 0,
        // Preserve room for a mirror within a catalogue probe's deadline.
        ...(upstreamSignal() && !useMirror ? { timeoutMs: 3200 } : {}),
        headers: {
          Accept: metadata ? "application/rdf+xml" : "text/plain",
          "Accept-Encoding": "identity",
        },
      };
      let response;
      if (metadata && !useMirror) {
        // The canonical metadata endpoint redirects to its generated RDF.
        // Follow only that specific file on the same origin.
        response = await fetchWithRetry(primary, options);
        if (!response.ok) {
          await response.body?.cancel();
          const location = response.headers.get("location");
          if (
            ![301, 302, 307, 308].includes(response.status) ||
            !location ||
            !URL.canParse(location, primary) ||
            new URL(location, primary).href !== generated + ".rdf"
          )
            throw Object.assign(Error(`Source returned ${response.status}`), {
              status: response.status,
            });
          response = await fetchUpstream(generated + ".rdf", options);
        }
      } else
        response = await fetchUpstream(
          useMirror ? mirror + "." + kind : primary,
          options,
        );
      const mime = response.headers.get("content-type") || "";
      if (
        response.status !== 200 ||
        !response.body ||
        response.headers.has("content-range") ||
        /text\/html|application\/(?:json|xhtml)/i.test(mime) ||
        (!metadata &&
          /charset=/i.test(mime) &&
          !/charset=["']?(?:utf-?8|us-ascii)\b/i.test(mime))
      ) {
        await response.body?.cancel();
        throw Error("Unexpected Project Gutenberg response");
      }
      if (metadata) return readLimited(response, 1024 * 1024);
      const text = await readText(response);
      preview =
        readText !== readLimited &&
        Number(response.headers.get("content-length")) >
          Buffer.byteLength(text);
      return text;
    };
    try {
      return await request();
    } catch (error) {
      // Never turn an explicit denial, rate limit or rights failure into
      // a mirror request. Keep metadata and text together after failover.
      const transient =
        error instanceof TypeError ||
        error.name === "TimeoutError" ||
        [408, 500, 502, 503, 504].includes(error.status);
      if (
        useMirror ||
        upstreamSignal()?.aborted ||
        !(transient || (!metadata && error.status === 404))
      )
        throw error;
      useMirror = true;
      return request();
    }
  }
  const metadata = await load("rdf");
  const edition = /<pgterms:ebook\b[^>]*\brdf:about=["']ebooks\/(\d+)["']/.exec(
    metadata,
  );
  if (
    !metadata.includes(
      "<dcterms:rights>Public domain in the USA.</dcterms:rights>",
    ) ||
    ((useMirror || metadata.includes("<pgterms:ebook")) && edition?.[1] !== id)
  )
    throw Error(
      "Read this edition at Project Gutenberg to check its permissions and available formats.",
    );

  const text = await load("txt");
  const header = text.slice(0, 4096);
  const number = /\[ebook\s+#(\d+)\]/i.exec(header);
  // A probe may end partway through a UTF-8 code point.
  if (
    !text.trim() ||
    /^\s*<(?:!doctype|html|head|body|\?xml)\b/i.test(text) ||
    /[\0\uFFFD]/.test(preview ? text.replace(/\uFFFD$/, "") : text) ||
    ((useMirror || number) && number?.[1] !== id) ||
    (useMirror &&
      (!header.includes("*** START OF") ||
        (!preview && !text.includes("*** END OF"))))
  )
    throw Error("Project Gutenberg did not return readable book text");
  return {
    type: "text",
    text,
    chapters: [],
    sourceUrl: canonical,
    attribution:
      "Project Gutenberg · Public domain in the USA. The original license is preserved in the text." +
      (useMirror ? " Delivered by the Old Dominion University mirror." : ""),
  };
}

export async function getContent(
  bookId,
  {
    language = "en",
    chapter,
    format = "auto",
    collectionOrigin,
    excluded,
    readText = readLimited,
  } = {},
) {
  if (!["auto", "text", "epub", "pdf"].includes(format))
    throw new Error("Invalid reader format");
  const book = parseBookId(bookId);
  if (communitySources.includes(book.source))
    return communityContent(book.source, book.id, format);
  if (book.source === "openiti") return openitiContent(book.id, chapter);
  if (book.source === "hindawi") return (await hindawiEdition(book.id)).content;
  if (collectionSources.includes(book.source))
    return collectionContent(book.source, book.id, format);
  if (book.source === "gallica")
    return (await gallicaBook(book.id, collectionOrigin)).content;
  if (["oapen", "doab"].includes(book.source))
    return openAccessContent(book.source, book.id, format);
  if (book.source === "standardebooks")
    return (await standardBook(book.id)).content;
  if (book.source === "archive")
    return resolveArchive(book.id, readText, format);
  if (book.source === "openlibrary")
    return resolveOpenLibrary(book.id, language, readText, format, {
      excluded,
      readGutenberg: (id) => getContent(`gutenberg:${id}`, { readText }),
    });
  if (book.source === "gutenberg") return gutenbergContent(book.id, readText);
  const u = new URL(`https://${book.language}.wikisource.org/w/api.php`);
  if (
    chapter &&
    (typeof chapter !== "string" ||
      chapter.length > 350 ||
      /[\x00-\x1f]/.test(chapter))
  )
    throw new Error("Invalid chapter title");
  u.search = new URLSearchParams({
    action: "parse",
    pageid: book.id,
    prop: "text|links|displaytitle",
    format: "json",
    disableeditsection: "1",
    maxlag: "5",
  }).toString();
  const root = await (await fetchUpstream(u)).json();
  let data = root;
  if (chapter && chapter !== root.parse?.title) {
    if (!chapter.startsWith(`${root.parse?.title}/`))
      throw new Error("This chapter does not belong to the selected work");
    u.searchParams.delete("pageid");
    u.searchParams.set("page", chapter);
    data = await (await fetchUpstream(u)).json();
  }
  if (!data.parse?.text)
    throw new Error("This Wikisource page could not be loaded.");
  const { document } = parseHTML(
    `<html><body>${data.parse.text["*"]}</body></html>`,
  );
  document
    .querySelectorAll(
      "script,style,nav,.mw-editsection,.noprint,.ws-noexport,.header-container,.wst-header,.licenseContainer,.catlinks",
    )
    .forEach((el) => el.remove());
  document.querySelectorAll("br").forEach((el) => el.replaceWith("\n"));
  document
    .querySelectorAll("p,div,h1,h2,h3,li,tr,blockquote")
    .forEach((el) => el.append("\n\n"));
  const text = document.body.textContent
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n/g, "\n\n")
    .trim();
  const title = root.parse.title;
  const chapters = (root.parse.links || [])
    .filter(
      (l) =>
        l.ns === 0 && l["*"].startsWith(`${title}/`) && l.exists !== undefined,
    )
    .map((l) => ({
      title: l["*"],
      id: l["*"],
      url: `https://${book.language}.wikisource.org/wiki/${encodeURIComponent(l["*"])}`,
    }));
  if (chapter && chapter !== title)
    chapters.unshift({
      title,
      id: title,
      url: `https://${book.language}.wikisource.org/wiki/${encodeURIComponent(title)}`,
    });
  return {
    type: "text",
    text,
    chapter: data.parse.title,
    chapters,
    sourceUrl: `https://${book.language}.wikisource.org/?curid=${book.id}`,
    attribution:
      "Wikisource contributors. This is the selected page, which may be a chapter or contents page. Consult the original for the complete work, licenses, and edit history.",
  };
}
