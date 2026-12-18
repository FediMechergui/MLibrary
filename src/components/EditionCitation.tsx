import { useRef, useState } from "react";
import { CaretDown, Copy, Quotes } from "@phosphor-icons/react";
import {
  citation,
  citationText,
  citeIsbn,
  type CitationStyle,
} from "../lib/citations";
import type { Book, Language } from "../types";

export function EditionCitation({
  book,
  language,
}: {
  book: Book;
  language: Language;
}) {
  const [style, setStyle] = useState<CitationStyle>("reference");
  const [feedback, setFeedback] = useState("");
  const output = useRef<HTMLTextAreaElement>(null);
  const t = citationText(language);
  const text = citation(book, language, style);
  const isbn = citeIsbn(book);
  return (
    <details className="edition-citation" onToggle={() => setFeedback("")}>
      <summary>
        <Quotes size={19} />
        {t.cite}
        <CaretDown size={14} />
      </summary>
      {(isbn || book.publisher) && (
        <div className="edition-imprint">
          {book.publisher && <bdi>{book.publisher}</bdi>}
          {isbn && <span dir="ltr">ISBN {isbn}</span>}
        </div>
      )}
      <div className="cite-options" role="group" aria-label={t.cite}>
        {(["reference", "bibtex", "ris"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === style}
            onClick={() => {
              setStyle(s);
              setFeedback("");
            }}
          >
            {s === "reference"
              ? t.reference
              : s === "bibtex"
                ? "BibTeX"
                : "RIS"}
          </button>
        ))}
      </div>
      <textarea
        readOnly
        ref={output}
        rows={style === "reference" ? 5 : 8}
        aria-label={t.reference}
        value={text}
        dir={style === "reference" ? "auto" : "ltr"}
      />
      <div className="cite-actions">
        <button
          type="button"
          className="text-button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setFeedback(t.copied);
            } catch {
              output.current?.focus();
              output.current?.select();
              setFeedback(t.manual);
            }
          }}
        >
          <Copy size={17} />
          {t.copy}
        </button>
        <span role="status">{feedback}</span>
      </div>
    </details>
  );
}
