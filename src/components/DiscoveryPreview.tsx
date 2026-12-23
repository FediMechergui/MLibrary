import { useEffect, useMemo, useState } from "react";
import { useReadableBooks, type ReadabilityOptions } from "../lib/readability";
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

export function useDiscoveryPreview(
  language: Language,
  sources: Record<string, SourcePreference>,
  reserved: Book[],
  readability: ReadabilityOptions,
  concurrency: number,
) {
  const [data, setData] = useState<Preview>({});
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
    if (!activeCharts || !readability.active) return;
    const controller = new AbortController();
    const receive = (feed: TrendingFeed) => {
      if (!controller.signal.aborted && Array.isArray(feed.books))
        setChart(feed);
    };
    void getTrending(chartLanguage, controller.signal, receive)
      .then(receive)
      .catch(() => {});
    return () => controller.abort();
  }, [
    activeCharts,
    chartLanguage,
    readability.active,
    readability.online,
    readability.refresh,
  ]);
  useEffect(() => {
    const controller = new AbortController();
    setData({});
    if (!readability.active) return;
    const receive = (next: Preview) => {
      if (!controller.signal.aborted) setData(next);
    };
    void getDiscoveryPreview<Preview>(language, controller.signal, receive)
      .then(receive)
      .catch(() => {}); // The bundled starter collection also works offline.
    return () => controller.abort();
  }, [language, readability.active, readability.online, readability.refresh]);

  const { previews, active } = useMemo(() => {
    const disabled = new Set(
      Object.keys(sources).filter((key) => sources[key].enabled === false),
    );
    const active = Object.keys(data).filter(
      (key) => canSearch(key) && !disabled.has(key),
    );
    const reservedIds = new Set(reserved.map((b) => b.id));
    const rows = active.map((key) => {
      const preferred = sources[key]?.language;
      return catalogueBooks(data[key].books, disabled).filter(
        (book) =>
          !reservedIds.has(book.id) &&
          book.source === key &&
          (!preferred ||
            preferred === "all" ||
            book.language === preferred ||
            book.languages.includes(preferred)),
      );
    });

    const chartBooks = activeCharts
      ? catalogueBooks(chart?.books || [], disabled).filter(
          (b) => b.source === "openlibrary",
        )
      : [];
    // Interleave providers so a slow publisher cannot monopolize the preview.
    const previews = Array.from({ length: 6 }, (_, i) =>
      [chartBooks[i], ...(i < 3 ? rows.map((row) => row[i]) : [])].filter(
        Boolean,
      ),
    );
    return { active, previews: previews.flat() };
  }, [data, sources, chart, activeCharts, reserved]);
  const ready = useReadableBooks(previews, readability, concurrency);
  return { ready, active, chart };
}

export function DiscoveryPreview({
  preview,
  language,
  featured,
  renderCard,
  onBrowse,
  onSource,
  topics,
}: {
  preview: ReturnType<typeof useDiscoveryPreview>;
  language: Language;
  featured: Book[];
  renderCard: (book: Book) => React.ReactNode;
  onBrowse: (source: string) => void;
  topics: React.ReactNode;
  onSource: (url: string) => void;
}) {
  const t = readingViewsText(language),
    c = catalogueText(language);
  const { ready, active, chart } = preview;
  const { rails, trending } = useMemo(() => {
    const featuredIds = new Set(featured.map((book) => book.id));
    const unique = groupBooks([...featured, ...ready.books]).filter(
      (book) =>
        !featuredIds.has(book.id) &&
        !book.alternatives?.some((edition) => featuredIds.has(edition.id)),
    );
    const trending = unique.filter(
      (book) => ready.originals.get(book.id) === "openlibrary",
    );
    const rails = active
      .map((source) => ({
        source,
        books: unique.filter((book) => ready.originals.get(book.id) === source),
      }))
      .filter((rail) => rail.source !== "openlibrary" && rail.books.length);
    return { trending, rails };
  }, [active, ready, featured]);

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
      {rails.map(({ source, books }) => (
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
            </button>
          </div>
          <div className="discovery-rail">{books.map(renderCard)}</div>
        </section>
      ))}
    </>
  );
}
