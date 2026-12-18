import { useEffect, useMemo, useState } from "react";
import type { Book, Language, SourcePreference } from "../types";
import { getDiscoveryPreview } from "../lib/api";
import {
  canSearch,
  catalogueBooks,
  searchableSources,
} from "../lib/catalogue-sources";
import { readingViewsText } from "../lib/reading-views-i18n";
import { groupBooks } from "../../shared/catalog-books.mjs";

type Preview = Record<string, { books: Book[]; count: number }>;

export function DiscoveryPreview({
  language,
  sources,
  featured,
  renderCard,
  onBrowse,
}: {
  language: Language;
  sources: Record<string, SourcePreference>;
  featured: Book[];
  renderCard: (book: Book) => React.ReactNode;
  onBrowse: (source: string) => void;
}) {
  const [data, setData] = useState<Preview>({});
  const t = readingViewsText(language);
  useEffect(() => {
    const controller = new AbortController();
    setData({});
    void getDiscoveryPreview<Preview>(language, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setData(next);
      })
      .catch(() => {}); // The bundled starter collection also works offline.
    return () => controller.abort();
  }, [language]);

  const rails = useMemo(() => {
    const disabled = new Set(
      Object.keys(sources).filter((key) => sources[key].enabled === false),
    );
    const active = Object.keys(data).filter(
      (key) => canSearch(key) && !disabled.has(key),
    );
    const previews = active.flatMap((key) => {
      const preferred = sources[key]?.language;
      return catalogueBooks(data[key].books, disabled).filter(
        (book) =>
          book.source === key &&
          (!preferred ||
            preferred === "all" ||
            book.language === preferred ||
            book.languages.includes(preferred)),
      );
    });
    const featuredIds = new Set(featured.map((book) => book.id));
    const unique = groupBooks([...featured, ...previews]).filter(
      (book) =>
        !featuredIds.has(book.id) &&
        !book.alternatives?.some((edition) => featuredIds.has(edition.id)),
    );
    return active
      .map((source) => ({
        source,
        count: data[source].count,
        books: unique.filter((book) => book.source === source),
      }))
      .filter((rail) => rail.books.length);
  }, [data, sources, featured]);

  return (
    <>
      {rails.map(({ source, count, books }) => (
        <section
          className="discovery-preview"
          key={source}
          aria-label={searchableSources[source]}
        >
          <div className="section-heading">
            <h2>{searchableSources[source]}</h2>
            <button
              className="button secondary"
              onClick={() => onBrowse(source)}
            >
              {t.browse}
              {count > 0 && " · " + count.toLocaleString(language)}
            </button>
          </div>
          <div className="discovery-rail">{books.map(renderCard)}</div>
        </section>
      ))}
    </>
  );
}
