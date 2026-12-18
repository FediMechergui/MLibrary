import { useRef, useState, useEffect } from "react";
import type { Book, Language } from "../types";
import { normalizeTags } from "../lib/annotations";
import { lookupTags, sourceTags } from "../lib/book-tags";
import {
  bookTaxonomy,
  genreLabel,
  normalizeSubject,
  type TagSource,
} from "../../shared/book-taxonomy.mjs";
import { TopicSources } from "./TopicSources";
const labels = {
  en: {
    title: "Tags & genres",
    hint: "Separate tags with commas. Add or remove any suggestion.",
    find: "Find tags & genres",
    loading: "Finding tags…",
    empty: "No matching tags found. Add your own.",
    error: "Metadata is unavailable. You can still add your own tags.",
  },
  fr: {
    title: "Étiquettes et genres",
    hint: "Séparez les étiquettes par des virgules. Les suggestions proviennent des métadonnées et restent modifiables.",
    find: "Trouver des étiquettes et genres",
    loading: "Recherche…",
    empty: "Aucune étiquette correspondante. Ajoutez les vôtres.",
    error: "Métadonnées indisponibles. Vous pouvez ajouter vos étiquettes.",
  },
  ar: {
    title: "الوسوم والأنواع",
    hint: "افصل الوسوم بفواصل. تأتي الاقتراحات من بيانات الكتاب ويمكنك تعديلها أو حذفها.",
    find: "البحث عن وسوم وأنواع",
    loading: "جارٍ البحث…",
    empty: "لا توجد وسوم مطابقة. أضف وسومك.",
    error: "البيانات غير متاحة. يمكنك إضافة وسومك.",
  },
};
export function TagPicker({
  book,
  language,
  value,
  onChange,
}: {
  book: Book;
  language: Language;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = labels[language],
    [suggestions, setSuggestions] = useState(() => sourceTags(book)),
    [sources, setSources] = useState<TagSource[]>([]),
    [status, setStatus] = useState("idle");
  const request = useRef<AbortController | null>(null);
  const [browse, setBrowse] = useState(false),
    [query, setQuery] = useState("");
  const browseLabels = {
    en: [
      "Browse genres & themes",
      "Search genres, themes or tropes",
      "Metadata suggestions",
    ],
    fr: [
      "Explorer les genres et thèmes",
      "Rechercher un genre, thème ou trope",
      "Suggestions des métadonnées",
    ],
    ar: [
      "تصفح الأنواع والموضوعات",
      "ابحث عن نوع أو موضوع أو نمط",
      "اقتراحات بيانات الكتاب",
    ],
  }[language];
  const toggle = (tag: string) =>
    onChange(
      (selected.includes(tag)
        ? selected.filter((s) => s !== tag)
        : normalizeTags([...selected, tag].join(", "))
      ).join(", "),
    );
  useEffect(() => () => request.current?.abort(), []);
  const selected = normalizeTags(value);
  const searchTerm = normalizeSubject(query);
  return (
    <fieldset className="tag-picker">
      <legend>{t.title}</legend>
      <small>{t.hint}</small>
      <input
        aria-label={t.title}
        name="bookTags"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={500}
        dir="auto"
      />
      <div className="tag-suggestions">
        {suggestions.map((tag) => (
          <button
            type="button"
            className="chip"
            key={tag}
            aria-pressed={selected.includes(tag)}
            onClick={() => toggle(tag)}
          >
            {genreLabel(tag, language)}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="text-button"
        aria-expanded={browse}
        onClick={() => setBrowse(!browse)}
      >
        {browseLabels[0]} · {bookTaxonomy.length}
      </button>
      {browse && (
        <div className="genre-browser">
          <input
            type="search"
            aria-label={browseLabels[1]}
            placeholder={browseLabels[1]}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="genre-browser-options">
            {bookTaxonomy
              .filter(
                (g) =>
                  !searchTerm || g.aliases.some((a) => a.includes(searchTerm)),
              )
              .map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="chip"
                  aria-pressed={selected.includes(g.label)}
                  onClick={() => toggle(g.label)}
                >
                  {g.labels[language]}
                </button>
              ))}
          </div>
        </div>
      )}
      <button
        type="button"
        className="button secondary"
        disabled={status === "loading"}
        onClick={async (e) => {
          const data = e.currentTarget.form
            ? new FormData(e.currentTarget.form)
            : null;
          const title = String(data?.get("title") ?? book.title).trim(),
            authors = String(data?.get("author") ?? book.authors.join("; "))
              .split(/[;؛]/)
              .map((s) => s.trim())
              .filter(Boolean);
          const identityChanged =
            title !== book.title ||
            authors.join(";") !== book.authors.join(";");
          request.current?.abort();
          const controller = new AbortController();
          request.current = controller;
          setSources([]);
          setSuggestions(sourceTags(book));
          setStatus("loading");
          try {
            const result = await lookupTags(
              {
                ...book,
                title,
                authors,
                language: String(data?.get("language") || book.language),
                ...(identityChanged ? { source: "local", isbn: [] } : {}),
              },
              controller.signal,
            );
            if (controller.signal.aborted) return;
            setSuggestions(result.tags);
            setSources(result.sources);
            setStatus(result.tags.length ? "done" : "empty");
          } catch {
            if (!controller.signal.aborted) setStatus("error");
          }
        }}
      >
        {status === "loading" ? t.loading : t.find}
      </button>
      {status === "error" && <p role="alert">{t.error}</p>}
      {status === "empty" && <p role="status">{t.empty}</p>}
      {sources.length > 0 && (
        <TopicSources language={language} sources={sources} />
      )}
    </fieldset>
  );
}
