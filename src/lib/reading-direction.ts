import type { Book } from "../types";

const aliases = new Map([
  ["ara", "ar"],
  ["arb", "ar"],
  ["arab", "ar"],
  ["arabic", "ar"],
  ["عربي", "ar"],
  ["عربية", "ar"],
  ["العربية", "ar"],
  ["العربيه", "ar"],
  ["eng", "en"],
  ["english", "en"],
  ["fra", "fr"],
  ["fre", "fr"],
  ["french", "fr"],
  ["francais", "fr"],
  ["heb", "he"],
  ["fas", "fa"],
  ["per", "fa"],
  ["urd", "ur"],
]);
const rtlLanguages = new Set([
  "ar",
  "he",
  "fa",
  "ur",
  "ps",
  "dv",
  "yi",
  "ug",
  "sd",
  "ckb",
  "syr",
]);
const rtlScripts = new Set(["arab", "hebr", "syrc", "thaa", "adlm", "nkoo"]);

/** The catalogue uses primary language codes. Keep script subtags when they
 * change the direction, e.g. an Arabic transliteration tagged ar-Latn. */
export function normalizeBookLanguage(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const tag = value
    .slice(0, 96)
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/_/g, "-")
    .replace(/\s*\([^)]*\)$/, "");
  const [base, script] = tag.split("-");
  const code = aliases.get(base) || base;
  if (!/^[a-z]{2,3}$/.test(code)) return;
  if (
    script &&
    /^[a-z]{4}$/.test(script) &&
    rtlScripts.has(script) !== rtlLanguages.has(code)
  )
    return code + "-" + script[0].toUpperCase() + script.slice(1);
  if (/^(und|mul|zxx|mis|unk)$/.test(code)) return;
  return code;
}

export function languageDirection(language: string): "rtl" | "ltr" {
  const [code, script] = (normalizeBookLanguage(language) || "")
    .toLowerCase()
    .split("-");
  const rtl = script ? rtlScripts.has(script) : rtlLanguages.has(code);
  return rtl ? "rtl" : "ltr";
}

// Examine three short windows so a preface in another script doesn't decide
// the direction. Punctuation, digits and combining marks carry no vote.
function dominantScript(text: string, minimum: number) {
  const sample =
    text.length <= 3072
      ? text
      : [1, 3, 5]
          .map((part) => {
            const center = Math.floor((text.length * part) / 6);
            return text.slice(center - 512, center + 512);
          })
          .join("");
  let letters = 0,
    arabic = 0,
    latin = 0;
  for (const character of sample) {
    if (!/\p{Letter}/u.test(character) || character === "ـ") continue;
    letters++;
    if (/\p{Script=Arabic}/u.test(character)) arabic++;
    else if (/\p{Script=Latin}/u.test(character)) latin++;
  }
  if (letters < minimum) return;
  if (arabic >= 0.8 * letters) return "arabic";
  if (latin >= 0.8 * letters) return "latin";
}

export function importLanguage(
  declared: unknown,
  fallback: string,
  text = "",
  title = "",
): string {
  const metadata = normalizeBookLanguage(declared);
  if (metadata) return metadata;
  const preferred = normalizeBookLanguage(fallback) || "en";
  const script = dominantScript(text, 6);
  if (script === "arabic" || (!script && dominantScript(title, 4) === "arabic"))
    return "ar";
  if (script === "latin" && languageDirection(preferred) === "rtl") return "en";
  return preferred;
}

/** Reuse parsed chapters during MOBI conversion and as an EPUB fallback.
 * Bound both DOM traversal and text extraction for large or fragmented books. */
export function chapterLanguage(
  chapters: Document[],
  fallback: string,
  title = "",
) {
  let sample = "";
  for (const doc of chapters.slice(0, 3)) {
    const body = doc.getElementsByTagNameNS("*", "body")[0];
    if (!body) continue;
    for (const node of [body, doc.documentElement]) {
      const language = normalizeBookLanguage(
        node.getAttribute("xml:lang") || node.getAttribute("lang"),
      );
      if (language) return language;
    }
    const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let text = "";
    for (let i = 0; i < 128 && text.length < 1024; i++) {
      const node = walker.nextNode();
      if (!node) break;
      if (!/^(script|style)$/i.test(node.parentElement?.localName || ""))
        text += node.nodeValue?.slice(0, 1024 - text.length) || "";
    }
    sample += text;
  }
  return importLanguage(undefined, fallback, sample, title);
}

export function readingDirection(book: Book, sample = ""): "rtl" | "ltr" {
  const language =
    normalizeBookLanguage(book.language) ||
    (book.languages?.length === 1
      ? normalizeBookLanguage(book.languages[0])
      : undefined);
  // Early TXT imports copied the UI language unconditionally. Correct their
  // direction in memory only, without changing saved book or bookmark data.
  const legacyText =
    book.source === "local" &&
    !book.languageMode &&
    book.formats?.some((format) => format.toLowerCase() === "txt");
  if (
    legacyText &&
    (language === "en" || language === "fr") &&
    dominantScript(sample, 12) === "arabic"
  )
    return "rtl";
  return languageDirection(
    language || importLanguage(undefined, "en", sample, book.title),
  );
}
