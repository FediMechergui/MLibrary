import { useEffect, useRef, useState } from "react";
import type { Book, Language } from "../types";
import { readerUpdateText } from "../lib/reader-update-i18n";
import { coverAuthor } from "../lib/cover-lookup";
import { API } from "../lib/api";
import { CoverUpload } from "./CoverUpload";
import { visibleCover } from "../lib/catalogue-sources";
type Option = {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  provider: string;
  sourceUrl: string;
};
export function CoverPicker({
  book,
  language,
  value,
  onChange,
}: {
  book: Book;
  language: Language;
  value: string | null;
  onChange: (cover: string | null, source?: string) => void;
}) {
  const t = readerUpdateText(language),
    [options, setOptions] = useState<Option[]>([]),
    [status, setStatus] = useState<"idle" | "loading" | "done" | "error">(
      "idle",
    );
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const original = visibleCover(
    book,
    book.originalCover === undefined ? book.cover : book.originalCover,
  );
  const visible = visibleCover(book, value);
  const search = async (button: HTMLButtonElement) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    const fields = button.form ? new FormData(button.form) : undefined;
    const title = String(fields?.get("title") || book.title).trim(),
      author = coverAuthor(
        String(fields?.get("author") || book.authors[0] || "")
          .split(/[;؛]/)[0]
          .trim(),
      );
    const work =
      book.source === "openlibrary" && title === book.title
        ? book.id.split(":")[1]
        : "";
    try {
      const response = await fetch(
        `${API}/api/covers?${new URLSearchParams({ title, author, language: book.language, ...(work ? { work } : {}) })}`,
        { signal: controller.signal },
      );
      if (!response.ok) throw new Error("Cover search failed");
      const data = await response.json();
      if (!controller.signal.aborted) {
        setOptions(data.options);
        setStatus("done");
      }
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  };
  return (
    <fieldset className="cover-picker">
      <legend>{t.covers}</legend>
      <p>{t.coverHint}</p>
      <div className="cover-presets">
        <button
          type="button"
          className="chip"
          aria-pressed={value === original}
          onClick={() => onChange(original)}
        >
          {t.originalCover}
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={!value}
          onClick={() => onChange(null)}
        >
          {t.generatedCover}
        </button>
      </div>
      {visible && (
        <img className="chosen-cover" src={visible} alt={book.title} />
      )}
      <CoverUpload language={language} onChange={(value) => onChange(value)} />
      <button
        type="button"
        className="button secondary"
        disabled={status === "loading"}
        onClick={(e) => void search(e.currentTarget)}
      >
        {status === "loading" ? t.searching : t.findCovers}
      </button>
      {status === "error" && <p role="alert">{t.coverError}</p>}
      {status === "done" && !options.length && (
        <p role="status">{t.noCovers}</p>
      )}
      <div className="cover-options">
        {options.map((option) => (
          <div key={option.id}>
            <button
              type="button"
              aria-label={`${t.covers}: ${option.title} (${option.id})`}
              aria-pressed={value === option.url}
              onClick={() => onChange(option.url, option.sourceUrl)}
            >
              <img
                src={option.thumbnail}
                alt={option.title}
                loading="lazy"
                onError={() =>
                  setOptions((items) =>
                    items.filter((item) => item.id !== option.id),
                  )
                }
              />
            </button>
            <a href={option.sourceUrl} target="_blank" rel="noreferrer">
              {option.provider}
            </a>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
