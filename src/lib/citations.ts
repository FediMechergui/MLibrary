import type { Book, Language, ReadingMark } from "../types";
import { isOfflineOnly, sourceNames } from "./catalogue-sources";
import { trustedSourceUrl } from "./source-view";
import { normalizeIsbn } from "../../shared/catalog-books.mjs";

export type CitationStyle = "reference" | "bibtex" | "ris";
const clean = (s?: string) =>
  (s || "")
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export const displayAuthor = (s?: string) =>
  clean(s)
    .replace(/,\s*(?:ca\. )?\d{3,4}\s*[-–]\s*\d{0,4}$/, "")
    .replace(/^([^,]+),\s*([^,]+)$/, "$2 $1");

export function recordUrl(book: Book) {
  if (book.source === "local" || isOfflineOnly(book)) return "";
  const safe = trustedSourceUrl(book.sourceUrl);
  if (!safe) return "";
  const url = new URL(safe);
  // Cite the catalogue page, never a signed download or a tracking parameter.
  const id = url.searchParams.get("curid");
  const pid = url.searchParams.get("pid");
  url.hash = "";
  url.search = "";
  if (book.source === "wikisource" && id && /^\d+$/.test(id))
    url.searchParams.set("curid", id);
  if (book.source === "fadedpage" && pid && /^[\da-z]+$/i.test(pid))
    url.searchParams.set("pid", pid);
  return url.href;
}
export const citationText = (language: Language) =>
  ({
    en: {
      cite: "Cite this edition",
      copy: "Copy citation",
      copied: "Citation copied",
      manual: "Select the citation and copy it.",
      reference: "Reference",
      first: "First published",
      via: "Source",
      page: "PDF page",
      work: "Work record",
      local: "Personal copy",
      publisher: "Publisher",
      isbn: "ISBN",
    },
    fr: {
      cite: "Citer cette édition",
      copy: "Copier la référence",
      copied: "Référence copiée",
      manual: "Sélectionnez et copiez la référence.",
      reference: "Référence",
      first: "Première parution",
      via: "Source",
      page: "Page PDF",
      work: "Notice de l’œuvre",
      local: "Exemplaire personnel",
      publisher: "Maison d’édition",
      isbn: "ISBN",
    },
    ar: {
      cite: "توثيق هذه الطبعة",
      copy: "نسخ المرجع",
      copied: "تم نسخ المرجع",
      manual: "حدد المرجع وانسخه.",
      reference: "المرجع",
      first: "النشر الأول",
      via: "المصدر",
      page: "صفحة PDF",
      work: "سجل العمل",
      local: "نسخة شخصية",
      publisher: "دار النشر",
      isbn: "ردمك",
    },
  })[language];

export function citeIsbn(book: Book) {
  const ids = [
    ...new Set((book.isbn || []).map(normalizeIsbn).filter(Boolean)),
  ];
  return ids.length === 1 ? ids[0] : null;
}

function bib(value: string) {
  const escapes: Record<string, string> = {
    "\\": "\\textbackslash{}",
    "~": "\\textasciitilde{}",
    "^": "\\textasciicircum{}",
  };
  return clean(value).replace(
    /[\\{}&%$#_~^]/g,
    (ch) => escapes[ch] || "\\" + ch,
  );
}
export function citation(
  book: Book,
  language: Language,
  style: CitationStyle = "reference",
) {
  const t = citationText(language);
  const provider =
    book.source !== "local" && !isOfflineOnly(book)
      ? sourceNames[book.source]
      : "";
  const url = recordUrl(book),
    isbn = citeIsbn(book);
  const authors = book.authors
    .map(displayAuthor)
    .filter(
      (a) =>
        a && a !== provider && !/^(?:unknown(?: author)?|wikisource)$/i.test(a),
    );
  const title = clean(book.title),
    publisher = clean(book.publisher);
  const work =
    book.source === "openlibrary" && /^openlibrary:OL\d+W$/.test(book.id);
  const year =
    book.year && Number.isInteger(book.year) && book.year > 0
      ? String(book.year)
      : "";
  const note = [work && year && t.first + " " + year, provider]
    .filter(Boolean)
    .join(" · ");
  if (style === "reference") {
    const parts = [
      authors.join(language === "ar" ? "، " : ", "),
      title,
      publisher,
      year && !work && year,
      note,
      isbn && "ISBN " + isbn,
    ];
    return (
      parts
        .filter(Boolean)
        .map((s) => String(s).replace(/([.?!؟])?$/, (end) => end || "."))
        .join(" ") + (url ? " " + url : "")
    );
  }
  if (style === "ris") {
    return [
      "TY  - BOOK",
      "TI  - " + title,
      ...authors.map((a) => "AU  - " + a),
      publisher && "PB  - " + publisher,
      year && !work && "PY  - " + year,
      isbn && "SN  - " + isbn,
      note && "N1  - " + note,
      url && "UR  - " + url,
      "ER  - ",
    ]
      .filter(Boolean)
      .join("\n");
  }
  // Stable citation key without device paths or private library IDs.
  let hash = 0;
  for (const char of [title, ...authors, year, url].join("|"))
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const fields = [
    ["title", title],
    ["author", authors.join(" and ")],
    ["publisher", publisher],
    ["year", work ? "" : year],
    ["isbn", isbn],
    ["note", note],
    ["url", url],
  ];
  return (
    "@book{mlibrary" +
    hash.toString(36) +
    ",\n" +
    fields
      .filter(([, v]) => v)
      .map(([key, value]) => "  " + key + " = {" + bib(value as string) + "}")
      .join(",\n") +
    "\n}"
  );
}
export function quoteCitation(mark: ReadingMark, language: Language) {
  const locators = mark.fragments?.length
    ? mark.fragments.map((f) => f.anchor)
    : [mark.anchor];
  const pages = [
    ...new Set(
      locators
        .filter(
          (a) => a.type === "pdf" && Number.isInteger(a.page) && a.page >= 0,
        )
        .map((a) => a.page + 1),
    ),
  ];
  // EPUB and text pagination depends on the screen and type settings.
  const where = pages.length
    ? "\n" + citationText(language).page + " " + pages.join(", ")
    : "";
  return "“" + mark.text + "”\n— " + citation(mark.book, language) + where;
}
