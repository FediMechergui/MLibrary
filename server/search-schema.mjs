import { favorites } from "./gutenberg.mjs";
import { normalizeIsbn } from "../shared/catalog-books.mjs";
import { normalizeSubject } from "../shared/book-taxonomy.mjs";

// Only the selected blocks are inflated. The rest of the books and the full
// inverted term index stay on disk even for a newly started function.
export const blockSize = 32;
export const schema = 1;
export const languages = { en: 1, fr: 2, ar: 4 };
export const normalize = (value) => normalizeSubject(value);
export function expression(q) {
  const text = normalizeIsbn(q.trim()) || normalize(q);
  if (!text) return "";
  // Quote individual words after folding punctuation. User input is never FTS syntax.
  return [...new Set(text.split(" "))]
    .map((word) => '"' + word + '"' + (word.length >= 3 ? "*" : ""))
    .join(" AND ");
}

export function createTables(db, overlay = false) {
  const prefix = overlay ? "temp." : "";
  const docs = overlay ? "changes" : "editions",
    terms = overlay ? "added" : "terms";
  db.exec(
    "CREATE TABLE " +
      prefix +
      docs +
      "(source TEXT, id TEXT, languages INTEGER, title TEXT, priority INTEGER);" +
      "CREATE VIRTUAL TABLE " +
      prefix +
      terms +
      " USING fts5(words, content='',detail=none,columnsize=0);",
  );
  if (overlay)
    db.exec("CREATE TEMP TABLE hidden(id TEXT PRIMARY KEY) WITHOUT ROWID");
  else
    db.exec(
      "CREATE TABLE blocks(payload BLOB); CREATE TABLE metadata(value TEXT)",
    );
  const put = db.prepare(
    "INSERT INTO " +
      docs +
      "(rowid,source,id,languages,title,priority) VALUES(?,?,?,?,?,?)",
  );
  const index = db.prepare(
    "INSERT INTO " + terms + "(rowid,words) VALUES(?,?)",
  );
  return (rowid, { book, extra = "" }) => {
    const title = normalize(book.title);
    const bits = [book.language, ...(book.languages || [])].reduce(
      (value, lang) => value | (languages[lang] || 0),
      0,
    );
    const words = normalize(
      [
        book.title,
        ...book.authors,
        ...book.subjects,
        book.publisher,
        ...(book.isbn || []).map((v) => normalizeIsbn(v) || v),
        extra,
      ].join(" "),
    );
    // Include the unprefixed Arabic noun as well as the published spelling.
    const nouns = words
      .split(" ")
      .filter((t) => /^ال\p{Script=Arabic}{3,}$/u.test(t))
      .map((t) => t.slice(2));
    put.run(
      rowid,
      book.source,
      book.id,
      bits,
      title,
      book.source === "gutenberg" ? gutenbergOrder(book.id) : 0,
    );
    index.run(rowid, nouns.length ? words + " " + nouns.join(" ") : words);
  };
}

// Preserve Gutenberg's curated opening shelf and newest-first browsing order.
function gutenbergOrder(id) {
  const number = Number(id.slice("gutenberg:".length));
  const first = favorites.indexOf(number);
  return first >= 0 ? first - 10000000 : -number;
}
