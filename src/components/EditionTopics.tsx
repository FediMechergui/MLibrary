import { useEffect, useMemo, useRef, useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type { Book, Language, ShelfEntry } from "../types";
import { lookupTags, sourceTags, tagIdentity } from "../lib/book-tags";
import { sourceNames } from "../lib/catalogue-sources";
import {
  genreLabel,
  meaningfulTags,
  tagSourcesFor,
} from "../../shared/book-taxonomy.mjs";
import { TopicSources } from "./TopicSources";

const labels = {
  en: {
    title: "Explore topics",
    search: "Search for",
    find: "Find topics",
    loading: "Finding topics…",
    error: "Couldn’t load topics.",
    none: "No topics found for this edition.",
    personal: "Your tags",
    saved: "Saved topics",
    embedded: "File metadata",
    catalogue: "Edition metadata",
    more: "Show all topics",
    less: "Show fewer",
    retry: "Retry",
  },
  fr: {
    title: "Explorer les thèmes",
    search: "Rechercher",
    find: "Trouver des thèmes",
    loading: "Recherche en cours…",
    error: "Thèmes indisponibles.",
    none: "Aucun thème trouvé pour cette édition.",
    personal: "Vos étiquettes",
    saved: "Thèmes enregistrés",
    embedded: "Métadonnées du fichier",
    catalogue: "Métadonnées de l’édition",
    more: "Voir tous les thèmes",
    less: "Voir moins",
    retry: "Réessayer",
  },
  ar: {
    title: "استكشف الموضوعات",
    search: "ابحث عن",
    find: "البحث عن موضوعات",
    loading: "جارٍ البحث…",
    error: "تعذّر تحميل الموضوعات.",
    none: "لا توجد موضوعات لهذه الطبعة.",
    personal: "وسومك",
    saved: "موضوعات محفوظة",
    embedded: "بيانات الملف",
    catalogue: "بيانات الطبعة",
    more: "عرض جميع الموضوعات",
    less: "عرض أقل",
    retry: "إعادة المحاولة",
  },
};

export function EditionTopics({
  book,
  entry,
  language,
  onSearch,
}: {
  book: Book;
  entry?: ShelfEntry;
  language: Language;
  onSearch: (query: string) => void;
}) {
  const t = labels[language];
  const own = entry?.tagsMode === "custom";
  const [expanded, setExpanded] = useState(false);
  const [lookup, setLookup] =
    useState<Awaited<ReturnType<typeof lookupTags>>>();
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const pending = useRef<AbortController | null>(null);
  const identity = tagIdentity(book);
  useEffect(() => {
    setLookup(undefined);
    setStatus("idle");
    return () => pending.current?.abort();
  }, [identity]);
  const local = useMemo(() => sourceTags(book), [book]);
  const tags = own
    ? entry.tags || []
    : lookup
      ? meaningfulTags([...lookup.tags, ...local, ...(entry?.tags || [])])
      : entry?.tags?.length
        ? entry.tags
        : local;
  const sources = own
    ? []
    : tagSourcesFor(lookup?.sources || entry?.tagSources, tags);
  const label = (tag: string) => (own ? tag : genreLabel(tag, language));
  const edition = own ? [] : tags.filter((tag) => local.includes(tag));
  const remaining = tags.filter(
    (tag) =>
      !edition.includes(tag) && !sources.some((s) => s.tags.includes(tag)),
  );
  const credits = [];
  if (edition.length)
    credits.push({
      name:
        book.source === "local"
          ? t.embedded
          : Object.hasOwn(sourceNames, book.source)
            ? sourceNames[book.source]
            : t.catalogue,
      tags: edition.map(label),
    });
  if (remaining.length)
    credits.push({
      name: own ? t.personal : entry ? t.saved : t.catalogue,
      tags: remaining.map(label),
    });

  if (own && !tags.length) return null;
  // Viewing a catalogue card should not send its title or author off-device.
  const find = async () => {
    const controller = new AbortController();
    pending.current?.abort();
    pending.current = controller;
    setStatus("loading");
    try {
      const result = await lookupTags(book, controller.signal);
      if (controller.signal.aborted) return;
      setLookup(result);
      setStatus(result.partial && !result.tags.length ? "error" : "idle");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  };
  const queryLanguage = ["en", "fr", "ar"].includes(book.language)
    ? book.language
    : language;
  const visible = expanded ? tags : tags.slice(0, 4);
  return (
    <section className="edition-topics" aria-label={t.title}>
      {tags.length > 0 ? (
        <>
          <h3>{t.title}</h3>
          <div className="edition-topic-options">
            {visible.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-label={t.search + " " + label(tag)}
                onClick={() =>
                  onSearch(own ? tag : genreLabel(tag, queryLanguage))
                }
              >
                <bdi>{label(tag)}</bdi>
              </button>
            ))}
            {tags.length > 4 && (
              <button
                className="topic-toggle"
                type="button"
                aria-expanded={expanded}
                aria-label={expanded ? t.less : t.more}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? t.less
                  : "+" + (tags.length - 4).toLocaleString(language)}
              </button>
            )}
          </div>
          <TopicSources
            language={language}
            sources={sources}
            credits={credits}
          />
        </>
      ) : (
        <>
          {status === "error" && <span role="status">{t.error}</span>}
          {lookup && !lookup.tags.length && status === "idle" ? (
            <span role="status">{t.none}</span>
          ) : (
            <button
              type="button"
              className="find-topics"
              disabled={status === "loading"}
              onClick={find}
            >
              <MagnifyingGlass aria-hidden size={16} />
              {status === "loading"
                ? t.loading
                : status === "error"
                  ? t.retry
                  : t.find}
            </button>
          )}
        </>
      )}
    </section>
  );
}
