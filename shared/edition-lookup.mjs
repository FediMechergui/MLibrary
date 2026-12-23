import references from "./edition-references.json" with { type: "json" };

// Use only identifiers in the reviewed local mapping. The URL and its query
// parameters are never contacted or used to construct a download URL.
const link =
  /^https:\/\/(?:(?:[a-z]{2}|www)\.)?annas-archive\.(?:gd|gl|pk|org)\/md5\/([a-f0-9]{32})\/?(?:[?#]\S*)?$/i;
const direct = /^(?:(?:annas|md5):)?([a-f0-9]{32})$/i;
export function lookupId(query) {
  if (typeof query !== "string") return;
  const value = query.trim();
  return (direct.exec(value) || link.exec(value))?.[1].toLowerCase();
}
const editions = new Map();
for (const [path, title, author, ids] of references) {
  for (const id of ids) editions.set(id, { path, title, author });
}
export function publisherEdition(query) {
  const row = editions.get(lookupId(query));
  return row && standardRecord(row);
}

export function standardRecord({ path, title, author }) {
  return {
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
  };
}
