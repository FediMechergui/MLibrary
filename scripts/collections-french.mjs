// Only catalogue metadata is downloaded by this job. Readers get the publisher's
// file on demand, including the publisher's credits and licence.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { DOMParser, parseHTML } from "linkedom";

const cache = ".cache/french-feeds/";
const bnr = "https://ebooks-bnr.com/opds/";
const elg = "https://www.ebooksgratuits.com/";
const efele = "https://efele.net/ebooks/";
const bibebook = "https://www.bibebook.com";
const beq = "https://beq.ebooksgratuits.com/";
const beqCollections = {
  pdf: "Littérature québécoise",
  vents: "À tous les vents",
  classiques: "Classiques du XXe siècle",
  Philosophie: "Philosophie",
  libertinage: "Libertinage",
};

async function catalogue(name, url, encoding = "utf8") {
  const path = cache + name;
  const decoder = new TextDecoder(encoding);
  const file = await stat(path).catch(() => null);
  if (file && Date.now() - file.mtimeMs < 6 * 3600_000)
    return decoder.decode(await readFile(path));
  await mkdir(cache, { recursive: true });
  for (let attempt = 0; ; attempt++) {
    await delay(1000 * 2 ** attempt);
    let status;
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "MLibrary public catalogue indexer" },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      status = response.status;
      if (!response.ok) {
        await response.body?.cancel();
        throw Error(url + " returned HTTP " + status);
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 5_000_000) throw Error("Oversized catalogue at " + url);
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      await writeFile(path, data);
      return decoder.decode(data);
    } catch (error) {
      if (attempt >= 2 || status < 500) throw error;
    }
  }
}

const clean = (text) => (text || "").replace(/\s+/gu, " ").trim();
const authorName = (s) =>
  clean(s).replace(/^([^,]+), ([^,()]+?)( \([^,]*\))?$/u, "$2 $1$3");
const unique = (values) => [...new Set(values.filter(Boolean))];

export function bibebookRows(json) {
  const rows = [];
  for (const { slug, html, title, author, epub, pdf } of JSON.parse(json)) {
    if (
      !/^[a-z0-9][a-z0-9_.-]{0,159}$/i.test(slug) ||
      !clean(title) ||
      html !== "/" + slug + "/index.html"
    )
      continue;
    const files = {};
    for (const [format, path] of Object.entries({ epub, pdf }))
      if (path === "/" + slug + "/" + slug + "." + format)
        files[format] = bibebook + path;
    // Several multi-volume works have the same title in books.json. Keep their
    // explicit volume numbers visible so deduplication doesn't hide later tomes.
    const volume = slug.match(/-tome_(\d+|premier|deuxieme|troisieme)$/)?.[1];
    const number = { premier: 1, deuxieme: 2, troisieme: 3 }[volume] || volume;
    const suffix =
      number && !/\btome\b/i.test(title) ? " — Tome " + number : "";
    if (Object.keys(files).length)
      rows.push({
        key: slug.replace(/\.{2,}/g, "-"),
        title: clean(title) + suffix,
        authors: [clean(author)].filter(Boolean),
        language: "fr",
        sourceUrl: bibebook + html,
        files,
        rights: "Bibebook. Preserve the licence and credits in this edition.",
      });
  }
  return rows;
}

// ÉFÉLÉ publishes the title and download indexes separately. Join by edition
// number, preserving coauthors. The TSV also contains collection landing pages.
export function efeleRows(tsv, html) {
  const metadata = new Map();
  for (const line of tsv.split(/\r?\n/u)) {
    const [author, title, url] = line.split("\t");
    const key = url?.match(
      /^https?:\/\/efele\.net\/ebooks\/livres\/(\d{6})$/,
    )?.[1];
    if (!key || !clean(title)) continue;
    if (!metadata.has(key))
      metadata.set(key, { title: clean(title), authors: new Set() });
    if (clean(author)) metadata.get(key).authors.add(authorName(author));
  }
  const rows = [];
  for (const link of parseHTML(html).document.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href");
    const key = href.match(/^livres\/(\d{6})\/[A-Za-z0-9_-]+\.epub$/)?.[1];
    if (!metadata.has(key)) continue;
    const { title, authors } = metadata.get(key);
    const sourceUrl = efele + "livres/" + key + "/";
    rows.push({
      key,
      title,
      authors: [...authors],
      language: "fr",
      sourceUrl,
      files: { epub: efele + href },
      cover: sourceUrl + "thumbnail.png",
      rights: "ÉFÉLÉ requests noncommercial distribution. Check local rights.",
    });
  }
  return rows;
}

// These legacy pages omit closing paragraph tags. Split before parsing to
// prevent nested book rows from inheriting another title's files or author.
export function beqRows(collection, html) {
  const sourceUrl = beq + collection + "/index.htm";
  const rows = new Map();
  let author;
  for (const fragment of html.split(/(?=<p(?:\s|>))/i)) {
    const { document } = parseHTML(fragment);
    const paragraph = document.querySelector("p");
    if (!paragraph) continue;
    const text = clean(paragraph.textContent).replace(/[\s♥.]+$/u, "");
    const heading = text.replace(/\s+voir aussi .*/iu, "");
    if (
      paragraph.querySelector("b") &&
      heading.endsWith(":") &&
      !heading.startsWith("Légende")
    ) {
      author = authorName(heading.slice(0, -1));
      continue;
    }
    if (!author || !text || /Mémoire pour l'obtention/i.test(text)) continue;
    const files = {};
    for (const link of paragraph.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href").trim();
      // The last PDF icon is the standard edition. Some legacy rows reuse an
      // unrelated small-screen PDF icon, so ignore those directories entirely.
      const match = href.match(
        /^(?:\.\.\/[a-z]+-epub\/([a-z0-9_-]+\.epub)|([a-z0-9_-]+\.(?:pdf|epub)))$/i,
      );
      if (!match) continue;
      const format = href.toLowerCase().endsWith(".pdf") ? "pdf" : "epub";
      files[format] = new URL(href, sourceUrl).href;
    }
    if (!files.epub && !files.pdf) continue;
    const key =
      collection +
      "-" +
      (files.epub || files.pdf).split("/").at(-1).split(".")[0];
    const [title, genre] = text.split(
      /\s+:\s+(?=(?:romans?|nouvelles?|contes?|récits?|poésies?|essais?|théâtre|poèmes?)$)/iu,
    );
    rows.set(key, {
      key,
      title,
      authors: [author],
      language: "fr",
      sourceUrl,
      files,
      subjects: [beqCollections[collection], genre].filter(Boolean),
      rights:
        "Bibliothèque électronique du Québec. See the edition for local rights.",
    });
  }
  return [...rows.values()];
}

const xml = (s) => new DOMParser().parseFromString(s, "text/xml");
const decoded = (s) => s?.replace(/&#160;/g, " ").replace(/&amp;/g, "&") || "";
const href = (link) => decoded(link.getAttribute("href"));
const field = (node) => clean(decoded(node?.textContent));

export function opdsRows(provider, feed, sourceUrl, expectedCount) {
  const rows = [];
  const entries = xml(feed).querySelectorAll("entry");
  if (expectedCount !== undefined && entries.length !== expectedCount)
    throw Error("Incomplete " + provider + " catalogue page");
  for (const entry of entries) {
    const title = field(entry.querySelector("title"));
    if (
      !title ||
      field(entry.getElementsByTagName("dcterms:language")[0]) !== "fr"
    )
      continue;
    const authors = unique(
      [...entry.querySelectorAll("author name")].map((node) =>
        authorName(field(node)),
      ),
    );
    const subjects = unique(
      [...entry.querySelectorAll("category")].map((node) =>
        clean(decoded(node.getAttribute("term"))),
      ),
    );
    const files = {};
    const row = { title, authors, subjects, language: "fr", files, sourceUrl };
    const acquisition = [
      ...entry.querySelectorAll('link[rel="http://opds-spec.org/acquisition"]'),
    ].map(href);
    if (provider === "bnr") {
      const book = acquisition.find((url) =>
        /^fetch\.php\?data=\d+&type=epub&id=\d+$/.test(url),
      );
      if (!book) continue;
      row.key = book.split("&id=")[1];
      files.epub = bnr + book;
      const image = entry.querySelector(
        'link[rel="http://opds-spec.org/image/thumbnail"]',
      );
      if (image && href(image) === "fetch.php?height=164&id=" + row.key)
        row.cover = bnr + href(image);
      row.rights = "Bibliothèque numérique romande. Noncommercial use only.";
    } else if (provider === "elg") {
      row.sourceUrl = field(entry.querySelector("id"));
      row.key = row.sourceUrl.match(
        /^https:\/\/www\.ebooksgratuits\.com\/details\.php\?book=(\d+)$/,
      )?.[1];
      if (!row.key) continue;
      for (const format of ["epub", "pdf"]) {
        const url = elg + "newsendbook.php?id=" + row.key + "&format=" + format;
        if (acquisition.includes(url)) files[format] = url;
      }
      if (!files.pdf && !files.epub) continue;
      row.rights =
        "Ebooks libres et gratuits. Noncommercial use. Contemporary works may have additional restrictions.";
    } else throw Error("Unknown OPDS catalogue");
    rows.push(row);
  }
  return rows;
}

export const harvesters = {
  bibebook: async () =>
    bibebookRows(await catalogue("bibebook", bibebook + "/books.json")),
  efele: async () =>
    efeleRows(
      await catalogue("efe", efele + "efele_catalogue_commun.txt", "utf-16be"),
      await catalogue("efelist", efele + "liste.epub.html"),
    ),
  beq: async () => {
    const rows = new Map();
    for (const collection of Object.keys(beqCollections)) {
      const page = await catalogue(
        "beq" + collection,
        beq + collection + "/index.htm",
        "windows-1252",
      );
      const books = beqRows(collection, page);
      if (!books.length) throw Error("Empty BEQ collection " + collection);
      for (const row of books) {
        const url = row.files.epub || row.files.pdf;
        const previous = rows.get(url);
        if (!previous) rows.set(url, row);
        else
          previous.subjects = unique([...previous.subjects, ...row.subjects]);
      }
    }
    return [...rows.values()];
  },
  bnr: async () => {
    const letters = xml(await catalogue("bnrall", bnr + "index.php?page=4"));
    const rows = [];
    for (const link of letters.querySelectorAll("entry link")) {
      const path = href(link);
      const letter = path.match(/^index\.php\?page=5&id=([A-Z0-9])$/)?.[1];
      if (!letter) continue;
      const page = await catalogue("bnr" + letter.toLowerCase(), bnr + path);
      const count = parseInt(
        field(link.closest("entry").querySelector("content")),
        10,
      );
      rows.push(...opdsRows("bnr", page, bnr + path, count));
    }
    return rows;
  },
  elg: async () => {
    const rows = [];
    const feed = elg + "opds/feed.php";
    const first = await catalogue("elgopds", feed);
    const root = xml(first);
    const total = Number(
      field(root.getElementsByTagName("opensearch:totalResults")[0]),
    );
    const size = Number(
      field(root.getElementsByTagName("opensearch:itemsPerPage")[0]),
    );
    const pages = Math.ceil(total / size);
    if (!Number.isInteger(pages) || pages < 1 || pages > 100)
      throw Error("Unexpected ELG feed size");
    for (let i = 0; i < pages; i++) {
      const page =
        i === 0 ? first : await catalogue("elg" + i, feed + "?page=" + i);
      rows.push(
        ...opdsRows("elg", page, undefined, Math.min(size, total - i * size)),
      );
    }
    return rows;
  },
};
