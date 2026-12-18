import { useState, useEffect } from "react";
import type { Book, Language } from "../types";
import { studioText } from "../lib/studio-i18n";
import { CoverPicker } from "./CoverPicker";
import { TagPicker } from "./TagPicker";
import { normalizeTags } from "../lib/annotations";
import { sourceTags } from "../lib/book-tags";
export function BookDetailsEditor({
  book,
  language,
  tags,
  onSave,
  onCancel,
}: {
  book: Book;
  language: Language;
  tags?: string[];
  onSave: (book: Book, tags?: string[]) => void;
  onCancel: () => void;
}) {
  const t = studioText(language),
    [error, setError] = useState("");
  const [cover, setCover] = useState(book.cover);
  const [coverSource, setCoverSource] = useState(book.coverSource);
  const [coverEdited, setCoverEdited] = useState(false);
  const [languageEdited, setLanguageEdited] = useState(false);
  const [tagValue, setTagValue] = useState(
    (tags ?? sourceTags(book)).join(", "),
  );
  const [tagsEdited, setTagsEdited] = useState(false);
  useEffect(() => {
    if (!tagsEdited) setTagValue((tags ?? sourceTags(book)).join(", "));
  }, [tags, book, tagsEdited]);
  return (
    <form
      className="book-details-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget),
          title = String(data.get("title") || "").trim();
        if (!title) {
          setError(t("required"));
          return;
        }
        const lang = String(data.get("language") || "en"),
          year = Number(data.get("year"));
        onSave(
          {
            ...book,
            cover,
            coverSource,
            coverMode: coverEdited ? "custom" : book.coverMode,
            originalCover:
              book.originalCover === undefined
                ? book.cover
                : book.originalCover,
            title,
            authors: String(data.get("author") || "")
              .split(/[;؛\n]/)
              .map((v) => v.trim())
              .filter(Boolean)
              .slice(0, 20),
            language: lang,
            languageMode: languageEdited ? "custom" : book.languageMode,
            languages: [lang],
            description: String(data.get("description") || "").trim(),
            publisher: String(data.get("publisher") || "").trim() || undefined,
            year: year > 0 && year < 3000 ? year : undefined,
          },
          tagsEdited ? normalizeTags(tagValue) : undefined,
        );
      }}
    >
      <h3>{t("details")}</h3>
      <label>
        {t("title")}
        <input
          name="title"
          autoFocus
          defaultValue={book.title}
          maxLength={500}
          required
          dir="auto"
        />
      </label>
      <label>
        {t("author")}
        <input
          name="author"
          aria-label={t("author")}
          defaultValue={book.authors.join("; ")}
          maxLength={1000}
          dir="auto"
        />
        <small>{t("authorsHint")}</small>
      </label>
      <div className="book-fields-row">
        <label>
          {t("language")}
          <select
            name="language"
            defaultValue={book.language || "en"}
            onChange={() => setLanguageEdited(true)}
          >
            <option value="en">English</option>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            {!["en", "fr", "ar"].includes(book.language) && (
              <option value={book.language}>{book.language}</option>
            )}
          </select>
        </label>
        <label>
          {t("year")}
          <input
            type="number"
            name="year"
            min="1"
            max="2999"
            defaultValue={book.year || ""}
          />
        </label>
      </div>
      <label>
        {{ en: "Publisher", fr: "Maison d’édition", ar: "دار النشر" }[language]}
        <input
          name="publisher"
          dir="auto"
          defaultValue={book.publisher || ""}
          maxLength={240}
        />
      </label>
      <label>
        {t("description")}
        <textarea
          name="description"
          defaultValue={book.description}
          maxLength={4000}
          rows={3}
          dir="auto"
        />
      </label>
      <CoverPicker
        book={book}
        language={language}
        value={cover}
        onChange={(value, source) => {
          setCover(value);
          setCoverSource(source);
          setCoverEdited(true);
        }}
      />
      <TagPicker
        book={book}
        language={language}
        value={tagValue}
        onChange={(value) => {
          setTagValue(value);
          setTagsEdited(true);
        }}
      />
      {error && <p role="alert">{error}</p>}
      <div className="editor-actions">
        <button
          className="button secondary"
          data-modal-close
          type="button"
          onClick={onCancel}
        >
          {t("cancel")}
        </button>
        <button className="button primary" type="submit">
          {t("save")}
        </button>
      </div>
    </form>
  );
}
