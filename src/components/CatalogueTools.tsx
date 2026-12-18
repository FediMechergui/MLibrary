import { useMemo, useState, useRef, useEffect, useId } from "react";
import {
  Detective,
  MagicWand,
  Heart,
  Buildings,
  Fingerprint,
  Eye,
  MoonStars,
  Planet,
  Flag,
  Drop,
  Feather,
  Compass,
  Brain,
  Scroll,
  Atom,
  Lightbulb,
  CaretDown,
  ArrowRight,
  Books,
  ListBullets,
  MagnifyingGlass,
  SquaresFour,
  Tag,
  User,
  X,
} from "@phosphor-icons/react";
import type { Book, Language } from "../types";
import { translator } from "../lib/i18n";
import { experienceText } from "../lib/experience-i18n";
import { bookTaxonomy, normalizeSubject } from "../../shared/book-taxonomy.mjs";
import { displayAuthor } from "../lib/citations";

const copy = {
  en: {
    availability:
      "Available languages are listed for the work. Covers and reading access vary by edition.",
    trending: "Trending today",
    source: "On Open Library",
    offline: "Saved selection",
    filter: "Refine these results",
    format: "All formats",
    year: "Any year",
    sort: "Sort results",
    relevance: "Relevance",
    recent: "Newest first",
    oldest: "Oldest first",
    reset: "Clear filters",
    more: "More like this",
    none: "No matching editions in these results",
    suggestions: "Search suggestions",
    count: "editions",
    access: "Access",
    read: "Read now",
    all: "All access",
    topics: "Explore by topic",
    clear: "Clear search",
    search: "Search for",
    discovery: "Explore",
    open: "Open Library daily chart",
  },
  fr: {
    availability:
      "Langues recensées pour cette œuvre. La couverture et l’accès au texte dépendent de l’édition.",
    trending: "Tendances du jour",
    source: "Sur Open Library",
    offline: "Sélection enregistrée",
    filter: "Affiner ces résultats",
    format: "Tous les formats",
    year: "Toute année",
    sort: "Trier les résultats",
    relevance: "Pertinence",
    recent: "Plus récents",
    oldest: "Plus anciens",
    reset: "Effacer les filtres",
    more: "Titres similaires",
    none: "Aucune édition correspondante dans ces résultats",
    suggestions: "Suggestions de recherche",
    count: "éditions",
    access: "Accès",
    read: "Lire maintenant",
    all: "Tout accès",
    topics: "Explorer par thème",
    clear: "Effacer la recherche",
    search: "Rechercher",
    discovery: "Explorer",
    open: "Classement quotidien Open Library",
  },
  ar: {
    availability:
      "هذه لغات العمل المسجّلة. يختلف الغلاف وإتاحة القراءة حسب الطبعة.",
    trending: "الرائج اليوم",
    source: "على Open Library",
    offline: "قائمة محفوظة",
    filter: "تصفية هذه النتائج",
    format: "كل الصيغ",
    year: "كل السنوات",
    sort: "ترتيب النتائج",
    relevance: "الأكثر صلة",
    recent: "الأحدث أولاً",
    oldest: "الأقدم أولاً",
    reset: "مسح الفلاتر",
    more: "كتب مشابهة",
    none: "لا توجد طبعات مطابقة ضمن هذه النتائج",
    suggestions: "اقتراحات البحث",
    count: "طبعات",
    access: "الإتاحة",
    read: "اقرأ الآن",
    all: "كل الخيارات",
    topics: "استكشف حسب الموضوع",
    clear: "مسح البحث",
    search: "البحث عن",
    discovery: "استكشف",
    open: "الترتيب اليومي على Open Library",
  },
};
export const catalogueText = (lang: Language) => copy[lang];
export const initialFilters = {
  format: "",
  year: "",
  sort: "relevance",
  access: "",
};
export type Filters = typeof initialFilters;
export const isFiltered = (f: Filters) => !!(f.format || f.year || f.access);
const formats = (b: Book) => b.formats.map((f) => f.toUpperCase());
export function refineBooks(books: Book[], f: Filters) {
  if (!isFiltered(f) && f.sort === "relevance") return books;
  const results: Book[] = [];
  for (const b of books) {
    // Conditions must match a single edition. Do not attribute a sibling's
    // file format to the selected source.
    const matches = [b, ...(b.alternatives || [])].filter(
      (e) =>
        (!f.format || formats(e).includes(f.format)) &&
        (!f.year || String(e.year) === f.year) &&
        (!f.access || e.access === f.access),
    );
    if (!matches.length) continue;
    const [{ alternatives: _, ...main }, ...others] = matches;
    results.push(others.length ? { ...main, alternatives: others } : main);
  }
  if (f.sort !== "relevance")
    results.sort((a, b) => {
      if (!a.year || !b.year) return Number(!!b.year) - Number(!!a.year);
      return f.sort === "recent" ? b.year - a.year : a.year - b.year;
    });
  return results;
}

export function ResultTools({
  books,
  language,
  filters,
  onChange,
  list,
  onList,
}: {
  books: Book[];
  language: Language;
  filters: Filters;
  onChange: (f: Filters) => void;
  list: boolean;
  onList: (value: boolean) => void;
}) {
  const c = copy[language],
    t = experienceText(language);
  const { fileTypes, years } = useMemo(() => {
    const records = books.flatMap((b) => [b, ...(b.alternatives || [])]);
    return {
      fileTypes: [...new Set(records.flatMap(formats))].sort(),
      years: [
        ...new Set(records.flatMap((b) => (b.year ? [b.year] : []))),
      ].sort((a, b) => b - a),
    };
  }, [books]);
  return (
    <div className="catalogue-tools" role="group" aria-label={c.filter}>
      <div className="tools-top">
        <span>{c.filter}</span>
        {isFiltered(filters) && (
          <button
            className="clear-refinements"
            onClick={() => onChange(initialFilters)}
          >
            {c.reset}
          </button>
        )}
        <div className="results-layout">
          <button
            title={t.list}
            aria-label={t.list}
            aria-pressed={list}
            onClick={() => onList(true)}
          >
            <ListBullets size={19} />
          </button>
          <button
            title={t.grid}
            aria-label={t.grid}
            aria-pressed={!list}
            onClick={() => onList(false)}
          >
            <SquaresFour size={19} />
          </button>
        </div>
      </div>
      <div className="result-selects">
        <select
          aria-label={c.format}
          value={filters.format}
          onChange={(e) => onChange({ ...filters, format: e.target.value })}
        >
          <option value="">{c.format}</option>
          {fileTypes.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        {years.length > 0 && (
          <select
            aria-label={c.year}
            value={filters.year}
            onChange={(e) => onChange({ ...filters, year: e.target.value })}
          >
            <option value="">{c.year}</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        )}
        <select
          aria-label={c.sort}
          value={filters.sort}
          onChange={(e) => onChange({ ...filters, sort: e.target.value })}
        >
          <option value="relevance">{c.relevance}</option>
          <option value="recent">{c.recent}</option>
          <option value="oldest">{c.oldest}</option>
        </select>
        <button
          className="instant-only"
          aria-pressed={!!filters.access}
          onClick={() =>
            onChange({ ...filters, access: filters.access ? "" : "read" })
          }
        >
          <Books size={16} />
          {c.read}
        </button>
      </div>
    </div>
  );
}

export function CatalogueSearch({
  language,
  books,
  submitted,
  onSearch,
}: {
  language: Language;
  books: Book[];
  submitted: string;
  onSearch: (term: string) => void;
}) {
  const [draft, setDraft] = useState(submitted),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null),
    id = useId();
  const t = translator(language),
    c = copy[language];
  useEffect(() => {
    setDraft(submitted);
    setOpen(false);
    setActive(-1);
  }, [submitted]);
  const candidates = useMemo(() => {
    const seen = new Set<string>();
    const names: {
      text: string;
      key: string;
      kind: "title" | "author" | "subject";
    }[] = [];
    function add(text: string, kind: (typeof names)[number]["kind"]) {
      const key = normalizeSubject(text);
      if (key && !seen.has(key)) {
        seen.add(key);
        names.push({ text, key, kind });
      }
    }
    for (const b of books) {
      add(b.title, "title");
      if (b.authors[0]) add(displayAuthor(b.authors[0]), "author");
    }
    for (const genre of bookTaxonomy) add(genre.labels[language], "subject");
    return names;
  }, [books, language]);
  const value = normalizeSubject(draft);
  const choices =
    open && value.length >= 2
      ? candidates
          .filter((n) => n.key !== value && n.key.includes(value))
          .sort(
            (a, b) =>
              Number(b.key.startsWith(value)) - Number(a.key.startsWith(value)),
          )
          .slice(0, 5)
      : [];
  function go(term: string) {
    setOpen(false);
    setActive(-1);
    setDraft(term);
    onSearch(term.trim());
    input.current?.blur();
  }
  return (
    <form
      className="header-search"
      onSubmit={(e) => {
        e.preventDefault();
        go(choices[active]?.text ?? draft);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <MagnifyingGlass size={20} />
      <input
        ref={input}
        value={draft}
        dir="auto"
        aria-autocomplete="list"
        aria-controls={choices.length ? id : undefined}
        aria-activedescendant={choices[active] ? id + "-" + active : undefined}
        autoComplete="off"
        enterKeyHint="search"
        placeholder={t("search")}
        aria-label={t("searchLabel")}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setDraft(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            setOpen(false);
            setActive(-1);
          }
          if (choices.length && ["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            setActive(
              (i) =>
                (i +
                  (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) +
                  choices.length) %
                choices.length,
            );
          }
        }}
      />
      {draft && (
        <button
          type="button"
          className="icon-button"
          aria-label={t("close")}
          title={c.clear}
          onClick={() => go("")}
        >
          <X size={16} />
        </button>
      )}
      <button
        className="search-submit"
        type="submit"
        aria-label={t("searchLabel")}
      >
        <ArrowRight size={17} />
      </button>
      {!!choices.length && (
        <div
          id={id}
          role="listbox"
          aria-label={c.suggestions}
          className="quick-matches"
        >
          {choices.map(({ text, kind }, index) => {
            const Icon =
              kind === "subject" ? Tag : kind === "author" ? User : Books;
            return (
              <button
                key={text}
                role="option"
                type="button"
                id={id + "-" + index}
                aria-selected={active === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(text)}
              >
                <Icon size={17} />
                <bdi>{text}</bdi>
                <ArrowRight size={15} />
              </button>
            );
          })}
        </div>
      )}
    </form>
  );
}

const subjects = [
  ["Mystery", Detective],
  ["Fantasy", MagicWand],
  ["Romance", Heart],
  ["History", Buildings],
  ["Crime", Fingerprint],
  ["Thriller", Eye],
  ["Dark romance", MoonStars],
  ["Science fiction", Planet],
  ["Revolution", Flag],
  ["Vampires", Drop],
  ["Biography", User],
  ["Poetry", Feather],
  ["Adventure", Compass],
  ["Psychology", Brain],
  ["Mythology", Scroll],
  ["Science", Atom],
  ["Philosophy", Lightbulb],
  ["Classics", Books],
] as const;
export function TopicShelf({
  language,
  onSearch,
}: {
  language: Language;
  onSearch: (topic: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = expanded
    ? { en: "Show less", fr: "Réduire", ar: "عرض أقل" }
    : { en: "All topics", fr: "Tous les thèmes", ar: "كل المواضيع" };
  const available = expanded
    ? [...bookTaxonomy].sort((a, b) =>
        a.labels[language].localeCompare(b.labels[language], language),
      )
    : subjects.flatMap(([s]) => bookTaxonomy.filter((g) => g.label === s));
  return (
    <section className="topic-shelf" aria-label={copy[language].topics}>
      <div className="section-heading">
        <h2>{copy[language].topics}</h2>
        <button
          className="text-button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {label[language]}
          <CaretDown size={14} />
        </button>
      </div>
      <div className={expanded ? "topic-track all-topics" : "topic-track"}>
        {available.map((g) => {
          const Icon = subjects.find(([s]) => s === g.label)?.[1] || Tag;
          return (
            <button key={g.label} onClick={() => onSearch(g.labels[language])}>
              {!expanded && <Icon size={22} weight="duotone" />}
              {g.labels[language]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
