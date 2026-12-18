import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { standardUrlPath } from "./standardebooks.mjs";

const normalize = (s) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
let index;

// Standard Ebooks publishes bibliographic descriptions alongside each public
// edition repository. Only canonical edition pages become selectable records.
export function standardRow(repository) {
  if (
    repository.fork ||
    repository.archived ||
    repository.private ||
    !repository.homepage
  )
    return null;
  let path;
  try {
    path = standardUrlPath(repository.homepage);
  } catch {
    return null;
  }
  if (repository.name !== path.replaceAll("/", "_")) return null;
  const match =
    /^Epub source for the Standard Ebooks edition of (.+?), by (.+)$/i.exec(
      repository.description || "",
    );
  if (!match) return null;
  const author = match[2].split(
    /\.\s+(?:Translated|Illustrated|Edited|With an introduction|With illustrations|Compiled|Introduced) by /i,
  )[0];
  return [path, match[1], author];
}
export function searchStandard({ q = "", language = "all", page = 1 }) {
  if (!index) {
    const data = JSON.parse(
      gunzipSync(readFileSync("server/data/standardebooks.json.gz")),
    );
    index = {
      updatedAt: data.updatedAt,
      rows: data.rows.map(([path, title, author]) => ({
        path,
        title,
        author,
        text: normalize(title + " " + author),
      })),
    };
  }
  const terms = normalize(q).split(" ").filter(Boolean);
  const rows =
    language === "en" || language === "all"
      ? index.rows.filter((row) => terms.every((t) => row.text.includes(t)))
      : [];
  return {
    source: "standardebooks",
    snapshot: index.updatedAt,
    count: rows.length,
    hasMore: page * 24 < rows.length,
    books: rows
      .slice((page - 1) * 24, page * 24)
      .map(({ path, title, author }) => ({
        id: "standardebooks:" + path,
        title,
        authors: [author],
        language: "en",
        languages: ["en"],
        source: "standardebooks",
        sourceUrl: "https://standardebooks.org/ebooks/" + path,
        cover: null,
        subjects: [],
        description: "",
        access: "read",
        formats: ["EPUB"],
        rights:
          "Standard Ebooks · CC0 for original contributions. Public-domain status of the underlying work is based on US law.",
      })),
  };
}
