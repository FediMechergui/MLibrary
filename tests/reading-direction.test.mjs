import test from "node:test";
import assert from "node:assert/strict";
import {
  importLanguage,
  languageDirection,
  normalizeBookLanguage,
  readingDirection,
} from "../src/lib/reading-direction.ts";

const passage = "كان المساء هادئاً على الشاطئ، وفتحتُ الكتاب من جديد. ";
const book = {
  language: "en",
  languages: ["en"],
  title: "Notebook",
  source: "local",
  formats: ["TXT"],
};

test("reading direction understands regional and bibliographic codes without treating transliterations as RTL", () => {
  for (const language of [
    "ar",
    "AR_eg",
    "ar-Arab-SA",
    "ara",
    "arb",
    "Arabic (Tunisia)",
    "العَرَبِيَّة",
  ]) {
    assert.equal(normalizeBookLanguage(language), "ar");
    assert.equal(readingDirection({ ...book, language }), "rtl");
  }
  assert.equal(normalizeBookLanguage("fr_CA"), "fr");
  assert.equal(normalizeBookLanguage("eng"), "en");
  assert.equal(normalizeBookLanguage("und"), undefined);
  assert.equal(languageDirection("ar-Latn"), "ltr");
  assert.equal(languageDirection("az-Arab"), "rtl");
  assert.equal(languageDirection("fa-IR"), "rtl");
  assert.equal(languageDirection("he"), "rtl");
  assert.equal(languageDirection("und-Arab"), "rtl");
});

test("legacy local text can open RTL in memory while manual choices and published languages have priority", () => {
  assert.equal(readingDirection(book, passage), "rtl");
  assert.equal(book.language, "en");
  assert.equal(
    readingDirection({ ...book, languageMode: "custom" }, passage),
    "ltr",
  );
  assert.equal(
    readingDirection({ ...book, source: "wikisource" }, passage),
    "ltr",
  );
  assert.equal(
    readingDirection({ ...book, formats: ["EPUB"] }, passage),
    "ltr",
  );
  assert.equal(
    readingDirection({ ...book, language: "", languages: ["ar-EG"] }),
    "rtl",
  );
  assert.equal(
    readingDirection({ ...book, language: "", languages: [] }, passage),
    "rtl",
  );
  assert.equal(
    readingDirection(
      { ...book, language: "ar", languageMode: "custom" },
      "English quotation",
    ),
    "rtl",
  );
});

test("text detection handles prefaces, short quotes, numbers, missing language and explicit metadata", () => {
  const text = "English preface. ".repeat(100) + passage.repeat(3000);
  assert.equal(importLanguage(undefined, "en", text), "ar");
  assert.equal(importLanguage("fr-CA", "en", text), "fr");
  assert.equal(importLanguage("unknown", "en", "", "كتاب الرحلات"), "ar");
  assert.equal(importLanguage("und", "en", "١٢٣٤،؛؟"), "en");
  assert.equal(
    importLanguage(undefined, "fr", "Une histoire avec un mot en arabe. مرحبا"),
    "fr",
  );
  assert.equal(
    importLanguage(
      undefined,
      "ar",
      "An English notebook in an Arabic interface.",
    ),
    "en",
  );
  assert.equal(
    readingDirection(book, "An English chapter with a quote. مرحبا"),
    "ltr",
  );
});
