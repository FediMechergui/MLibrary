import { parseHTML } from "linkedom";
import { upstreamFetch } from "./upstream.mjs";

const root = "https://aco.dlib.nyu.edu";
const identifier = /^[a-z][a-z0-9]*_aco\d{5,9}$/;
const recent = new Map();
const clean = (value) => value?.replace(/\s+/gu, " ").trim();
const labels = (parent, selector) =>
  [...parent.querySelectorAll(selector)]
    .map((node) => clean(node.textContent))
    .filter(Boolean);
const pdf = (key) => `https://mc.dlib.nyu.edu/files/books/${key}/${key}_lo.pdf`;

function edition(key, title, authors = [], subjects = []) {
  return {
    key,
    title,
    authors,
    subjects,
    language: "ar",
    sourceUrl: `${root}/book/${key}/1?lang=ar`,
    files: { pdf: pdf(key) },
    rights: "Public domain · Arabic Collections Online",
  };
}

// Search results include the bilingual MARC headings and an explicit PDF link.
// Only accept NYU's own low-resolution edition matching the exact book ID.
export function parseAcoResults(html, page = 1) {
  const { document } = parseHTML(html);
  const rows = [];
  for (const item of document.querySelectorAll(".item-list .item")) {
    const href = item.querySelector(".md_title a")?.getAttribute("href") || "";
    const key = href.match(
      /^https:\/\/aco\.dlib\.nyu\.edu\/book\/([^/]+)\/1(?:\?lang=ar)?$/,
    )?.[1];
    if (!key || !identifier.test(key)) continue;
    if (
      ![...item.querySelectorAll("a.pdf-button")].some(
        (link) =>
          link.getAttribute("href")?.replace(/^http:/, "https:") === pdf(key),
      )
    )
      continue;
    const ar = item.querySelector('.flexcol[lang="ar"]') ?? item;
    const en = item.querySelector('.flexcol[lang="en"]') ?? item;
    const title = labels(ar, ".md_title a")[0] || labels(en, ".md_title a")[0];
    if (!title) continue;
    const authors = labels(ar, "a.md_author");
    const subjects = new Set([
      ...labels(item, "a.md_category, a.md_subject"),
      ...labels(en, ".md_title a, a.md_author"),
    ]);
    rows.push(
      edition(
        key,
        title,
        authors.length ? authors : labels(en, "a.md_author"),
        [...subjects],
      ),
    );
  }
  const count =
    Number(
      document
        .querySelector(".resultsnum .numfound")
        ?.textContent.replace(/\D/g, ""),
    ) || rows.length;
  return { rows, count, hasMore: 10 * page < count };
}

async function request(path) {
  const response = await upstreamFetch(root + path, {
    timeoutMs: 12000,
    retries: 1,
    redirect: "error",
  });
  if (!response.ok)
    throw new Error("NYU Arabic Collections Online HTTP " + response.status);
  return response.text();
}

export async function searchAco({ q = "", language, page = 1 }) {
  if (!q.trim() || ["en", "fr"].includes(language))
    return { rows: [], count: 0, hasMore: false };
  page = Math.max(1, Math.trunc(Number(page)) || 1);
  const params = new URLSearchParams({ q: q.trim().slice(0, 180), page });
  const result = parseAcoResults(await request("/search?" + params), page);
  for (const row of result.rows) {
    recent.set(row.key, row);
    if (recent.size > 256) recent.delete(recent.keys().next().value);
  }
  return result;
}

export async function getAco(key) {
  if (!identifier.test(key)) return null;
  if (recent.has(key)) return recent.get(key);
  const { document } = parseHTML(await request(`/book/${key}/1?lang=ar`));
  const title = clean(
    document
      .querySelector('meta[property="og:title"]')
      ?.getAttribute("content"),
  );
  if (!title || !document.querySelector(`[data-identifier="${key}"]`))
    return null;
  return edition(key, title);
}
