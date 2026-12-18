import { useEffect, useMemo, useState } from "react";
import type { Book, Language, SourcePreference } from "../types";
import {
  getDiscoveryPreview,
  getTrending,
  type TrendingFeed,
} from "../lib/api";
import {
  canSearch,
  catalogueBooks,
  searchableSources,
} from "../lib/catalogue-sources";
import { readingViewsText } from "../lib/reading-views-i18n";
import { catalogueText } from "./CatalogueTools";
import { ArrowUpRight, TrendUp } from "@phosphor-icons/react";
import { groupBooks } from "../../shared/catalog-books.mjs";

type Preview = Record<string, { books: Book[]; count: number }>;

export function DiscoveryPreview({
  language,
  sources,
  featured,
  renderCard,
  onBrowse,
  onSource,
  topics,
}: {
  language: Language;
  sources: Record<string, SourcePreference>;
  featured: Book[];
  renderCard: (book: Book) => React.ReactNode;
  onBrowse: (source: string) => void;
  topics: React.ReactNode;
  onSource: (url: string) => void;
}) {
  const [data, setData] = useState<Preview>({});
  const t = readingViewsText(language),
    c = catalogueText(language);
  const [chart, setChart] = useState<TrendingFeed | null>(null);
  const preference = sources.openlibrary;
  const lang = preference?.language;
  const chartLanguage =
    lang === "all" || lang === "en" || lang === "fr" || lang === "ar"
      ? lang
      : language;
  const activeCharts = preference?.enabled !== false;
  useEffect(() => {
    setChart(null);
    if (!activeCharts) return;
    const controller = new AbortController();
    void getTrending(chartLanguage, controller.signal)
      .then((feed) => {
        if (!controller.signal.aborted && Array.isArray(feed.books))
          setChart(feed);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [activeCharts, chartLanguage]);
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

  const { rails, trending } = useMemo(() => {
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
    const chartBooks = activeCharts
      ? catalogueBooks(chart?.books || [], disabled).filter(
          (b) => b.source === "openlibrary",
        )
      : [];
    const unique = groupBooks([...featured, ...previews, ...chartBooks]).filter(
      (book) =>
        !featuredIds.has(book.id) &&
        !book.alternatives?.some((edition) => featuredIds.has(edition.id)),
    );
    const trending = unique.filter((book) => book.source === "openlibrary");
    const rails = active
      .map((source) => ({
        source,
        count: data[source].count,
        books: unique.filter((book) => book.source === source),
      }))
      .filter((rail) => rail.source !== "openlibrary" && rail.books.length);
    return { trending, rails };
  }, [data, sources, featured, chart, activeCharts]);

  return (
    <>
      {trending.length > 0 && (
        <section className="trending-shelf" aria-label={c.trending}>
          <div className="section-heading">
            <h2>
              <TrendUp weight="bold" size={22} />
              {chart?.stale ? c.offline : c.trending}
            </h2>
            <button
              className="text-button"
              aria-label={c.open}
              onClick={() => onSource("https://openlibrary.org/trending/daily")}
            >
              Open Library <ArrowUpRight size={15} />
            </button>
          </div>
          <div className="discovery-rail">{trending.map(renderCard)}</div>
        </section>
      )}
      {topics}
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
