import { useEffect, useState } from "react";
import type { Book, Language, SourcePreference } from "../types";
import { API } from "../lib/api";
import { readingViewsText } from "../lib/reading-views-i18n";
import { AnnaLibrary } from "./CommunitySources";
type Preview = Record<
  string,
  { books: Book[]; count: number; updatedAt: string }
>;
export function DiscoveryPreview({
  language,
  sources,
  renderCard,
  onBrowse,
}: {
  language: Language;
  sources: Record<string, SourcePreference>;
  renderCard: (book: Book) => React.ReactNode;
  onBrowse: (source: string) => void;
}) {
  const [data, setData] = useState<Preview | null>(null),
    t = readingViewsText(language);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${API}/api/discovery-preview`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setData)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return (
    <>
      {["annas", "memory", "libgen"]
        .filter((source) => sources[source]?.enabled !== false)
        .map((source) => (
          <section
            className="discovery-preview"
            key={source}
            aria-label={
              source === "annas"
                ? t.annaPilot
                : source === "libgen"
                  ? "Library Genesis"
                  : "Memory of the World"
            }
          >
            <div className="section-heading">
              <div>
                <h2>
                  {source === "annas"
                    ? t.annaPilot
                    : source === "libgen"
                      ? "Library Genesis"
                      : "Memory of the World"}
                </h2>
              </div>
              <button
                className="button secondary"
                onClick={() => onBrowse(source)}
              >
                {t.browse}
                {data?.[source] ? ` · ${data[source].count}` : ""}
              </button>
            </div>
            {!!data?.[source]?.books.length && (
              <div className="discovery-rail">
                {data[source].books.map(renderCard)}
              </div>
            )}
            {source === "annas" && (
              <details className="anna-connect">
                <summary>Anna’s Archive · {t.connect}</summary>
                <p className="source-hint">{t.annaHint}</p>
                <AnnaLibrary language={language} />
              </details>
            )}
          </section>
        ))}
    </>
  );
}
