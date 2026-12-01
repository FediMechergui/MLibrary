import { useState } from "react";
import { BookmarkSimple } from "@phosphor-icons/react";
import type { Bookmark, Language, ReaderChapter } from "../types";
import { readerUpdateText } from "../lib/reader-update-i18n";
export function ChapterBrowser({
  chapters,
  current,
  bookmarks,
  language,
  onOpen,
  onBookmark,
}: {
  chapters: ReaderChapter[];
  current?: string;
  bookmarks: Bookmark[];
  language: Language;
  onOpen: (chapter: ReaderChapter) => void;
  onBookmark: (chapter: ReaderChapter) => void;
}) {
  const [query, setQuery] = useState("");
  const t = readerUpdateText(language);
  const visible = chapters.filter((c) =>
    c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <section className="chapter-browser" aria-label={t.chapters}>
      <h3>
        {t.chapters} <small>{chapters.length || ""}</small>
      </h3>
      {!!chapters.length && (
        <input
          type="search"
          placeholder={t.searchChapters}
          aria-label={t.searchChapters}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {!chapters.length ? (
        <p className="panel-note">{t.noChapters}</p>
      ) : !visible.length ? (
        <p className="panel-note">{t.noMatches}</p>
      ) : (
        visible.map((c) => {
          const saved = bookmarks.some(
            (b) => b.kind === "chapter" && b.chapterId === c.id,
          );
          return (
            <div
              className="chapter-row"
              key={c.id}
              style={{ paddingInlineStart: Math.min(c.depth, 5) * 12 }}
            >
              <button
                className="chapter-link"
                dir="auto"
                aria-label={c.title}
                aria-current={current === c.id ? "location" : undefined}
                onClick={() => onOpen(c)}
              >
                {c.title}
                {c.page !== undefined && (
                  <small className="chapter-page">{c.page + 1}</small>
                )}
              </button>
              <button
                className="icon-button"
                aria-label={`${saved ? t.removeChapter : t.bookmarkChapter}: ${c.title}`}
                aria-pressed={saved}
                onClick={() => onBookmark(c)}
              >
                <BookmarkSimple size={18} weight={saved ? "fill" : "regular"} />
              </button>
            </div>
          );
        })
      )}
    </section>
  );
}
