import { parseHTML } from "linkedom";
import { setTimeout as sleep } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const sherlock = "https://sherlock-holm.es/epub/";
const exClassics = "https://www.exclassics.com/titles.htm";
const loyal = "https://www.loyalbooks.com/";
const clean = (text) => text?.replace(/\s+/g, " ").trim();

async function documentAt(url, encoding = "utf-8") {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(16000),
    headers: {
      "User-Agent":
        "MLibrary/1.15 (+https://github.com/FediMechergui/MLibrary)",
    },
  });
  if (!response.ok)
    throw Object.assign(Error("HTTP " + response.status), {
      status: response.status,
    });
  const html = new TextDecoder(encoding).decode(await response.arrayBuffer());
  return parseHTML(html).document;
}

export function holmesRows(document) {
  return [...document.querySelectorAll("a[href]")].flatMap((a) => {
    const match = /^\/stories\/epub\/([a-z0-9]+)\.epub$/.exec(a.href);
    if (!match) return [];
    return [
      {
        key: match[1],
        title: clean(a.textContent),
        authors: ["Arthur Conan Doyle"],
        language: "en",
        sourceUrl: sherlock,
        files: { epub: new URL(a.href, sherlock).href },
        subjects: ["Sherlock Holmes", "Detective fiction", "Mystery", "Crime"],
      },
    ];
  });
}

export function loyalRow(doc, sourceUrl) {
  const title = clean(doc.querySelector("h1 [itemprop=name]")?.textContent);
  const authors = [...doc.querySelectorAll(".book-author [itemprop=author]")]
    .map((a) =>
      clean(a.textContent).replace(
        /^Sir Arthur Conan Doyle$/,
        "Arthur Conan Doyle",
      ),
    )
    .filter((name) => name && name !== "Unknown");
  const link = doc.querySelector('a[href^="/download/epub/"]');
  if (!link || !title || !link.href.toLowerCase().endsWith(".epub"))
    return null;
  return {
    key: sourceUrl.split("/").at(-1),
    title,
    authors,
    language: "en",
    sourceUrl,
    files: { epub: new URL(link.href, loyal).href },
  };
}

// Keep the publisher's 60-second crawl delay. Rotate a bounded set from the English chart.
async function loyalBooks() {
  const doc = await documentAt(loyal);
  const links = [
    ...new Set(
      [...doc.querySelectorAll('a[href^="/book/"]')].map((a) => a.href),
    ),
  ].filter((link) => /^\/book\/[a-z0-9-]{1,160}$/.test(link));
  if (!links.length) throw Error("No Loyal Books chart");
  let previous = [];
  try {
    previous = JSON.parse(
      gunzipSync(await readFile("server/data/loyalbooks.collection.json.gz")),
    ).rows;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const rows = new Map(previous.map((r) => [r.key, r]));
  const week = Math.floor(Date.now() / 604800000);
  for (let i = 0; i < Math.min(4, links.length); i++) {
    const url = new URL(links[(week * 4 + i) % links.length], loyal).href;
    await sleep(61000);
    const row = loyalRow(await documentAt(url), url);
    if (row) rows.set(row.key, row);
  }
  return [...rows.values()];
}

export function exRow(doc, sourceUrl, label) {
  const files = {};
  for (const a of doc.querySelectorAll("a[href]")) {
    const ext = /\.(epub|pdf)$/i.exec(a.href)?.[1].toLowerCase();
    if (!ext) continue;
    const file = new URL(a.href, sourceUrl);
    if (
      file.origin === new URL(sourceUrl).origin &&
      file.pathname.startsWith(new URL(".", sourceUrl).pathname)
    )
      files[ext] = file.href;
  }
  if (!Object.keys(files).length) return null;
  const [title, by] = clean(label).split(/,?\s+by\s+/i);
  return {
    key: new URL(sourceUrl).pathname.slice(1, -4).replace("/", "-"),
    title,
    authors: by ? [by] : [],
    language: "en",
    sourceUrl,
    files,
  };
}

async function exBooks() {
  const doc = await documentAt(exClassics, "windows-1252");
  const links = new Map(
    [...doc.querySelectorAll("a[href]")]
      .filter(
        (a) =>
          /^[a-z0-9_-]+\/[a-z0-9_-]+intro\.htm$/i.test(a.href) &&
          clean(a.textContent),
      )
      .map((a) => [new URL(a.href, exClassics).href, a.textContent]),
  );
  const rows = [];
  for (const [url, label] of links) {
    await sleep(750);
    try {
      const row = exRow(await documentAt(url, "windows-1252"), url, label);
      if (row) rows.push(row);
    } catch (error) {
      if ([429, 403, 503].includes(error.status)) throw error;
      console.warn(url, error.message);
    }
  }
  return rows;
}
export const harvesters = {
  sherlock: async () => holmesRows(await documentAt(sherlock)),
  loyalbooks: loyalBooks,
  exclassics: exBooks,
};
