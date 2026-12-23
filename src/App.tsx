import { groupBooks } from "../shared/catalog-books.mjs";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
  useMemo,
  lazy,
  Suspense,
} from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { useIncomingBooks } from "./components/IncomingBooks";
import {
  Books,
  Compass,
  ChartLineUp,
  GlobeHemisphereWest,
  MagnifyingGlass,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  BookmarkSimple,
  X,
  Plus,
  BookOpen,
  DownloadSimple,
  Check,
  Flame,
  Clock,
  Trophy,
  Sparkle,
  UploadSimple,
  WifiSlash,
  CaretDown,
  CircleNotch,
  Quotes,
  SlidersHorizontal,
} from "@phosphor-icons/react";
import type {
  AppState,
  Book,
  Language,
  ReadingMark,
  SearchResult,
  Source,
} from "./types";
import { translator, languageNames } from "./lib/i18n";
import type { MessageKey } from "./lib/i18n";
import {
  currentStreak,
  importBook,
  localDay,
  newEntry,
  useLibraryState,
} from "./lib/state";
import { deleteOffline } from "./lib/offline-books";
import { librarySaved } from "./lib/device-library";
import {
  API,
  getSources,
  getSyncStatus,
  searchBooks,
  warmReaderManifest,
} from "./lib/api";
import { BookCover } from "./components/BookCover";
import { MyQuotes, ReadingPreferences } from "./components/ReadingNotes";
import { SourcePanel } from "./components/SourceReader";
import { SourceSettings } from "./components/SourceSettings";
import { sourceText } from "./lib/source-i18n";
import { readerText } from "./lib/reader-i18n";
import { normalizeTags } from "./lib/annotations";
import { BookDetailsEditor } from "./components/BookDetailsEditor";
import { updateBookDetails } from "./lib/book-metadata";
import { lockModalScroll } from "./lib/modal-scroll";
import { importErrorMessage } from "./lib/import-error";
import { useAutoTags } from "./lib/use-auto-tags";
import { studioText } from "./lib/studio-i18n";
import {
  openLibrarySource,
  openNativeSource,
  trustedSourceUrl,
} from "./lib/source-view";
import { useLibrarySync } from "./lib/use-library-sync";
import { LibraryBackup } from "./components/LibraryBackup";
import {
  CatalogueSearch,
  TopicShelf,
  ResultTools,
  initialFilters,
  refineBooks,
  isFiltered,
  catalogueText,
} from "./components/CatalogueTools";
import { EditionCitation } from "./components/EditionCitation";
import { EditionTopics } from "./components/EditionTopics";
import { displayAuthor, citationText } from "./lib/citations";
import { RecentEditions } from "./lib/recent-editions";
import { clearCataloguePages } from "./lib/catalogue-cache";
import { clearProofs } from "./lib/verification-cache";
import {
  initialReaderFormat,
  useReadableBooks,
  useNextEditions,
} from "./lib/readability";
import {
  DiscoveryPreview,
  useDiscoveryPreview,
} from "./components/DiscoveryPreview";
import {
  canSearch,
  catalogueBooks,
  isOfflineOnly,
  searchableSources,
  sourceNames,
} from "./lib/catalogue-sources";
import { readingViewsText } from "./lib/reading-views-i18n";
import { ReadingDesk } from "./components/ReadingDesk";
import { experienceText } from "./lib/experience-i18n";
import { clearRequestCache } from "./lib/request-cache";
import { PaletteToggle } from "./components/PaletteToggle";
import { HabitSummary, AchievementGrid } from "./components/ReadingHabits";
import { awardAchievements } from "./lib/reading-habits";
import { resolvedBook } from "./lib/cover-lookup";
import { useAutoCovers } from "./lib/use-auto-covers";
import { comfortText } from "./lib/comfort-i18n";
const Reader = lazy(() => import("./components/Reader"));
type Tab = "discover" | "library" | "quotes" | "journey" | "sources";
const noBooks: Book[] = [];
const genreKeys: MessageKey[] = [
  "allBooks",
  "fiction",
  "philosophy",
  "history",
  "poetry",
  "science",
];
export default function App() {
  const [state, update, migration] = useLibraryState();
  useEffect(() => {
    update((s) => awardAchievements(s));
  }, [state.activity, state.shelf, state.marks, state.achievements, update]);
  const palette =
    state.preferences.palette === "burgundy" ? "burgundy" : "forest";
  const appIcon = palette === "burgundy" ? "/icon-burgundy.svg" : "/icon.svg";
  useLayoutEffect(() => {
    document.documentElement.dataset.palette = palette;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", palette === "burgundy" ? "#f8f5f2" : "#f6f5ef");
    document.querySelector('link[rel="icon"]')?.setAttribute("href", appIcon);
  }, [palette, appIcon]);
  const librarySync = useLibrarySync(state, update);
  const t = translator(state.language);
  const r = readerText(state.language);
  const experience = experienceText(state.language);
  const st = sourceText(state.language);
  const excludedSources = Object.entries(state.sources)
    .filter(([id, p]) => canSearch(id) && p.enabled === false)
    .map(([id]) => id)
    .sort()
    .join(",");
  const [initialMark, setInitialMark] = useState<ReadingMark>();
  const [sourceView, setSourceView] = useState("");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [shelfTag, setShelfTag] = useState("");
  const [tab, setTab] = useState<Tab>("discover");
  const [starters, setStarters] = useState<Book[]>([]);
  const startersAllowed = useMemo(
    () => catalogueBooks(starters, new Set(excludedSources.split(","))),
    [starters, excludedSources],
  );
  const [editions, setEditions] = useState<Book[]>([]);
  const [detail, setDetail] = useState<Book | null>(null);
  const [editingDetails, setEditingDetails] = useState<string | null>(null);
  useEffect(() => {
    if (editingDetails && editingDetails !== detail?.id)
      setEditingDetails(null);
  }, [editingDetails, detail?.id]);
  const [reading, setReading] = useState<{
    book: Book;
    originalSource?: string;
  } | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [compactResults, setCompactResults] = useState(true);
  const cat = catalogueText(state.language);
  const [search, setSearch] = useState("");
  const [bookLanguage, setBookLanguage] = useState("all");
  const [source, setSource] = useState("all");
  const [genre, setGenre] = useState<MessageKey>("allBooks");
  const [candidates, setResult] = useState<SearchResult | null>(null);
  const [requesting, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const earlierPages = useRef<Book[]>(noBooks);
  const [searchAttempt, setSearchAttempt] = useState(0);
  useEffect(() => {
    if (source === "all") {
      setPage(1);
      setResult(null);
    }
  }, [source, excludedSources]);
  const [refresh, setRefresh] = useState(0);
  const [catalogueCleared, setCatalogueCleared] = useState(false);
  const [toast, setToast] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [shelfTab, setShelfTab] = useState("all");
  const [shelfQuery, setShelfQuery] = useState("");
  const [shelfSort, setShelfSort] = useState("recent");
  const [shelfLayout, setShelfLayout] = useState("grid");
  const scrollPositions = useRef<Record<string, number>>({});
  const [sourceList, setSourceList] = useState<Source[]>([]);
  const [sync, setSync] = useState<{
    status: string;
    records: number;
    lastSuccess?: string;
  } | null>(null);
  const [remove, setRemove] = useState<Book | null>(null);
  useAutoCovers(
    state,
    update,
    online && !reading && !editingDetails && !detail && tab !== "quotes",
  );
  useAutoTags(
    state,
    update,
    online && !reading && !editingDetails && tab !== "quotes",
  );
  const input = useRef<HTMLInputElement>(null);
  const importController = useRef<AbortController | null>(null);
  const [importing, setImporting] = useState("");
  useEffect(() => () => importController.current?.abort(), []);
  const notify = useCallback((text: string) => setToast(text), []);
  const adoptIncoming = useCallback(
    (book: Book) => {
      flushSync(() => {
        update((s) => ({
          ...s,
          shelf: {
            ...s.shelf,
            [book.id]: {
              ...(s.shelf[book.id] || newEntry(book)),
              offline: true,
              status:
                s.shelf[book.id]?.status === "finished"
                  ? "finished"
                  : "reading",
            },
          },
        }));
        setSourceView("");
        setDetail(null);
        setInitialMark(undefined);
        setReading({ book });
      });
    },
    [update],
  );
  const incomingBooks = useIncomingBooks(state.language, adoptIncoming);
  const isBrowse =
    !search &&
    bookLanguage === "all" &&
    source === "all" &&
    genre === "allBooks";
  // Updating a reading position should not restart discovery or pending source checks.
  const offlineIds = useMemo(
    () =>
      JSON.stringify(
        Object.values(state.shelf)
          .filter((e) => e.offline)
          .map((e) => e.book.id),
      ),
    [state.shelf],
  );
  const offline = useMemo(
    () => new Set<string>(JSON.parse(offlineIds)),
    [offlineIds],
  );
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const changed = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  const saveData = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection?.saveData;
  const foreground =
    visible && tab === "discover" && !reading && !detail && !editingDetails;
  const background = visible && !saveData ? 1 : 0;
  const readability = {
    sources: state.sources,
    offline,
    excluded: excludedSources,
    online,
    active: !catalogueCleared,
    refresh,
  };
  const [limit, setLimit] = useState(24);
  const [starterLimit, setStarterLimit] = useState(8);
  const pool = isBrowse ? startersAllowed : candidates?.books || noBooks;
  const shown = isBrowse ? starterLimit : limit;
  const hasUnchecked = pool.length > shown;
  const batch = useMemo(() => pool.slice(0, shown), [pool, shown]);
  const ready = useReadableBooks(
    batch,
    readability,
    foreground ? (isBrowse ? 2 : 5) : background,
  );
  const reserved = useMemo(
    () => startersAllowed.slice(0, starterLimit),
    [startersAllowed, starterLimit],
  );
  // Keep the home queues mounted while browsing a result, using the reader or switching tabs.
  const home = useDiscoveryPreview(
    state.language,
    state.sources,
    reserved,
    readability,
    foreground && isBrowse ? 2 : background,
  );
  useEffect(() => {
    if (
      !detail ||
      tab !== "discover" ||
      detail.access !== "read" ||
      !online ||
      !visible ||
      offline.has(detail.id) ||
      reading ||
      editingDetails ||
      saveData
    )
      return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void warmReaderManifest(detail, {
        format: initialReaderFormat(
          detail,
          state.sources[detail.source]?.format || "auto",
          excludedSources,
        ),
        exclude: excludedSources,
        signal: controller.signal,
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      // Give the reader a chance to join an in-flight metadata request on open.
      window.setTimeout(() => controller.abort(), 500);
    };
  }, [
    detail,
    tab,
    online,
    visible,
    offline,
    reading,
    editingDetails,
    saveData,
    state.sources,
    excludedSources,
  ]);
  const [recent] = useState(() => new RecentEditions());
  useEffect(() => {
    if (!catalogueCleared) {
      recent.add(ready.books);
      recent.add(home.ready.books);
    }
  }, [recent, ready.books, home.ready.books, catalogueCleared]);
  const featured = isBrowse ? ready.books : noBooks;
  const result = useMemo(
    () =>
      candidates && !isBrowse ? { ...candidates, books: ready.books } : null,
    [candidates, isBrowse, ready.books],
  );
  const loading =
    requesting || ready.busy || (!isBrowse && !candidates && !error);
  useNextEditions(
    pool,
    shown,
    readability,
    foreground && !loading && !saveData && hasUnchecked,
  );
  useEffect(() => {
    if (
      !isBrowse &&
      foreground &&
      !loading &&
      online &&
      !ready.books.length &&
      hasUnchecked &&
      limit < 72
    )
      setLimit((n) => n + 24);
  }, [
    isBrowse,
    foreground,
    loading,
    online,
    ready.books.length,
    hasUnchecked,
    limit,
  ]);
  const goTab = (next: Tab) => {
    if (next === tab) return;
    if (next === "discover") setCatalogueCleared(false);
    scrollPositions.current[tab] = window.scrollY;
    setTab(next);
  };
  useLayoutEffect(() => {
    if (!reading)
      window.scrollTo({
        top: scrollPositions.current[tab] || 0,
        behavior: "instant",
      });
  }, [tab, reading]);

  useEffect(() => {
    document.documentElement.lang = state.language;
    document.documentElement.dir = state.language === "ar" ? "rtl" : "ltr";
  }, [state.language]);
  useEffect(() => {
    fetch("/data/featured.json")
      .then((r) => {
        if (!r.ok) throw new Error("Starter collection unavailable");
        return r.json();
      })
      .then((data) => {
        if (!Array.isArray(data.books))
          throw new Error("Invalid starter collection");
        setStarters(data.books);
      })
      .catch(() =>
        setError(
          "The starter collection could not load. Check your connection and retry.",
        ),
      );
  }, [refresh]);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    const storage = () => notify(t("storageError"));
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    window.addEventListener("mlibrary-storage-error", storage);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
      window.removeEventListener("mlibrary-storage-error", storage);
    };
  }, [state.language, notify]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (catalogueCleared || (isBrowse && page === 1)) {
      setResult(null);
      setError("");
      setLoading(false);
      return;
    }
    if (page === 1) earlierPages.current = noBooks;
    const previous = earlierPages.current;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    // Local matches pass through the same readability checks as server cards.
    const quick =
      page === 1
        ? recent.match(search, bookLanguage, source, excludedSources)
        : [];
    if (quick.length)
      setResult({
        books: quick,
        page,
        errors: [],
        sources: [],
        hasMore: false,
        updatedAt: new Date().toISOString(),
      });
    const receive = (data: SearchResult) => {
      if (controller.signal.aborted) return;
      // A refreshed page replaces its cached snapshot without dropping earlier pages.
      setResult(
        page === 1
          ? data
          : {
              ...data,
              books: groupBooks([...previous, ...data.books]),
            },
      );
    };
    void searchBooks(
      {
        q: search || (genre === "allBooks" ? "" : genre),
        language: bookLanguage,
        source,
        page,
        ...(source === "all" && excludedSources
          ? { exclude: excludedSources }
          : {}),
      },
      controller.signal,
      (data) =>
        receive(
          quick.length
            ? { ...data, books: groupBooks([...data.books, ...quick]) }
            : data,
        ),
    )
      .then(receive)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [
    search,
    bookLanguage,
    source,
    genre,
    page,
    refresh,
    searchAttempt,
    recent,
    catalogueCleared,
    isBrowse,
    excludedSources,
  ]);
  useEffect(() => {
    if (tab !== "sources") return;
    let active = true;
    setError("");
    getSources()
      .then((data) => active && setSourceList(data.sources))
      .catch((e) => active && setError(e.message));
    getSyncStatus()
      .then((data) => active && setSync(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, refresh]);
  useEffect(() => {
    if (!window.Capacitor?.isNativePlatform()) return;
    let removeListener: (() => void) | undefined;
    import("@capacitor/app").then(async ({ App }) => {
      const listener = await App.addListener("backButton", () => {
        const modalClose = document.querySelector<HTMLButtonElement>(
          "[data-reader-overlay] [data-modal-close]",
        );
        if (modalClose) {
          modalClose.click();
          return;
        }
        if (sourceView) setSourceView("");
        else if (preferencesOpen) setPreferencesOpen(false);
        else if (reading) setReading(null);
        else if (detail) setDetail(null);
        else if (tab !== "discover") {
          setCatalogueCleared(false);
          setTab("discover");
        } else App.minimizeApp();
      });
      removeListener = () => listener.remove();
    });
    return () => removeListener?.();
  }, [reading, detail, tab, sourceView, preferencesOpen]);

  const autoCovers =
    online &&
    !reading &&
    !editingDetails &&
    !importing &&
    tab !== "quotes" &&
    state.preferences.autoCovers !== false;
  const coverCredit =
    detail?.coverSource && trustedSourceUrl(detail.coverSource);
  const checkPublicCopy =
    detail?.source === "openlibrary" &&
    detail.access !== "read" &&
    !state.shelf[detail.id]?.offline &&
    !state.shelf[detail.id]?.progress;
  const saveBook = async (book: Book) => {
    if (autoCovers) book = resolvedBook(book);
    update((s) =>
      s.shelf[book.id]
        ? s
        : { ...s, shelf: { ...s.shelf, [book.id]: newEntry(book) } },
    );
    if (await librarySaved()) notify(t("savedToast"));
  };
  const openBook = (book: Book, mark?: ReadingMark) => {
    if (autoCovers) book = resolvedBook(book);
    scrollPositions.current[tab] = window.scrollY;
    // The reader adds only the copy that actually opens to Reading.
    setDetail(null);
    setInitialMark(mark);
    setReading({ book });
  };
  const openAlternative = useCallback(
    (edition: Book, originalSource: string) => {
      setInitialMark(undefined);
      setReading({ book: edition, originalSource });
      notify(
        `${readerText(state.language)("openingEdition")} ${sourceNames[edition.source]}`,
      );
    },
    [notify, state.language],
  );
  const changeFilter = (fn: () => void) => {
    fn();
    setFilters(initialFilters);
    setLimit(24);
    setSearchAttempt((attempt) => attempt + 1);
    setPage(1);
    setResult(null);
  };
  const browseSource = (provider: string) => {
    const language = state.sources[provider]?.language || "all";
    changeFilter(() => {
      setSource(provider);
      setBookLanguage(language);
    });
  };
  const findEdition = (book: Book) => {
    const fallback = state.sources[book.source]?.fallback;
    const title = book.title.trim().slice(0, 160);
    setReading(null);
    setDetail(null);
    changeFilter(() => {
      setSearch(title);
      setBookLanguage(
        ["en", "fr", "ar"].includes(book.language) ? book.language : "all",
      );
      setSource(
        fallback &&
          canSearch(fallback) &&
          state.sources[fallback]?.enabled !== false
          ? fallback
          : "all",
      );
      setGenre("allBooks");
    });
    goTab("discover");
  };
  const submitSearch = (term: string) => {
    changeFilter(() => {
      setSearch(term.trim());
      setGenre("allBooks");
    });
    goTab("discover");
  };
  const searchTopic = (topic: string) => {
    setDetail(null);
    setEditingDetails(null);
    setBookLanguage("all");
    setSource("all");
    submitSearch(topic);
  };
  useLayoutEffect(() => {
    if (searchAttempt) window.scrollTo({ top: 0, behavior: "instant" });
  }, [searchAttempt]);
  const handleImport = async (file?: File, read = false) => {
    if (!file) return;
    if (importController.current) return;
    const controller = new AbortController();
    importController.current = controller;
    setImporting(file.name);
    try {
      const book = await importBook(
        file,
        state.language,
        undefined,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      update((s) => ({
        ...s,
        shelf: {
          ...s.shelf,
          [book.id]: { ...(s.shelf[book.id] || newEntry(book)), offline: true },
        },
      }));
      if (!(await librarySaved())) return;
      notify(t("imported"));
      const imported = state.shelf[book.id]?.book || book;
      if (read) openBook(imported);
      else {
        setEditions([]);
        setDetail(imported);
        setEditingDetails(imported.id);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      notify(
        importErrorMessage(
          error,
          state.language,
          t(
            error instanceof Error && error.message === "MOBI_DRM"
              ? "mobiProtected"
              : "importError",
          ),
        ),
      );
    } finally {
      importController.current = null;
      setImporting("");
      if (input.current) input.current.value = "";
    }
  };
  const deleteBook = async () => {
    if (!remove) return;
    update((s) => {
      const shelf = { ...s.shelf };
      delete shelf[remove.id];
      return { ...s, shelf };
    });
    if (!(await librarySaved())) return;
    try {
      await deleteOffline(remove.id);
    } catch {
      notify(t("storageError"));
    }
    setRemove(null);
    setDetail(null);
  };
  const entries = useMemo(
    () =>
      Object.values(state.shelf).sort(
        (a, b) =>
          (b.progress?.updatedAt || b.addedAt) -
          (a.progress?.updatedAt || a.addedAt),
      ),
    [state.shelf],
  );
  const suggestionBooks = useMemo(
    () => [
      ...entries.filter((e) => e.offline).map((e) => e.book),
      ...featured,
      ...home.ready.books,
      ...(result?.books || []).slice(0, 96),
    ],
    [entries, featured, home.ready.books, result],
  );
  const todayMinutes = Math.floor((state.activity[localDay()] || 0) / 60);
  const recommended = useMemo(() => {
    const purposes: Record<string, string[]> = {
      escape: ["fiction", "adventure", "fantasy"],
      learn: ["science", "history", "biography"],
      reflect: ["poetry", "philosophy"],
      research: ["science", "history", "philosophy"],
    };
    const interests = [
      ...state.preferences.genres.map((v) => v.toLowerCase()),
      ...state.preferences.purposes.flatMap((p) => purposes[p] || []),
    ];
    const score = (book: Book) => {
      const subjects = book.subjects.join(" ").toLowerCase();
      return (
        interests.filter((genre) => subjects.includes(genre)).length * 3 +
        (state.preferences.languages.includes(book.language as Language)
          ? 1
          : 0)
      );
    };
    return featured
      .map((book) => ({ book, score: score(book) }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.book);
  }, [featured, state.preferences]);
  const displayed = useMemo(
    () => refineBooks(result?.books || (isBrowse ? recommended : []), filters),
    [result, isBrowse, recommended, filters],
  );
  const shelf = entries.filter(
    (e) =>
      (!shelfTag || e.tags?.includes(shelfTag)) &&
      (!shelfQuery ||
        `${e.book.title} ${e.book.authors.join(" ")} ${(e.tags || []).join(" ")}`
          .toLocaleLowerCase()
          .includes(shelfQuery.toLocaleLowerCase().trim())) &&
      (shelfTab === "all" ||
        (shelfTab === "offline" ? e.offline : e.status === shelfTab)),
  );

  if (shelfSort !== "recent")
    shelf.sort((a, b) =>
      (shelfSort === "author"
        ? a.book.authors[0] || ""
        : a.book.title
      ).localeCompare(
        shelfSort === "author" ? b.book.authors[0] || "" : b.book.title,
        state.language,
      ),
    );
  const renderCard = (candidate: Book) => {
    const choices = [candidate, ...(candidate.alternatives || [])].map(
      ({ alternatives, ...record }) => {
        const saved = state.shelf[record.id]?.book;
        if (!saved || tab !== "discover") return saved || record;
        return {
          ...record,
          title: saved.title,
          authors: saved.authors,
          cover: saved.cover || record.cover,
        };
      },
    );
    const book =
      choices.find((item) => state.shelf[item.id]?.offline) ||
      choices.find((item) => state.shelf[item.id]) ||
      choices[0];
    const showBook = () => {
      setEditions(choices);
      setDetail(autoCovers ? resolvedBook(book) : book);
    };
    return (
      <article className="book-card" key={book.id}>
        <button
          className="book-open"
          onClick={showBook}
          aria-label={book.title}
        >
          <BookCover
            book={book}
            auto={autoCovers && (!state.shelf[book.id] || !!book.cover)}
          />
          {choices.length > 1 && (
            <span
              className="edition-total"
              title={choices.length + " " + cat.count}
            >
              <Books size={14} />
              {choices.length}
            </span>
          )}
          <span
            className="book-language"
            hidden={book.language === "und" || book.source === "openlibrary"}
          >
            {languageNames[book.language] || book.language}
          </span>
        </button>
        <div className="book-card-info">
          <button className="title-button" onClick={showBook} dir="auto">
            <h3>{book.title}</h3>
          </button>
          <p dir="auto">
            {displayAuthor(book.authors[0]) || t("unknownAuthor")}
          </p>
          <div className="edition-caption">
            {" "}
            {[
              isOfflineOnly(book)
                ? r("archivedEdition")
                : book.source === "local"
                  ? citationText(state.language).local
                  : sourceNames[book.source],
              book.year &&
                (book.source === "openlibrary"
                  ? citationText(state.language).first + " " + book.year
                  : book.year),
              book.formats.join(" / "),
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="book-meta">
            <span>
              {isOfflineOnly(book) ? (
                r("archivedEdition")
              ) : book.access === "read" ? (
                <>
                  <span className="status-dot" />
                  {t("readable")}
                </>
              ) : book.source === "openlibrary" ? (
                book.access === "borrow" ? (
                  t("borrow")
                ) : (
                  citationText(state.language).work
                )
              ) : book.formats.includes("SCAN") ? (
                t("scan")
              ) : (
                sourceNames[book.source] || r("archivedEdition")
              )}
            </span>
            <button
              className={`icon-button save-button ${state.shelf[book.id] ? "is-saved" : ""}`}
              aria-label={state.shelf[book.id] ? t("saved") : t("save")}
              onClick={() =>
                state.shelf[book.id] ? showBook() : saveBook(book)
              }
            >
              <BookmarkSimple
                size={19}
                weight={state.shelf[book.id] ? "fill" : "regular"}
              />
            </button>
          </div>
        </div>
        {state.shelf[book.id]?.progress && (
          <div className="book-progress">
            <i
              style={{ width: `${state.shelf[book.id].progress!.percent}%` }}
            />
          </div>
        )}
      </article>
    );
  };
  if (reading)
    return (
      <>
        {incomingBooks}
        <Suspense
          fallback={
            <div className="full-loading">
              <CircleNotch className="spin" size={30} />
              {t("readerLoading")}
            </div>
          }
        >
          <Reader
            key={reading.book.id}
            book={reading.book}
            originalSource={reading.originalSource}
            editions={editions}
            excludedSources={excludedSources}
            onOpenAlternative={openAlternative}
            initialMark={initialMark}
            onImport={(file) => void handleImport(file, true)}
            onFindEdition={
              tab === "discover" &&
              reading.book.access === "read" &&
              !state.shelf[reading.book.id]
                ? undefined
                : () => findEdition(reading.book)
            }
            state={state}
            update={update}
            onClose={() => setReading(null)}
            notify={notify}
          />
          {toast && (
            <div className="toast" role="status">
              {toast}
            </div>
          )}
        </Suspense>
      </>
    );
  return (
    <div className="app-shell">
      {importing && (
        <div className="import-progress" role="status">
          <CircleNotch size={24} className="spin" />
          <div>
            <strong>{experience.importing}</strong>
            <p>{experience.importCopy}</p>
          </div>
          <button
            className="icon-button"
            aria-label={experience.cancel}
            onClick={() => importController.current?.abort()}
          >
            <X size={18} />
          </button>
        </div>
      )}
      <a className="skip-link" href="#main-content">
        {experience.skip}
      </a>
      {incomingBooks}
      <aside
        className="sidebar"
        inert={
          !!(detail || remove || preferencesOpen || sourceView || incomingBooks)
        }
      >
        <a
          className="brand"
          aria-label="MLibrary"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            goTab("discover");
          }}
        >
          <img src={appIcon} alt="" />
          <span>
            MLibrary<span className="brand-dot">.</span>
          </span>
        </a>
        <p className="sidebar-caption">{t("tagline")}</p>
        <nav aria-label="Main">
          {(
            [
              { key: "discover", Icon: Compass },
              { key: "library", Icon: Books },
              { key: "quotes", Icon: Quotes },
              { key: "journey", Icon: ChartLineUp },
              { key: "sources", Icon: GlobeHemisphereWest },
            ] as const
          ).map(({ key, Icon }) => (
            <button
              key={key}
              className={`nav-item ${tab === key ? "active" : ""}`}
              onClick={() => goTab(key)}
              aria-current={tab === key ? "page" : undefined}
            >
              <Icon size={22} weight={tab === key ? "fill" : "regular"} />
              <span>{key === "quotes" ? r("quotes") : t(key)}</span>
              {key === "library" && entries.length > 0 && (
                <small>{entries.length}</small>
              )}
              {key === "quotes" &&
                Object.values(state.marks).some((m) => m.quoted) && (
                  <small>
                    {Object.values(state.marks).filter((m) => m.quoted).length}
                  </small>
                )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-goal">
            <BookOpen size={26} weight="duotone" />
            <strong>{t("goal")}</strong>
            <p>{t("goalCopy")}</p>
            <div className="goal-track">
              <i
                style={{
                  width: `${Math.min(100, (todayMinutes / state.dailyGoal) * 100)}%`,
                }}
              />
            </div>
            <div className="goal-caption">
              <b>
                {todayMinutes} / {state.dailyGoal} {t("min")}
              </b>
              <span>{t("today")}</span>
            </div>
          </div>
          <span className="device-label">
            <span className="status-dot" />
            {t("localOnly")}
          </span>
        </div>
      </aside>
      <div
        className="main-shell"
        inert={
          !!(detail || remove || preferencesOpen || sourceView || incomingBooks)
        }
      >
        <header className="topbar">
          <span className="breadcrumb">
            <img className="mobile-brand-mark" src={appIcon} alt="MLibrary" />
            <span className="breadcrumb-label">
              {tab === "quotes" ? r("quotes") : t(tab)}
            </span>
          </span>
          <CatalogueSearch
            key={searchAttempt}
            language={state.language}
            books={suggestionBooks}
            submitted={search}
            onSearch={submitSearch}
          />
          <div className="header-actions">
            <PaletteToggle
              value={palette}
              language={state.language}
              onChange={(palette) =>
                update((s) => ({
                  ...s,
                  preferences: { ...s.preferences, palette },
                }))
              }
            />
            <div className="language-select">
              <GlobeHemisphereWest size={19} />
              <select
                aria-label={t("language")}
                value={state.language}
                onChange={(e) =>
                  update((s) => ({
                    ...s,
                    language: e.target.value as Language,
                  }))
                }
              >
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="ar">العربية</option>
              </select>
              <CaretDown size={12} />
            </div>
          </div>
        </header>
        {!online && (
          <div className="connection-banner" role="status">
            <WifiSlash size={18} />
            {t("offlineNotice")}
            <button onClick={() => goTab("library")}>{t("library")}</button>
          </div>
        )}
        <main
          id="main-content"
          key={tab}
          className="screen-content"
          tabIndex={-1}
        >
          {tab === "quotes" && (
            <MyQuotes
              state={state}
              update={update}
              notify={notify}
              onRead={openBook}
            />
          )}
          {tab === "discover" && (
            <>
              {isBrowse && (
                <ReadingDesk
                  autoCovers={autoCovers}
                  language={state.language}
                  entries={entries}
                  featured={featured}
                  sources={state.sources}
                  minutes={todayMinutes}
                  onRead={openBook}
                  onDetails={({ alternatives, ...book }) => {
                    setEditions([book, ...(alternatives || [])]);
                    setDetail(book);
                  }}
                  onImport={() => input.current?.click()}
                  onExplore={() =>
                    document.getElementById("catalogue")?.scrollIntoView({
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    })
                  }
                  onSource={browseSource}
                  onPreferences={() => setPreferencesOpen(true)}
                  onQdl={() => {
                    const url = `https://www.qdl.qa/${state.language === "ar" ? "ar" : "en"}`;
                    if (window.Capacitor?.isNativePlatform())
                      void openNativeSource(url, state.language).catch(() =>
                        setSourceView(url),
                      );
                    else setSourceView(url);
                  }}
                />
              )}
              {isBrowse && (
                <DiscoveryPreview
                  preview={home}
                  topics={
                    <TopicShelf
                      language={state.language}
                      onSearch={searchTopic}
                    />
                  }
                  onSource={setSourceView}
                  language={state.language}
                  renderCard={renderCard}
                  onBrowse={browseSource}
                  featured={featured}
                />
              )}
              {isBrowse && (
                <HabitSummary state={state} onOpen={() => goTab("journey")} />
              )}
              <section id="catalogue" className="catalogue-section">
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">
                      {search ? t("resultsFor") : "MLIBRARY COLLECTION"}
                    </span>
                    <h2>
                      {search
                        ? `“${search}”`
                        : t(isBrowse ? "curated" : "results")}
                    </h2>
                    {isBrowse && (
                      <p>
                        {state.preferences.genres.length ||
                        state.preferences.purposes.length
                          ? r("yourInterests")
                          : t("curatedCopy")}
                      </p>
                    )}
                  </div>
                  <div className="catalogue-filters">
                    <label>
                      <GlobeHemisphereWest size={16} />
                      <select
                        aria-label={t("allLanguages")}
                        value={bookLanguage}
                        onChange={(e) =>
                          changeFilter(() => setBookLanguage(e.target.value))
                        }
                      >
                        <option value="all">{t("allLanguages")}</option>
                        {["en", "fr", "ar"].map((l) => (
                          <option key={l} value={l}>
                            {languageNames[l]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <Books size={16} />
                      <select
                        aria-label={t("allSources")}
                        value={source}
                        onChange={(e) =>
                          changeFilter(() => setSource(e.target.value))
                        }
                      >
                        <option value="all">{t("allSources")}</option>
                        {Object.entries(searchableSources).map(
                          ([key, name]) => (
                            <option key={key} value={key}>
                              {name}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  </div>
                </div>
                <div
                  className="genre-tabs"
                  role="group"
                  aria-label={t("allBooks")}
                >
                  {genreKeys.map((key) => (
                    <button
                      key={key}
                      className={genre === key ? "selected" : ""}
                      onClick={() =>
                        changeFilter(() => {
                          setGenre(key);
                          setSearch("");
                        })
                      }
                    >
                      {t(key)}
                    </button>
                  ))}
                  <span className="results-count">
                    {displayed.length} {t("shown")}
                  </span>
                </div>
                {!isBrowse && result && result.books.length > 0 && (
                  <ResultTools
                    books={result.books}
                    language={state.language}
                    filters={filters}
                    onChange={setFilters}
                    list={compactResults}
                    onList={setCompactResults}
                  />
                )}
                {result?.errors.length ? (
                  <div className="notice" role="status">
                    {t("partial")}{" "}
                    <span>
                      {[
                        ...new Set(
                          result.errors.map((e) => sourceNames[e.source]),
                        ),
                      ].join(", ")}
                    </span>
                    <button
                      className="text-button"
                      onClick={() => goTab("sources")}
                    >
                      {st("searchHelp")}
                    </button>
                  </div>
                ) : null}
                {error && (
                  <div className="notice error" role="alert">
                    {error}
                    <button
                      className="text-button"
                      onClick={() => {
                        clearRequestCache();
                        setRefresh((r) => r + 1);
                      }}
                    >
                      {t("retry")}
                    </button>
                  </div>
                )}
                {loading && !!displayed.length && (
                  <div className="search-progress" role="status">
                    <span />
                    {experience.searching}
                  </div>
                )}
                {loading && !displayed.length ? (
                  <div className="book-grid" aria-label={t("loading")}>
                    {Array.from({ length: 6 }, (_, i) => (
                      <div className="book-skeleton" key={i}>
                        <div />
                        <span />
                        <span />
                      </div>
                    ))}
                  </div>
                ) : displayed.length ? (
                  <div
                    className={
                      !isBrowse && compactResults
                        ? "book-grid result-list"
                        : "book-grid"
                    }
                  >
                    {displayed.map(renderCard)}
                  </div>
                ) : isFiltered(filters) && result?.books.length ? (
                  <p className="filtered-empty" role="status">
                    {cat.none}
                  </p>
                ) : (
                  !error && (
                    <Empty
                      icon={<Books size={38} />}
                      title={t("noResults")}
                      copy={t("noResultsCopy")}
                    />
                  )
                )}
                {(hasUnchecked || isBrowse || result?.hasMore) && (
                  <div className="load-more">
                    <button
                      className="button secondary"
                      disabled={requesting}
                      onClick={() => {
                        if (hasUnchecked) {
                          if (isBrowse) setStarterLimit((n) => n + 12);
                          else setLimit((n) => n + 24);
                        } else if (isBrowse)
                          changeFilter(() => setSource("gutenberg"));
                        else {
                          earlierPages.current = pool;
                          setLimit(pool.length + 24);
                          setPage((p) => p + 1);
                        }
                      }}
                    >
                      {requesting ? (
                        <CircleNotch className="spin" size={18} />
                      ) : (
                        <Plus size={18} />
                      )}{" "}
                      {t(requesting ? "loading" : "loadMore")}
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {tab === "discover" && isBrowse && (
            <section className="qdl-discovery">
              <div>
                <span className="eyebrow">Qatar Digital Library</span>
                <p>{studioText(state.language)("qdlHint")}</p>
                <button
                  className="button secondary"
                  onClick={() => {
                    const url = `https://www.qdl.qa/${state.language === "ar" ? "ar" : "en"}`;
                    if (window.Capacitor?.isNativePlatform())
                      void openNativeSource(url, state.language).catch(() =>
                        setSourceView(url),
                      );
                    else setSourceView(url);
                  }}
                >
                  <GlobeHemisphereWest size={20} />
                  {studioText(state.language)("qdl")}
                </button>
              </div>
              <div className="qdl-selections">
                {[
                  {
                    id: "vdc_100023697729.0x000001",
                    title: "كتاب في سنة الشمس بالإرصاد",
                    author: "Thābit ibn Qurrah · ثابت بن قرّة",
                  },
                  {
                    id: "vdc_100157836372.0x00000c",
                    title: "كتاب العمل بالكرة الفلكية",
                    author: "Qusṭā ibn Lūqā · قسطا بن لوقا",
                  },
                  {
                    id: "vdc_100025475046.0x000001",
                    title:
                      "Three treatises on astrology, astronomy and time-keeping",
                    author: "British Library · Or 7716",
                  },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      const url = `https://www.qdl.qa/en/archive/81055/${item.id}`;
                      if (window.Capacitor?.isNativePlatform())
                        void openNativeSource(url, state.language).catch(() =>
                          setSourceView(url),
                        );
                      else setSourceView(url);
                    }}
                  >
                    <span dir="auto">{item.title}</span>
                    <small dir="auto">{item.author}</small>
                    <ArrowUpRight size={18} />
                  </button>
                ))}
              </div>
            </section>
          )}
          {tab === "library" && (
            <>
              <PageHeading
                eyebrow={t("library")}
                title={experience.libraryTitle}
                copy={experience.libraryCopy}
                action={
                  <button
                    className="button primary"
                    onClick={() => input.current?.click()}
                  >
                    <UploadSimple size={18} />
                    {t("import")}
                  </button>
                }
              />
              {migration && (
                <p role={migration === "failed" ? "alert" : "status"}>
                  {migration === "failed"
                    ? t("migrationError")
                    : `${t("protectingBooks")} · ${migration}`}
                </p>
              )}
              <div className="shelf-cover-setting">
                <label>
                  <input
                    type="checkbox"
                    checked={state.preferences.autoCovers !== false}
                    onChange={(event) =>
                      update((s) => ({
                        ...s,
                        preferences: {
                          ...s.preferences,
                          autoCovers: event.target.checked,
                        },
                      }))
                    }
                  />
                  {comfortText(state.language).covers}
                </label>
                <p>{comfortText(state.language).coverHint}</p>
              </div>
              {!!entries.length && (
                <div className="shelf-tools">
                  <label className="shelf-search">
                    <MagnifyingGlass size={18} />
                    <input
                      type="search"
                      aria-label={experience.shelfSearch}
                      placeholder={experience.shelfSearch}
                      value={shelfQuery}
                      onChange={(e) => setShelfQuery(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label={experience.sort}
                    value={shelfSort}
                    onChange={(e) => setShelfSort(e.target.value)}
                  >
                    <option value="recent">{experience.recent}</option>
                    <option value="title">{experience.titleSort}</option>
                    <option value="author">{experience.authorSort}</option>
                  </select>
                  <div className="shelf-layout">
                    <button
                      aria-label={experience.grid}
                      aria-pressed={shelfLayout === "grid"}
                      onClick={() => setShelfLayout("grid")}
                    >
                      <Books size={20} />
                    </button>
                    <button
                      aria-label={experience.list}
                      aria-pressed={shelfLayout === "list"}
                      onClick={() => setShelfLayout("list")}
                    >
                      <SlidersHorizontal size={20} />
                    </button>
                  </div>
                </div>
              )}
              <div className="genre-tabs library-tabs">
                {(
                  ["all", "want", "reading", "finished", "offline"] as const
                ).map((key) => (
                  <button
                    className={shelfTab === key ? "selected" : ""}
                    key={key}
                    onClick={() => setShelfTab(key)}
                  >
                    {t(key)}
                    {key === "all" && <small>{entries.length}</small>}
                  </button>
                ))}
              </div>
              {entries.some((e) => e.tags?.length) && (
                <div className="tag-filters">
                  <button
                    className={`chip ${!shelfTag ? "active" : ""}`}
                    onClick={() => setShelfTag("")}
                  >
                    {r("anyTag")}
                  </button>
                  {[...new Set(entries.flatMap((e) => e.tags || []))].map(
                    (tag) => (
                      <button
                        key={tag}
                        className={`chip ${shelfTag === tag ? "active" : ""}`}
                        onClick={() => setShelfTag(tag)}
                      >
                        #{tag}
                      </button>
                    ),
                  )}
                </div>
              )}
              {shelf.length ? (
                <div className={`book-grid shelf-${shelfLayout}`}>
                  {shelf.map((e) => renderCard(e.book))}
                </div>
              ) : (
                <Empty
                  icon={<Books size={42} />}
                  title={t("emptyLibrary")}
                  copy={t("emptyLibraryCopy")}
                  action={
                    <button
                      className="button primary"
                      onClick={() => goTab("discover")}
                    >
                      {t("explore")}
                      <ArrowRight size={18} />
                    </button>
                  }
                />
              )}
              <p className="import-note">{t("importHint")}</p>
              <LibraryBackup state={state} update={update} sync={librarySync} />
            </>
          )}
          {tab === "journey" && (
            <>
              <Journey state={state} update={update} />
              <ReadingPreferences state={state} update={update} />
            </>
          )}
          {tab === "sources" && (
            <>
              <PageHeading
                eyebrow={t("sources")}
                title={t("sourceTitle")}
                copy={t("sourceCopy")}
              />
              <div className="source-summary">
                <GlobeHemisphereWest size={28} />
                <p>{t("sourceNote")}</p>
              </div>
              <button
                className="button secondary"
                onClick={async () => {
                  setCatalogueCleared(true);
                  clearRequestCache();
                  try {
                    recent.clear();
                    await Promise.all([clearCataloguePages(), clearProofs()]);
                    notify(t("cacheCleared"));
                  } catch {
                    notify(t("storageError"));
                  }
                }}
              >
                {t("clearCatalogue")}
              </button>
              {error && (
                <div className="notice error">
                  {error}
                  <button
                    onClick={() => {
                      clearRequestCache();
                      setRefresh((r) => r + 1);
                    }}
                  >
                    {t("retry")}
                  </button>
                </div>
              )}
              <SourceSettings
                sources={sourceList}
                state={state}
                update={update}
                onVisit={setSourceView}
                onRead={openBook}
                onImport={(file) => void handleImport(file, true)}
                onSearch={(selectedSource, language) => {
                  changeFilter(() => {
                    setSource(selectedSource);
                    setBookLanguage(language);
                    setSearch("");
                    setGenre("allBooks");
                  });
                  goTab("discover");
                }}
              />
              <div className="sync-panel">
                <div>
                  <h3>{t("sync")}</h3>
                  <p>{t("syncCopy")}</p>
                </div>
                <span>
                  {sync?.status === "ok"
                    ? `${sync.records.toLocaleString()} ${t("synced")}`
                    : t("notSynced")}
                  {sync?.lastSuccess && (
                    <small>
                      {new Date(sync.lastSuccess).toLocaleString(
                        state.language,
                      )}
                    </small>
                  )}
                </span>
              </div>
            </>
          )}
        </main>
        <footer className="site-footer">
          <span>
            MLibrary<span className="brand-dot">.</span>
          </span>
          <p>{t("footer")}</p>
          <a
            href={`${API}/privacy.html`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {state.language === "ar"
              ? "الخصوصية"
              : state.language === "fr"
                ? "Confidentialité"
                : "Privacy"}
          </a>
          <span>EN / FR / AR</span>
        </footer>
      </div>
      <input
        className="visually-hidden"
        type="file"
        ref={input}
        accept=".epub,.pdf,.mobi,.azw3,.txt,.png,.jpg,.jpeg,.webp"
        onChange={(e) => handleImport(e.target.files?.[0])}
      />
      {detail && (
        <Modal onClose={() => setDetail(null)} label={detail.title}>
          <div className="book-detail">
            <div className="detail-cover">
              <BookCover
                book={detail}
                large
                auto={autoCovers && (!state.shelf[detail.id] || !!detail.cover)}
                onResolved={setDetail}
              />
            </div>
            <div className="detail-body">
              <div className="detail-heading">
                <span className="detail-source">
                  {isOfflineOnly(detail)
                    ? r("archivedEdition")
                    : detail.source === "local"
                      ? citationText(state.language).local
                      : sourceNames[detail.source]}
                </span>
                <h2 dir="auto">{detail.title}</h2>
                <p className="detail-author" dir="auto">
                  {detail.authors.map(displayAuthor).join(" · ") ||
                    t("unknownAuthor")}
                </p>
                {(detail.year || detail.publisher) && (
                  <small>
                    {[
                      detail.publisher,
                      detail.year &&
                        (detail.source === "openlibrary"
                          ? citationText(state.language).first +
                            " " +
                            detail.year
                          : detail.year),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </div>
              {editions.length > 1 &&
                editions.some((edition) => edition.id === detail.id) &&
                !editingDetails && (
                  <label className="edition-choice">
                    {
                      {
                        en: "Available editions",
                        fr: "Éditions disponibles",
                        ar: "الطبعات المتاحة",
                      }[state.language]
                    }{" "}
                    · {editions.length}
                    <select
                      value={detail.id}
                      onChange={(event) => {
                        const selected = editions.find(
                          (edition) => edition.id === event.target.value,
                        );
                        if (selected)
                          setDetail(state.shelf[selected.id]?.book || selected);
                      }}
                    >
                      {editions.map((edition, index) => (
                        <option key={edition.id} value={edition.id}>
                          {[
                            sourceNames[edition.source],
                            edition.year,
                            edition.formats.join(" / "),
                            state.shelf[edition.id]?.offline && t("offline"),
                            editions.filter((e) => e.source === edition.source)
                              .length > 1 && "#" + (index + 1),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              <div className="detail-tags">
                {(detail.source === "openlibrary" && detail.languages?.length
                  ? detail.languages
                  : [detail.language]
                ).map((lang) => (
                  <span key={lang}>{languageNames[lang] || lang}</span>
                ))}
                {detail.formats.map((f) => (
                  <span key={f}>{f}</span>
                ))}
              </div>
              {checkPublicCopy && (
                <p id="work-check" className="work-check">
                  {r("checkPublicCopy")}
                </p>
              )}
              <div className="detail-buttons">
                <button
                  className="button primary"
                  aria-describedby={checkPublicCopy ? "work-check" : undefined}
                  onClick={() => openBook(detail)}
                >
                  <BookOpen size={20} />
                  {state.shelf[detail.id]?.progress
                    ? t("resume")
                    : detail.access === "read"
                      ? t("read")
                      : r("readerInside")}
                </button>
                <button
                  className="button secondary"
                  onClick={() =>
                    state.shelf[detail.id]
                      ? setRemove(detail)
                      : saveBook(detail)
                  }
                >
                  <BookmarkSimple
                    size={19}
                    weight={state.shelf[detail.id] ? "fill" : "regular"}
                  />
                  {t(state.shelf[detail.id] ? "saved" : "save")}
                </button>
              </div>
              {!editingDetails &&
                detail.source === "openlibrary" &&
                detail.access !== "read" && (
                  <div className="work-access">
                    <small>
                      {citationText(state.language).work}
                      {detail.editionCount && detail.editionCount > 1
                        ? " · " +
                          detail.editionCount.toLocaleString(state.language) +
                          " " +
                          cat.count
                        : ""}
                    </small>
                    {trustedSourceUrl(detail.sourceUrl) && (
                      <button
                        className="text-button"
                        onClick={() =>
                          openLibrarySource(
                            detail.sourceUrl,
                            state.language,
                            setSourceView,
                          )
                        }
                      >
                        {r(
                          detail.access === "borrow"
                            ? "openLibraryBorrow"
                            : "openLibraryVisit",
                        )}
                        <ArrowUpRight size={16} />
                      </button>
                    )}
                    <button
                      className="text-button"
                      onClick={() => findEdition(detail)}
                    >
                      <MagnifyingGlass size={16} />
                      {r("findEdition")}
                    </button>
                  </div>
                )}
              {!editingDetails && (
                <>
                  <EditionTopics
                    key={detail.id}
                    book={detail}
                    entry={state.shelf[detail.id]}
                    language={state.language}
                    onSearch={searchTopic}
                  />
                  <EditionCitation
                    key={"cite" + detail.id}
                    book={detail}
                    language={state.language}
                  />{" "}
                  <p className="detail-description" dir="auto">
                    {detail.description || t("noDescription")}
                  </p>
                </>
              )}
              <div className="edition-edit">
                {" "}
                <div
                  key={`details-editor-${detail.id}-${editingDetails === detail.id}`}
                >
                  {editingDetails === detail.id ? (
                    <BookDetailsEditor
                      key={detail.id}
                      book={detail}
                      language={state.language}
                      tags={state.shelf[detail.id]?.tags}
                      onCancel={() => setEditingDetails(null)}
                      onSave={async (book, tags) => {
                        update((s) =>
                          updateBookDetails(
                            {
                              ...s,
                              shelf: {
                                ...s.shelf,
                                [book.id]: s.shelf[book.id] || newEntry(book),
                              },
                            },
                            book,
                            tags,
                          ),
                        );
                        if (!(await librarySaved())) return;
                        setDetail(book);
                        setEditingDetails(null);
                        notify(studioText(state.language)("saved"));
                      }}
                    />
                  ) : (
                    <button
                      className="button secondary"
                      onClick={() => setEditingDetails(detail.id)}
                    >
                      {studioText(state.language)("editDetails")}
                    </button>
                  )}
                </div>
                {editingDetails !== detail.id && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      setEditingDetails(detail.id);
                      requestAnimationFrame(() =>
                        requestAnimationFrame(() =>
                          document
                            .querySelector(".book-detail .cover-picker")
                            ?.scrollIntoView({ block: "center" }),
                        ),
                      );
                    }}
                  >
                    {readingViewsText(state.language).covers}
                  </button>
                )}
              </div>
              {!editingDetails && (
                <form
                  className="book-tag-editor"
                  key={detail.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const tags = normalizeTags(
                      String(new FormData(e.currentTarget).get("tags") || ""),
                    );
                    update((s) => ({
                      ...s,
                      shelf: {
                        ...s.shelf,
                        [detail.id]: {
                          ...(s.shelf[detail.id] || newEntry(detail)),
                          tags,
                          tagsMode: "custom",
                          tagSources: undefined,
                        },
                      },
                    }));
                    notify(r("tagSaved"));
                  }}
                >
                  <label htmlFor="book-tags">{r("tagLibrary")}</label>
                  <div>
                    <input
                      id="book-tags"
                      name="tags"
                      maxLength={400}
                      defaultValue={
                        state.shelf[detail.id]?.tags?.join(", ") || ""
                      }
                      placeholder={r("tagPlaceholder")}
                    />
                    <button className="button secondary" type="submit">
                      {r("done")}
                    </button>
                  </div>
                </form>
              )}
              {coverCredit && (
                <button
                  className="text-button cover-credit"
                  onClick={() => setSourceView(coverCredit)}
                >
                  {
                    {
                      en: "Cover source",
                      fr: "Source de la couverture",
                      ar: "مصدر الغلاف",
                    }[state.language]
                  }{" "}
                  ·{" "}
                  {new URL(coverCredit).hostname.endsWith("wikisource.org")
                    ? "Wikisource"
                    : new URL(coverCredit).hostname === "openlibrary.org"
                      ? "Open Library"
                      : new URL(coverCredit).hostname}
                  <ArrowUpRight size={15} />
                </button>
              )}
              <div className="rights-note">
                <strong>{t("rights")}</strong>
                {isOfflineOnly(detail) ? (
                  <>
                    <p>{r("archivedSource")}</p>
                    <button
                      className="text-button"
                      onClick={() => findEdition(detail)}
                    >
                      {r("findEdition")}
                      <MagnifyingGlass size={15} />
                    </button>
                  </>
                ) : (
                  <p>
                    {detail.source === "openlibrary" &&
                    detail.rights === "Availability depends on the edition"
                      ? cat.availability
                      : detail.rights}
                  </p>
                )}
                {!isOfflineOnly(detail) &&
                  detail.source !== "openlibrary" &&
                  trustedSourceUrl(detail.sourceUrl) && (
                    <button
                      className="text-button"
                      onClick={() => setSourceView(detail.sourceUrl)}
                    >
                      {t("original")}
                      <ArrowUpRight size={15} />
                    </button>
                  )}
              </div>
            </div>
          </div>
        </Modal>
      )}
      {remove && (
        <Modal label={t("confirm")} onClose={() => setRemove(null)}>
          <div className="confirm-dialog">
            <h2>{t("confirm")}</h2>
            <p>{t("deleteConfirm")}</p>
            <div className="detail-buttons">
              <button
                className="button secondary"
                onClick={() => setRemove(null)}
              >
                {t("cancel")}
              </button>
              <button className="button primary" onClick={deleteBook}>
                {t("confirm")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {preferencesOpen && (
        <Modal
          label={r("preferences")}
          onClose={() => setPreferencesOpen(false)}
        >
          <ReadingPreferences state={state} update={update} />
        </Modal>
      )}
      {sourceView && (
        <SourcePanel
          url={sourceView}
          language={state.language}
          onClose={() => setSourceView("")}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function Empty({
  icon,
  title,
  copy,
  action,
}: {
  icon: ReactNode;
  title: string;
  copy: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{copy}</p>
      {action}
    </div>
  );
}
function PageHeading({
  eyebrow,
  title,
  copy,
  action,
}: {
  eyebrow: string;
  title: string;
  copy: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
      {action}
    </div>
  );
}
export function Modal({
  children,
  onClose,
  label,
}: {
  children: ReactNode;
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const unlockScroll = lockModalScroll();
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        closeRef.current();
      }
      if (e.key === "Tab") {
        const nodes = ref.current?.querySelectorAll<HTMLElement>(
          'button,a[href],input,select,[tabindex="0"]',
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      unlockScroll();
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      data-reader-overlay
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        ref={ref}
        tabIndex={-1}
      >
        <button
          className="icon-button modal-close"
          data-modal-close
          aria-label="Close"
          onClick={onClose}
        >
          <X size={22} />
        </button>
        {children}
      </div>
    </div>
  );
}

function Journey({
  state,
  update,
}: {
  state: AppState;
  update: (fn: (s: AppState) => AppState) => void;
}) {
  const t = translator(state.language),
    streak = currentStreak(state.activity);
  const seconds = Object.values(state.activity).reduce((sum, n) => sum + n, 0);
  const completed = Object.values(state.shelf).filter(
    (e) => e.status === "finished",
  ).length;
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setDate(day.getDate() - (6 - index));
    return {
      date: day,
      minutes: Math.floor((state.activity[localDay(day)] || 0) / 60),
    };
  });
  return (
    <>
      <PageHeading
        eyebrow={t("journey")}
        title={t("startJourney")}
        copy={t("journeyCopy")}
      />
      <div className="stats-grid">
        <div>
          <Flame size={26} />
          <strong>
            {streak}
            <small>{t("days")}</small>
          </strong>
          <span>{t("streak")}</span>
        </div>
        <div>
          <Books size={26} />
          <strong>{completed}</strong>
          <span>{t("booksFinished")}</span>
        </div>
        <div>
          <Clock size={26} />
          <strong>
            {Math.floor(seconds / 60)}
            <small>{t("min")}</small>
          </strong>
          <span>{t("timeRead")}</span>
        </div>
      </div>
      <div className="activity-panel">
        <div className="section-heading">
          <h2>{t("thisWeek")}</h2>
          <label className="goal-input">
            {t("dailyGoal")}
            <select
              value={state.dailyGoal}
              onChange={(e) =>
                update((s) => ({ ...s, dailyGoal: Number(e.target.value) }))
              }
            >
              {[5, 10, 15, 20, 30, 45, 60].map((n) => (
                <option key={n} value={n}>
                  {n} {t("min")}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="week-chart">
          {days.map(({ date, minutes }) => (
            <div
              className={`day-column ${localDay(date) === localDay() ? "today" : ""}`}
              key={localDay(date)}
            >
              <span>
                {minutes} <small>{t("min")}</small>
              </span>
              <div className="bar-track">
                <i
                  style={{
                    height: `${Math.max(2, (minutes / Math.max(state.dailyGoal, ...days.map((d) => d.minutes))) * 100)}%`,
                  }}
                />
              </div>
              <span>
                {date.toLocaleDateString(state.language, { weekday: "short" })}
              </span>
            </div>
          ))}
        </div>
      </div>
      <HabitSummary state={state} />
      <AchievementGrid state={state} />
      <button
        className="text-button export-button"
        onClick={() => {
          const blob = new Blob([JSON.stringify(state, null, 2)], {
            type: "application/json",
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `mlibrary-progress-${localDay()}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        <DownloadSimple size={18} />
        {t("export")}
      </button>
    </>
  );
}
