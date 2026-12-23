import { collectionSources } from "../../shared/collections.mjs";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  BookOpen,
  FileText,
  Files,
  Scroll,
  BookOpenText,
  File,
  CaretLeft,
  CaretRight,
  Check,
  CircleNotch,
  DownloadSimple,
  List,
  TextAa,
  X,
  ArrowUpRight,
  Highlighter,
  CornersOut,
  PencilSimple,
} from "@phosphor-icons/react";
import type {
  AppState,
  Book,
  BookContent,
  Bookmark,
  Progress,
  ReaderSettings,
  ReadingMark,
  ReaderSelection,
  ReaderFormat,
  Language,
  ReaderChapter,
} from "../types";
import { translator } from "../lib/i18n";
import {
  downloadReaderFile,
  downloadTextSections,
  loadBook,
  matchingReaderEdition,
  readerFileChunk,
} from "../lib/api";
import type { DownloadProgress } from "../lib/api";
import { initialReaderFormat, noteUnreadable } from "../lib/readability";
import { newEntry } from "../lib/state";
import { saveOffline } from "../lib/offline-books";
import { librarySaved } from "../lib/device-library";
import type { Book as EpubBook, Rendition } from "epubjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { highlightColors, intersectMarks } from "../lib/annotations";
import { readerText } from "../lib/reader-i18n";
import { MarkEditor } from "./ReadingNotes";
import { PaletteSetting } from "./PaletteToggle";
import { publicArchiveReader, SourcePanel, SourceReader } from "./SourceReader";
import { openLibrarySource, trustedSourceUrl } from "../lib/source-view";
import { isOfflineOnly } from "../lib/catalogue-sources";
import { FormatChoice } from "./SourceSettings";
import { sourceText } from "../lib/source-i18n";
import { selectedOffsets } from "../lib/selection";
import { watchReadingSelection } from "../lib/selection-settler";
import {
  combinePassages,
  markFragments,
  MAX_QUOTE_LENGTH,
} from "../lib/reader-collection";
import { readingViewsText } from "../lib/reading-views-i18n";
import { PdfPages } from "./PdfPages";
import { BookDetailsEditor } from "./BookDetailsEditor";
import { updateBookDetails } from "../lib/book-metadata";
import { useBufferedProgress } from "../lib/use-buffered-progress";
import { studioText } from "../lib/studio-i18n";
import {
  turnPage,
  capturePage,
  previewStage,
  pageFrame,
  installPageGestures,
} from "../lib/page-curl";
import { ChapterBrowser } from "./ChapterBrowser";
import { epubChapters, chapterAtHref } from "../lib/reader-chapters";
import { readerUpdateText } from "../lib/reader-update-i18n";
import {
  languageDirection,
  normalizeBookLanguage,
  readingDirection,
} from "../lib/reading-direction";
import { installReaderSwipe } from "../lib/reader-swipe";
import { PageDirectionSetting, ReaderProgress } from "./ReaderControls";
import { ReaderComfort } from "./ReaderComfort";
import { useReaderComfort } from "../lib/use-reader-comfort";
import { useReaderAwake } from "../lib/use-reader-awake";
import {
  useReaderActivity,
  readerCanInteract,
  observeReaderSize,
  watchReaderActivity,
} from "../lib/reader-activity";
import { addReadingInterval } from "../lib/reading-habits";
import {
  setReaderFullscreen,
  useReaderFullscreen,
} from "../lib/reader-fullscreen";
type Props = {
  book: Book;
  editions: Book[];
  excludedSources: string;
  originalSource?: string;
  onOpenAlternative: (edition: Book, originalSource: string) => void;
  state: AppState;
  update: (fn: (s: AppState) => AppState) => void;
  onClose: () => void;
  notify: (message: string) => void;
  initialMark?: ReadingMark;
  onImport: (file: File) => void;
  onFindEdition?: () => void;
};
export default function Reader({
  book: suppliedBook,
  editions,
  excludedSources,
  originalSource,
  onOpenAlternative,
  state,
  update,
  onClose,
  notify,
  initialMark,
  onImport,
  onFindEdition,
}: Props) {
  const book = state.shelf[suppliedBook.id]?.book || suppliedBook;
  const [editingDetails, setEditingDetails] = useState(false);
  const studio = studioText(state.language);
  const views = readingViewsText(state.language);
  const t = translator(state.language),
    settings = state.settings;
  const comfort = useReaderComfort(settings.brightness);
  useReaderActivity();
  useReaderAwake(settings.keepAwake !== false);
  const lastReadingAction = useRef(Date.now());
  const r = readerText(state.language);
  const rt = readerUpdateText(state.language);
  const [fileChapters, setFileChapters] = useState<ReaderChapter[]>([]);
  const st = sourceText(state.language);
  const [startFormat] = useState(() =>
    initialReaderFormat(
      book,
      state.sources[book.source]?.format || "auto",
      excludedSources,
    ),
  );
  const [format, setFormat] = useState<ReaderFormat>(startFormat);
  const collection = collectionSources.includes(book.source);
  const canChooseFormat =
    (collection && book.formats?.length > 1) ||
    ["archive", "openlibrary", "oapen", "doab"].includes(book.source);
  const [chapter, setChapter] = useState(
    initialMark?.anchor.chapter || state.shelf[book.id]?.progress?.chapter,
  );
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [collected, setCollected] = useState<ReaderSelection | null>(() => {
    try {
      return JSON.parse(
        sessionStorage.getItem(`passages:${book.id}`) || "null",
      );
    } catch {
      return null;
    }
  });
  const collectedRef = useRef(collected);
  collectedRef.current = collected;
  useEffect(() => {
    try {
      if (collected)
        sessionStorage.setItem(
          `passages:${book.id}`,
          JSON.stringify(collected),
        );
      else sessionStorage.removeItem(`passages:${book.id}`);
    } catch {
      /* A draft remains usable in memory if device storage is full. */
    }
  }, [collected, book.id]);
  const [editing, setEditing] = useState<ReadingMark | undefined>();
  const [sourceView, setSourceView] = useState("");
  const showSource = (url: string) =>
    book.source === "openlibrary"
      ? openLibrarySource(url, state.language, setSourceView)
      : setSourceView(url);
  const marks = useMemo(
    () => Object.values(state.marks).filter((m) => m.book.id === book.id),
    [state.marks, book.id],
  );
  const select = useCallback(
    (value: ReaderSelection) => {
      setEditing(undefined);
      try {
        setSelection(
          collectedRef.current
            ? combinePassages([collectedRef.current, value])
            : value,
        );
      } catch {
        notify(views.limit);
      }
    },
    [notify, views.limit],
  );
  const editMark = useCallback(
    (value: ReadingMark) => {
      const original = marks.find((mark) => mark.id === value.id) || value;
      setEditing(original);
      setSelection(original);
    },
    [marks],
  );
  const [content, setContent] = useState<BookContent | null>(null);
  const loadedChapter = useRef(chapter);
  const [error, setError] = useState("");
  useEffect(() => {
    if (error && !chapter && format === startFormat) noteUnreadable(book.id);
  }, [error, chapter, format, startFormat, book.id]);
  const [transfer, setTransfer] = useState<DownloadProgress | null>(null);
  const [retry, setRetry] = useState(0);
  const [panel, setPanel] = useState<
    "settings" | "contents" | "highlights" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [jump, setJump] = useState<Bookmark | null>(null);
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState<Progress>(
    state.shelf[book.id]?.progress || {
      position: 0,
      total: 1,
      percent: 0,
      updatedAt: Date.now(),
    },
  );
  const initial = useRef<Progress | undefined>(
    initialMark
      ? {
          position: initialMark.anchor.page,
          offset: initialMark.anchor.start,
          cfi: initialMark.anchor.cfi,
          chapter: initialMark.anchor.chapter,
          total: 1,
          percent: 0,
          updatedAt: Date.now(),
        }
      : state.shelf[book.id]?.progress,
  );
  const navigation = useRef<{ next: () => void; prev: () => void } | null>(
    null,
  );
  const frameKey = useRef<(event: KeyboardEvent) => void>(() => {});
  const entry = state.shelf[book.id];
  const archiveReader = publicArchiveReader(book.source, content);
  // Read the latest shelf state if sync finishes while resolving a work.
  // Existing positions and annotations are specific to one edition.
  const canSwitchEdition = useRef(false);
  canSwitchEdition.current =
    !originalSource &&
    (book.source === "openlibrary" || book.source === "loyalbooks") &&
    format === "auto" &&
    !initialMark &&
    !chapter &&
    !entry?.offline &&
    !entry?.progress &&
    !entry?.bookmarks.length &&
    !marks.length;
  const [epubDirection, setEpubDirection] = useState<"rtl" | "ltr">();
  const primaryDirection = useMemo(
    () =>
      readingDirection(
        book,
        content?.type === "text" ? content.text : undefined,
      ),
    [book, content],
  );
  const detectedDirection =
    (content?.type === "epub" && book.languageMode !== "custom"
      ? epubDirection
      : undefined) ?? primaryDirection;
  const direction = entry?.pageDirection ?? detectedDirection;
  const rtl = direction === "rtl";
  const PrevCaret = rtl ? CaretRight : CaretLeft,
    NextCaret = rtl ? CaretLeft : CaretRight;
  const changePageDirection = (pageDirection?: "ltr" | "rtl") =>
    update((s) => ({
      ...s,
      shelf: {
        ...s.shelf,
        [book.id]: { ...(s.shelf[book.id] || newEntry(book)), pageDirection },
      },
    }));
  const patchSettings = (patch: Partial<ReaderSettings>) =>
    update((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  useReaderFullscreen(settings.focus, () => patchSettings({ focus: false }));
  const fullscreen = (enabled: boolean) => {
    void setReaderFullscreen(enabled).catch(() => {
      /* Focus reading is also available when browser fullscreen is unsupported. */
    });
    patchSettings({ focus: enabled });
    setPanel(null);
  };
  const chapters: ReaderChapter[] =
    content?.type === "text"
      ? content.chapters.map((c) => {
          const id =
            c.id ||
            decodeURIComponent(
              new URL(c.url).pathname.replace(/^\/wiki\//, ""),
            );
          return { id, chapter: id, title: c.title, depth: 0, page: 0 };
        })
      : fileChapters;
  const persistProgress = useBufferedProgress((progress) => {
    update((s) => {
      const entry = s.shelf[book.id] || newEntry(book);
      return { ...s, shelf: { ...s.shelf, [book.id]: { ...entry, progress } } };
    });
  });
  const saveProgress = useCallback(
    (progress: Progress) => {
      lastReadingAction.current = Date.now();
      progress = { ...progress, chapter };
      setPosition(progress);
      setReady(true);
      persistProgress(progress);
    },
    [persistProgress, chapter],
  );
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError("");
    setContent(null);
    setEpubDirection(undefined);
    setReady(false);
    setTransfer(null);
    loadBook(book, chapter, {
      signal: controller.signal,
      format,
      exclude: excludedSources,
      bypassOffline: retry > 0,
      onProgress: (progress) => {
        if (active) setTransfer(progress);
      },
    })
      .then(async ({ content: data, offline }) => {
        if (!active) return;
        if (data.type === "source" && !chapter && format === startFormat)
          noteUnreadable(book.id);
        if (
          data.type === "source" &&
          !data.available &&
          canSwitchEdition.current
        ) {
          const edition = await matchingReaderEdition(
            book,
            editions,
            data.alternative,
            excludedSources,
            controller.signal,
          );
          if (!active) return;
          if (edition && canSwitchEdition.current) {
            onOpenAlternative(
              edition,
              trustedSourceUrl(data.url) || book.sourceUrl,
            );
            return;
          }
        }
        if (!onFindEdition && data.type === "source") {
          setTransfer(null);
          setError(t("noResults"));
          return;
        }
        // Don't add an unavailable record to Reading, especially when the
        // actual book opens under a different provider and ID.
        if (data.type !== "source" || publicArchiveReader(book.source, data))
          update((s) => {
            const entry = s.shelf[book.id] || newEntry(book);
            return {
              ...s,
              shelf: {
                ...s.shelf,
                [book.id]: {
                  ...entry,
                  offline: entry.offline || (data.type !== "source" && offline),
                  status: entry.status === "finished" ? "finished" : "reading",
                },
              },
            };
          });
        setTransfer(null);
        loadedChapter.current = chapter;
        setContent(data);
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    book.id,
    book.language,
    book.source,
    retry,
    chapter,
    update,
    format,
    editions,
    excludedSources,
    onOpenAlternative,
  ]);
  useEffect(() => {
    if (!ready || error || panel || selection || editingDetails) return;
    let lastTick = Date.now(),
      visible = document.visibilityState === "visible";
    lastReadingAction.current = Date.now();
    const active = () => {
      lastReadingAction.current = Date.now();
    };
    const tick = () => {
      const now = Date.now(),
        start = Math.max(lastTick, now - 15000);
      lastTick = now;
      if (
        !visible ||
        !readerCanInteract() ||
        now - lastReadingAction.current > 180000 ||
        now - start < 1000
      )
        return;
      update((s) => ({
        ...s,
        activity: addReadingInterval(s.activity, start, now),
      }));
    };
    const visibility = () => {
      tick();
      visible = document.visibilityState === "visible";
      lastTick = Date.now();
      if (visible) active();
    };
    const timer = setInterval(tick, 15000);
    ["pointerdown", "keydown", "wheel", "touchstart"].forEach((name) =>
      window.addEventListener(name, active, { passive: true }),
    );
    document.addEventListener("visibilitychange", visibility);
    return () => {
      tick();
      clearInterval(timer);
      ["pointerdown", "keydown", "wheel", "touchstart"].forEach((name) =>
        window.removeEventListener(name, active),
      );
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [ready, error, panel, selection, editingDetails, update]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        !readerCanInteract() ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      const modal = document.querySelector<HTMLElement>(
        "[data-reader-overlay]",
      );
      if (modal) {
        if (e.key === "Escape")
          modal.querySelector<HTMLButtonElement>("[data-modal-close]")?.click();
        return;
      }
      if (
        (e.target instanceof Element && e.target.closest('[role="slider"]')) ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      )
        return;
      if (e.key === "Escape") {
        if (sourceView) setSourceView("");
        else if (selection) setSelection(null);
        else if (panel) setPanel(null);
        else if (settings.focus) patchSettings({ focus: false });
        else onClose();
      }
      if (panel || selection || sourceView || window.getSelection()?.toString())
        return;
      if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
        e.preventDefault();
        navigation.current?.next();
      }
      if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
        e.preventDefault();
        navigation.current?.prev();
      }
    };
    frameKey.current = handler;
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [panel, onClose, rtl, selection, sourceView, settings.focus]);
  const bookmark = async () => {
    const mark: Bookmark = {
      id: crypto.randomUUID(),
      position: position.position,
      cfi: position.cfi,
      offset: position.offset,
      chapter,
      fragment: position.fragment,
      kind: "page",
      chapterId: position.chapterId || chapter,
      label: `${position.chapterTitle ? `${position.chapterTitle} · ` : ""}${t("page")} ${position.position + 1}`,
      createdAt: Date.now(),
    };
    update((s) => ({
      ...s,
      shelf: {
        ...s.shelf,
        [book.id]: {
          ...s.shelf[book.id],
          progress: position,
          bookmarks: [
            ...s.shelf[book.id].bookmarks.filter(
              (b) =>
                b.kind === "chapter" ||
                b.chapter !== mark.chapter ||
                (b.cfi || mark.cfi
                  ? b.cfi !== mark.cfi
                  : b.offset !== undefined || mark.offset !== undefined
                    ? b.offset !== mark.offset
                    : b.position !== mark.position),
            ),
            mark,
          ],
        },
      },
    }));
    if (await librarySaved()) notify(t("bookmarked"));
  };
  const chooseFormat = (next: ReaderFormat) => {
    initial.current = undefined;
    setChapter(undefined);
    setJump(null);
    setFormat(next);
    setRetry((value) => value + 1);
    setPanel(null);
  };
  const download = async () => {
    if (!content || content.type === "source") return;
    setBusy(true);
    try {
      const offline =
        content.type === "pdf-url"
          ? await downloadReaderFile(content.url, "pdf")
          : content.type === "text"
            ? await downloadTextSections(book, content)
            : content;
      await saveOffline(book, offline);
      update((s) => ({
        ...s,
        shelf: {
          ...s.shelf,
          [book.id]: { ...s.shelf[book.id], offline: true },
        },
      }));
      if (await librarySaved()) notify(t("downloaded"));
    } catch {
      notify(t("downloadFailed"));
    } finally {
      setBusy(false);
    }
  };
  const finished = () => {
    update((s) => ({
      ...s,
      shelf: {
        ...s.shelf,
        [book.id]: { ...s.shelf[book.id], status: "finished" },
      },
    }));
    notify(t("completed"));
  };
  const isEnd = ready && position.percent >= 100;
  const isStart =
    content?.type === "epub" ? position.percent <= 0 : position.position <= 0;
  const jumpTo = (mark: Bookmark) => {
    if (content?.type === "text" && mark.chapter !== chapter) {
      initial.current = {
        position: mark.position,
        offset: mark.offset,
        cfi: mark.cfi,
        chapter: mark.chapter,
        total: 1,
        percent: 0,
        updatedAt: Date.now(),
      };
      setChapter(mark.chapter);
    }
    setJump({ ...mark });
    setPanel(null);
    setSelection(null);
  };
  const chapterMark = (c: ReaderChapter): Bookmark => ({
    id: crypto.randomUUID(),
    kind: "chapter",
    chapterId: c.id,
    chapter: c.chapter,
    href: c.href,
    position: c.page || 0,
    offset: c.chapter ? 0 : undefined,
    label: c.title,
    createdAt: Date.now(),
  });
  const bookmarkChapter = (c: ReaderChapter) =>
    update((s) => {
      const entry = s.shelf[book.id];
      const exists = entry.bookmarks.some(
        (b) => b.kind === "chapter" && b.chapterId === c.id,
      );
      const bookmarks = entry.bookmarks.filter(
        (b) => !(b.kind === "chapter" && b.chapterId === c.id),
      );
      if (!exists) bookmarks.push(chapterMark(c));
      return {
        ...s,
        shelf: { ...s.shelf, [book.id]: { ...entry, bookmarks } },
      };
    });
  const viewerMarks = useMemo(
    () =>
      markFragments(marks).filter(
        (m) =>
          !m.anchor.chapter ||
          m.anchor.chapter === chapter ||
          (content?.type === "text" && m.anchor.chapter === content.chapter),
      ),
    [marks, chapter, content],
  );
  const recovery = originalSource && trustedSourceUrl(originalSource) && (
    <button
      className="button secondary"
      onClick={() =>
        openLibrarySource(originalSource, state.language, setSourceView)
      }
    >
      {t("original")} <ArrowUpRight size={16} />
    </button>
  );
  return (
    <div
      className={`reader theme-${settings.theme} ${settings.focus ? "reader-focused" : ""}`}
    >
      {!comfort.native &&
        (settings.brightness ?? -1) >= 0 &&
        createPortal(
          <div
            className="reader-lighting-shade"
            aria-hidden="true"
            style={{
              background: `rgba(0,0,0,${(100 - Math.max(10, Math.min(100, settings.brightness!))) * 0.0075})`,
            }}
          />,
          document.body,
        )}
      {settings.focus && (
        <>
          <button
            className="focus-exit"
            aria-label={rt.exitFullscreen}
            onClick={() => fullscreen(false)}
          >
            <CornersOut size={20} />
          </button>
          {!archiveReader && (
            <nav
              dir={direction}
              className="fullscreen-navigation"
              aria-label={rt.fullscreen}
            >
              <button
                className="icon-button"
                aria-label={t("settings")}
                aria-expanded={panel === "settings"}
                onClick={() =>
                  setPanel(panel === "settings" ? null : "settings")
                }
              >
                <TextAa size={20} />
              </button>
              <button
                className="icon-button"
                aria-label={t("previous")}
                disabled={!ready || isStart}
                onClick={() => navigation.current?.prev()}
              >
                <PrevCaret size={20} />
              </button>
              <button
                className="icon-button"
                aria-label={t("contents")}
                aria-expanded={panel === "contents"}
                onClick={() =>
                  setPanel(panel === "contents" ? null : "contents")
                }
              >
                <List size={20} />
              </button>
              <button
                className="icon-button"
                aria-label={t("next")}
                disabled={!ready || isEnd}
                onClick={() => navigation.current?.next()}
              >
                <NextCaret size={20} />
              </button>
            </nav>
          )}
        </>
      )}
      <header className="reader-topbar">
        <button
          className="icon-button"
          aria-label={t("back")}
          onClick={onClose}
        >
          {state.language === "ar" ? (
            <ArrowRight size={23} />
          ) : (
            <ArrowLeft size={23} />
          )}
        </button>
        <div className="reader-title" dir="auto">
          <strong>{book.title}</strong>
          <span>
            <bdi>{book.authors[0] || "MLibrary"}</bdi>
          </span>
        </div>
        <div className="reader-actions">
          <button
            className="icon-button"
            aria-label={rt.fullscreen}
            onClick={() => fullscreen(true)}
          >
            <CornersOut size={22} />
          </button>
          <button
            className="icon-button"
            aria-label={studio("editDetails")}
            disabled={!entry}
            onClick={() => setEditingDetails(true)}
          >
            <PencilSimple size={22} />
          </button>
          <button
            className="icon-button"
            aria-label={r("highlights")}
            aria-expanded={panel === "highlights"}
            onClick={() =>
              setPanel(panel === "highlights" ? null : "highlights")
            }
          >
            <Highlighter size={23} />
          </button>
          <button
            className="icon-button"
            aria-label={t("contents")}
            aria-expanded={panel === "contents"}
            onClick={() => setPanel(panel === "contents" ? null : "contents")}
          >
            <List size={23} />
          </button>
          <button
            className="icon-button"
            aria-label={t("bookmark")}
            disabled={!ready}
            onClick={bookmark}
          >
            <BookmarkSimple
              size={22}
              weight={
                entry?.bookmarks.some(
                  (b) =>
                    b.kind !== "chapter" &&
                    (position.cfi
                      ? b.cfi === position.cfi
                      : b.position === position.position &&
                        b.chapter === chapter),
                )
                  ? "fill"
                  : "regular"
              }
            />
          </button>
          <button
            className="icon-button"
            aria-label={t("settings")}
            aria-expanded={panel === "settings"}
            onClick={() => setPanel(panel === "settings" ? null : "settings")}
          >
            <TextAa size={24} />
          </button>
        </div>
      </header>
      <div className="reader-workspace">
        {!content && !error && (
          <div className="reader-message" role="status">
            <CircleNotch className="spin" size={30} />
            <p>
              {transfer
                ? r(
                    transfer.phase === "saving"
                      ? "savingBook"
                      : "downloadingBook",
                  )
                : t("readerLoading")}
            </p>
            {transfer?.phase === "downloading" && transfer.total > 0 && (
              <>
                <progress
                  className="book-download-progress"
                  aria-label={r("downloadingBook")}
                  max={transfer.total}
                  value={transfer.received}
                />
                <small>
                  {Math.round((transfer.received / transfer.total) * 100)}% ·{" "}
                  {(transfer.received / 1048576).toFixed(1)} /{" "}
                  {(transfer.total / 1048576).toFixed(1)} MB
                </small>
              </>
            )}
            {transfer && (
              <p className="download-explanation">{r("downloadAutoOpen")}</p>
            )}
            <button className="button secondary" onClick={onClose}>
              {t("cancel")}
            </button>
          </div>
        )}
        {error && (
          <div className="reader-message" role="alert">
            <BookOpen size={32} />
            <h2>{t("readerError")}</h2>
            <p>{error}</p>
            {canChooseFormat && (
              <FormatChoice
                formats={collection ? book.formats : undefined}
                language={state.language}
                value={format}
                onChange={chooseFormat}
              />
            )}
            <button
              className="button primary"
              onClick={() => setRetry((r) => r + 1)}
            >
              {t("retry")}
            </button>
            {recovery}
            {onFindEdition && (
              <button className="text-button" onClick={onFindEdition}>
                {r("findEdition")}
              </button>
            )}
            {!isOfflineOnly(book) && trustedSourceUrl(book.sourceUrl) && (
              <button
                className="button secondary"
                onClick={() => showSource(book.sourceUrl)}
              >
                {r("openSource")}
              </button>
            )}
          </div>
        )}
        {content && loadedChapter.current === chapter && !error && (
          <>
            {content.type === "text" ? (
              <TextViewer
                key={chapter || "text"}
                marks={viewerMarks}
                onSelect={select}
                onEdit={editMark}
                chapter={content.chapter || chapter}
                text={content.text}
                settings={settings}
                direction={direction}
                initial={initial.current}
                onProgress={saveProgress}
                navigation={navigation}
                jump={jump}
              />
            ) : content.type === "epub" ? (
              <EpubViewer
                frameKey={frameKey}
                fallbackDirection={primaryDirection}
                override={
                  entry?.pageDirection ??
                  (book.languageMode === "custom"
                    ? primaryDirection
                    : undefined)
                }
                onDirection={setEpubDirection}
                palette={state.preferences.palette}
                onChapters={setFileChapters}
                direction={direction}
                marks={viewerMarks}
                onSelect={select}
                onEdit={editMark}
                data={content.data}
                settings={settings}
                initial={initial.current}
                onProgress={saveProgress}
                onNavigating={() => setReady(false)}
                navigation={navigation}
                jump={jump}
                onError={setError}
              />
            ) : content.type === "pdf" || content.type === "pdf-url" ? (
              <PdfViewer
                onChapters={setFileChapters}
                direction={direction}
                language={state.language}
                marks={viewerMarks}
                onSelect={select}
                onEdit={editMark}
                data={content.type === "pdf" ? content.data : undefined}
                url={content.type === "pdf-url" ? content.url : undefined}
                settings={settings}
                initial={initial.current}
                onProgress={saveProgress}
                navigation={navigation}
                jump={jump}
                onError={setError}
              />
            ) : archiveReader ? (
              <SourceReader
                bookSource={book.source}
                content={content}
                language={state.language}
                initial={initial.current}
                jump={jump}
                onProgress={saveProgress}
              />
            ) : (
              <div className="reader-message unavailable-edition">
                <BookOpen size={40} weight="thin" />
                <h2>{r("unreadable")}</h2>
                <p>
                  {r(
                    isOfflineOnly(book)
                      ? "archivedSource"
                      : book.source === "openlibrary"
                        ? "openLibraryAccess"
                        : "unavailableCopy",
                  )}
                </p>
                {trustedSourceUrl(content.url) && (
                  <button
                    className={
                      book.source === "openlibrary"
                        ? "button primary"
                        : "button secondary"
                    }
                    onClick={() => showSource(content.url)}
                  >
                    {r("openSource")}
                  </button>
                )}
                {recovery}
                {content.reason && (
                  <p className="edition-reason">
                    {st(
                      content.reason === "rights"
                        ? "unverifiedRights"
                        : content.reason === "restricted"
                          ? "restricted"
                          : content.reason === "format"
                            ? "unavailable"
                            : content.reason === "missing"
                              ? "missing"
                              : content.reason === "no-edition"
                                ? "noEdition"
                                : "noFile",
                    )}
                  </p>
                )}
                {canChooseFormat && (
                  <FormatChoice
                    formats={collection ? book.formats : undefined}
                    language={state.language}
                    value={format}
                    onChange={chooseFormat}
                  />
                )}
                <label
                  className={
                    book.source === "openlibrary"
                      ? "button secondary"
                      : "button primary"
                  }
                >
                  {r("importCopy")}
                  <input
                    className="sr-only"
                    type="file"
                    accept=".epub,.pdf,.mobi,.azw3,.txt"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onImport(file);
                      e.target.value = "";
                    }}
                  />
                </label>
                {onFindEdition && (
                  <button className="button secondary" onClick={onFindEdition}>
                    {r("findEdition")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {panel && (
          <>
            <div
              className="reader-panel-scrim"
              onClick={() => setPanel(null)}
            />
            <aside
              className="reader-panel"
              role="dialog"
              aria-label={
                panel === "highlights"
                  ? r("highlights")
                  : t(panel === "settings" ? "settings" : "contents")
              }
            >
              <div className="panel-heading">
                <h2>
                  {panel === "highlights"
                    ? r("highlights")
                    : t(panel === "settings" ? "settings" : "contents")}
                </h2>
                <button
                  className="icon-button"
                  aria-label={t("close")}
                  onClick={() => setPanel(null)}
                >
                  <X size={21} />
                </button>
              </div>
              {panel === "highlights" ? (
                <div className="reader-marks">
                  <p className="panel-note">{r("selectText")}</p>
                  {!marks.length && (
                    <p className="panel-note">{r("noHighlights")}</p>
                  )}
                  {marks.map((mark) => (
                    <article
                      key={mark.id}
                      style={{
                        borderInlineStartColor: highlightColors[mark.color],
                      }}
                    >
                      <button
                        className="passage-jump"
                        onClick={() =>
                          jumpTo({
                            id: mark.id,
                            position: mark.anchor.page,
                            offset: mark.anchor.start,
                            cfi: mark.anchor.cfi,
                            chapter: mark.anchor.chapter,
                            label: "",
                            createdAt: mark.createdAt,
                          })
                        }
                      >
                        <blockquote dir="auto">{mark.text}</blockquote>
                      </button>
                      {mark.note && <p>{mark.note}</p>}
                      <small>
                        {mark.tags.map((tag) => `#${tag}`).join(" · ")}
                      </small>
                      <div>
                        <button
                          className="text-button"
                          onClick={() => {
                            editMark(mark);
                            setPanel(null);
                          }}
                        >
                          {r("edit")}
                        </button>
                        <button
                          className="text-button"
                          onClick={() =>
                            update((s) => {
                              const next = { ...s.marks };
                              delete next[mark.id];
                              return { ...s, marks: next };
                            })
                          }
                        >
                          {r("removeHighlight")}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : panel === "settings" ? (
                <>
                  <PageDirectionSetting
                    language={state.language}
                    value={entry?.pageDirection}
                    detected={direction}
                    onChange={changePageDirection}
                  />
                  <PaletteSetting state={state} update={update} />
                  <ReaderComfort
                    state={state}
                    comfort={comfort}
                    onBrightness={(brightness) => patchSettings({ brightness })}
                    onKeepAwake={(keepAwake) => patchSettings({ keepAwake })}
                  />
                  {canChooseFormat && (
                    <div className="reader-format-setting">
                      <FormatChoice
                        formats={collection ? book.formats : undefined}
                        language={state.language}
                        value={format}
                        onChange={chooseFormat}
                      />
                      <p className="panel-note">{st("formatHint")}</p>
                    </div>
                  )}
                  <button
                    className="button secondary focus-setting"
                    onClick={() => {
                      fullscreen(true);
                    }}
                  >
                    <CornersOut size={19} />
                    {rt.fullscreen}
                  </button>
                  <label className="setting-label">{t("theme")}</label>
                  <div className="theme-options">
                    {(["paper", "sepia", "night"] as const).map((theme) => (
                      <button
                        key={theme}
                        aria-label={t(theme)}
                        aria-pressed={settings.theme === theme}
                        className={`theme-choice theme-${theme} ${settings.theme === theme ? "selected" : ""}`}
                        onClick={() => patchSettings({ theme })}
                      >
                        <span>{rtl ? "\u0623\u0628" : "Aa"}</span>
                        {t(theme)}
                        {settings.theme === theme && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                  <label className="setting-label">{t("readingMode")}</label>
                  <div
                    className="segmented reader-choices"
                    role="group"
                    aria-label={t("readingMode")}
                  >
                    {(["flip", "page", "scroll"] as const).map((mode) => (
                      <button
                        key={mode}
                        aria-pressed={settings.mode === mode}
                        className={settings.mode === mode ? "selected" : ""}
                        onClick={() => patchSettings({ mode })}
                      >
                        {mode === "page" ? (
                          <FileText size={19} />
                        ) : mode === "flip" ? (
                          <BookOpenText size={19} />
                        ) : (
                          <Scroll size={19} />
                        )}
                        {t(mode === "page" ? "paged" : mode)}
                      </button>
                    ))}
                  </div>
                  <label className="setting-label">{views.layout}</label>
                  <div
                    className="segmented reader-choices"
                    role="group"
                    aria-label={views.layout}
                  >
                    {(["single", "spread"] as const).map((layout) => (
                      <button
                        key={layout}
                        aria-pressed={settings.layout === layout}
                        className={settings.layout === layout ? "selected" : ""}
                        onClick={() =>
                          patchSettings({
                            layout,
                            ...(settings.mode === "scroll"
                              ? { mode: "page" as const }
                              : {}),
                          })
                        }
                      >
                        {layout === "single" ? (
                          <File size={19} />
                        ) : (
                          <Files size={19} />
                        )}
                        {views[layout]}
                      </button>
                    ))}
                  </div>
                  {settings.layout === "spread" && (
                    <p className="panel-note">{views.narrow}</p>
                  )}
                  {content?.type !== "pdf" && content?.type !== "pdf-url" && (
                    <>
                      <label className="setting-label" htmlFor="font-size">
                        {t("textSize")}
                        <span>{settings.fontSize}px</span>
                      </label>
                      <input
                        id="font-size"
                        type="range"
                        min="14"
                        max="32"
                        step="1"
                        value={settings.fontSize}
                        onChange={(e) =>
                          patchSettings({ fontSize: Number(e.target.value) })
                        }
                      />
                      <label className="setting-label" htmlFor="line-spacing">
                        {t("lineSpacing")}
                        <span>{settings.lineHeight.toFixed(1)}</span>
                      </label>
                      <input
                        id="line-spacing"
                        type="range"
                        min="1.4"
                        max="2.2"
                        step="0.1"
                        value={settings.lineHeight}
                        onChange={(e) =>
                          patchSettings({ lineHeight: Number(e.target.value) })
                        }
                      />
                      <label className="setting-label">{t("typeface")}</label>
                      <div className="segmented">
                        {(["serif", "sans"] as const).map((font) => (
                          <button
                            key={font}
                            aria-pressed={settings.font === font}
                            className={settings.font === font ? "selected" : ""}
                            onClick={() => patchSettings({ font })}
                          >
                            {t(font)}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {!archiveReader && content?.type !== "text" && (
                    <p className="panel-note">
                      {t(content?.type === "epub" ? "epubHint" : "pdfHint")}
                    </p>
                  )}
                  <div className="panel-divider" />
                  <button
                    className="button secondary download-button"
                    disabled={
                      !content ||
                      content.type === "source" ||
                      busy ||
                      entry?.offline
                    }
                    onClick={download}
                  >
                    {busy ? (
                      <CircleNotch size={18} className="spin" />
                    ) : entry?.offline ? (
                      <Check size={18} />
                    ) : (
                      <DownloadSimple size={18} />
                    )}{" "}
                    {t(entry?.offline ? "downloaded" : "download")}
                  </button>
                  {content?.type === "pdf-url" && (
                    <p className="panel-note">{r("offlineLimit")}</p>
                  )}
                </>
              ) : (
                <>
                  <section
                    className="reader-bookmarks"
                    aria-label={t("bookmarks")}
                  >
                    <h3 className="setting-label">
                      {t("bookmarks")}{" "}
                      <span>{entry?.bookmarks.length || 0}</span>
                    </h3>
                    {entry?.bookmarks.length ? (
                      entry.bookmarks.map((mark) => (
                        <div className="bookmark-row" key={mark.id}>
                          <button
                            onClick={() => {
                              jumpTo(mark);
                            }}
                          >
                            <BookmarkSimple size={17} />
                            {mark.label}
                            <small>
                              {new Date(mark.createdAt).toLocaleDateString(
                                state.language,
                              )}
                            </small>
                          </button>
                          <button
                            className="icon-button"
                            aria-label={t("remove")}
                            onClick={() =>
                              update((s) => ({
                                ...s,
                                shelf: {
                                  ...s.shelf,
                                  [book.id]: {
                                    ...s.shelf[book.id],
                                    bookmarks: s.shelf[
                                      book.id
                                    ].bookmarks.filter((b) => b.id !== mark.id),
                                  },
                                },
                              }))
                            }
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))
                    ) : (
                      <p className="panel-note">{t("noBookmarks")}</p>
                    )}
                  </section>
                  <div className="panel-divider" />
                  <ChapterBrowser
                    chapters={chapters}
                    current={
                      position.chapterId ||
                      (content?.type === "text" &&
                        (content.chapter || chapter)) ||
                      undefined
                    }
                    bookmarks={entry?.bookmarks || []}
                    language={state.language}
                    onOpen={(c) => jumpTo(chapterMark(c))}
                    onBookmark={bookmarkChapter}
                  />
                  <div className="panel-divider" />
                  <label className="setting-label">{t("attribution")}</label>
                  <p className="panel-note">
                    {content && "attribution" in content
                      ? content.attribution
                      : book.rights}
                  </p>
                  {!isOfflineOnly(book) && trustedSourceUrl(book.sourceUrl) && (
                    <button
                      className="text-button"
                      onClick={() => showSource(book.sourceUrl)}
                    >
                      {t("original")}
                      <ArrowUpRight size={16} />
                    </button>
                  )}
                </>
              )}
            </aside>
          </>
        )}
      </div>
      {!archiveReader && (
        <footer className="reader-footer" dir={direction}>
          <button
            className="icon-button"
            aria-label={t("previous")}
            disabled={!ready || isStart}
            onClick={() => navigation.current?.prev()}
          >
            <PrevCaret size={24} />
          </button>
          <ReaderProgress
            language={state.language}
            direction={direction}
            position={position}
            canSeek={
              ready && content?.type !== "epub" && content?.type !== "source"
            }
            unavailable={
              content?.type === "source" ? r("unreadable") : undefined
            }
            openContents={() =>
              setPanel(panel === "contents" ? null : "contents")
            }
            go={(index) =>
              jumpTo({
                id: "seek",
                position: index,
                chapter,
                label: "",
                createdAt: Date.now(),
              })
            }
          />
          {isEnd && entry?.status !== "finished" ? (
            <button className="finish-button" onClick={finished}>
              <Check size={17} />
              {t("complete")}
            </button>
          ) : (
            <button
              className="icon-button"
              aria-label={t("next")}
              disabled={!ready || isEnd}
              onClick={() => navigation.current?.next()}
            >
              <NextCaret size={24} />
            </button>
          )}
        </footer>
      )}
      {collected && !selection && !panel && (
        <aside className="passage-tray" aria-label={views.collected}>
          <div>
            <strong>
              {views.collected} · {collected.fragments?.length || 1}
            </strong>
            <p>{views.hint}</p>
          </div>
          <button
            className="button secondary"
            onClick={() => {
              setEditing(undefined);
              setSelection(collected);
            }}
          >
            {views.review}
          </button>
          <button
            className="icon-button"
            aria-label={views.discard}
            onClick={() => setCollected(null)}
          >
            <X size={20} />
          </button>
        </aside>
      )}
      {selection && (
        <MarkEditor
          key={
            editing?.id ||
            `${selection.anchor.start}-${selection.anchor.cfi}-${selection.text}`
          }
          book={book}
          selection={selection}
          existing={editing}
          state={state}
          update={update}
          notify={notify}
          onSaved={() => {
            if (!editing) setCollected(null);
          }}
          onContinue={(value) => {
            try {
              setCollected(combinePassages([value]));
              setSelection(null);
              window.getSelection()?.removeAllRanges();
              document
                .querySelectorAll<HTMLIFrameElement>(".epub-reader iframe")
                .forEach((frame) =>
                  frame.contentWindow?.getSelection()?.removeAllRanges(),
                );
            } catch {
              notify(views.limit);
            }
          }}
          onClose={() => {
            setSelection(null);
            window.getSelection()?.removeAllRanges();
          }}
        />
      )}
      {editingDetails && (
        <div className="studio-overlay" data-reader-overlay>
          <section
            className="metadata-dialog"
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") setEditingDetails(false);
              if (event.key === "Tab") {
                const nodes = event.currentTarget.querySelectorAll<HTMLElement>(
                  "button,input,select,textarea",
                );
                const first = nodes[0],
                  last = nodes[nodes.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first.focus();
                }
              }
            }}
            role="dialog"
            aria-modal="true"
            aria-label={studio("details")}
          >
            <BookDetailsEditor
              book={book}
              language={state.language}
              tags={state.shelf[book.id]?.tags}
              onCancel={() => setEditingDetails(false)}
              onSave={async (edited, tags) => {
                update((s) => updateBookDetails(s, edited, tags));
                if (!(await librarySaved())) return;
                setEditingDetails(false);
                notify(studio("saved"));
              }}
            />
          </section>
        </div>
      )}
      {sourceView && (
        <SourcePanel
          url={sourceView}
          language={state.language}
          onClose={() => setSourceView("")}
        />
      )}
    </div>
  );
}

type ViewerProps = {
  direction?: "rtl" | "ltr";
  onChapters?: (chapters: ReaderChapter[]) => void;
  marks: ReadingMark[];
  onSelect: (selection: ReaderSelection) => void;
  onEdit: (mark: ReadingMark) => void;
  settings: ReaderSettings;
  initial?: Progress;
  onProgress: (p: Progress) => void;
  onNavigating?: () => void;
  navigation: React.RefObject<{ next: () => void; prev: () => void } | null>;
  jump: Bookmark | null;
};
type Page = { text: string; offset: number };
function paginate(
  text: string,
  width: number,
  height: number,
  settings: ReaderSettings,
  direction: string,
): Page[] {
  const canvas = document.createElement("canvas"),
    context = canvas.getContext("2d")!;
  const family =
    direction === "rtl"
      ? "Noto Naskh Arabic"
      : settings.font === "serif"
        ? "Newsreader"
        : "DM Sans";
  context.font = `${settings.fontSize}px "${family}"`;
  const linesPerPage = Math.max(
    3,
    Math.floor((height - 24) / (settings.fontSize * settings.lineHeight)),
  );
  const tokens = text.match(/[^\S\n]+|\n|\S+/g) || [""];
  const pages: Page[] = [];
  let lineWidth = 0,
    lines = 1,
    start = 0,
    offset = 0,
    pageText = "";
  for (const token of tokens) {
    const tokenWidth = token === "\n" ? 0 : context.measureText(token).width;
    const newLines =
      token === "\n"
        ? 1
        : Math.max(
            0,
            Math.ceil((lineWidth + tokenWidth) / Math.max(80, width)) - 1,
          );
    if (lines + newLines > linesPerPage && pageText) {
      pages.push({ text: pageText, offset: start });
      pageText = "";
      start = offset;
      lines = 1;
      lineWidth = 0;
    }
    if (token === "\n") {
      lines++;
      lineWidth = 0;
    } else if (lineWidth + tokenWidth > width) {
      lines += Math.max(1, Math.ceil(tokenWidth / width));
      lineWidth = tokenWidth % width;
    } else lineWidth += tokenWidth;
    pageText += token;
    offset += token.length;
  }
  if (pageText || !pages.length) pages.push({ text: pageText, offset: start });
  return pages;
}
function TextViewer({
  text,
  settings,
  direction,
  initial,
  onProgress,
  navigation,
  jump,
  marks,
  onSelect,
  onEdit,
  chapter,
}: ViewerProps & { text: string; direction: "rtl" | "ltr"; chapter?: string }) {
  const root = useRef<HTMLDivElement>(null);
  // The passage is the source of truth. A page number only describes the
  // current layout and must never replace that passage during repagination.
  const [location, setLocation] = useState(() => ({
    offset: initial?.offset,
    position: initial?.position || 0,
  }));
  const [dimensions, setDimensions] = useState({ width: 600, height: 650 });
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    document.fonts.ready.then(() => setFontsReady(true));
  }, []);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    return observeReaderSize(el, () => {
      const style = getComputedStyle(el);
      const next = {
        width:
          el.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        height:
          el.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom),
      };
      setDimensions((previous) =>
        previous.width === next.width && previous.height === next.height
          ? previous
          : next,
      );
    });
  }, []);
  const spread =
    settings.layout === "spread" &&
    settings.mode !== "scroll" &&
    dimensions.width >= 560;
  const step = spread ? 2 : 1;
  const pages = useMemo(
    () =>
      paginate(
        text,
        spread ? (dimensions.width - 32) / 2 : dimensions.width,
        dimensions.height,
        settings,
        direction,
      ),
    [
      text,
      dimensions,
      spread,
      settings.fontSize,
      settings.lineHeight,
      settings.font,
      direction,
      fontsReady,
    ],
  );
  const indexFor = (value: number) => {
    const i = pages.findIndex(
      (p, n) =>
        p.offset <= value && (!pages[n + 1] || pages[n + 1].offset > value),
    );
    return Math.max(0, i);
  };
  const index =
    location.offset === undefined
      ? location.position
      : indexFor(location.offset);
  const safeIndex = Math.floor(Math.min(index, pages.length - 1) / step) * step;
  const anchor = location.offset ?? pages[safeIndex].offset;
  const visibleIndex = useRef(safeIndex);
  visibleIndex.current = safeIndex;
  const previewText = async (
    direction: "next" | "prev",
    signal?: AbortSignal,
  ) => {
    const next = safeIndex + (direction === "next" ? step : -step),
      el = root.current;
    if (!el || !pages[next]) return null;
    const stage = previewStage(el);
    try {
      const spreadBox = document.createElement("div");
      spreadBox.className = spread ? "text-spread" : "";
      for (let i = next; i < Math.min(next + step, pages.length); i++) {
        const article = document.createElement("article");
        article.className = "text-page";
        article.textContent = pages[i].text;
        spreadBox.append(article);
      }
      stage.append(spreadBox);
      return await capturePage(stage, signal);
    } finally {
      stage.remove();
    }
  };
  const pinnedScroll = useRef<number | null>(null);
  const scrollToText = (page: number) => {
    const viewport = root.current;
    const sheet = viewport?.children[page];
    if (!viewport || !sheet) return;
    viewport.scrollTop +=
      sheet.getBoundingClientRect().top -
      viewport.getBoundingClientRect().top -
      parseFloat(getComputedStyle(viewport).paddingTop);
    // A scroll event can arrive before React commits the precise bookmark.
    // Keep the in-page offset until the reader moves the viewport again.
    pinnedScroll.current = viewport.scrollTop;
  };
  const commitText = (value: number, passage = pages[value].offset) => {
    setLocation({ offset: passage, position: value });
    if (settings.mode === "scroll") scrollToText(value);
    else root.current?.scrollTo(0, 0);
  };
  useEffect(
    () =>
      installPageGestures(
        root.current,
        settings,
        direction === "rtl",
        previewText,
        (dir) => commitText(safeIndex + (dir === "next" ? step : -step)),
        (dir) =>
          dir === "next" ? safeIndex + step < pages.length : safeIndex > 0,
      ),
    [safeIndex, pages, settings, direction],
  );
  useEffect(() => {
    if (!fontsReady) return;
    // Upgrade old page-only saves once the real dimensions/fonts are ready.
    if (location.offset === undefined)
      setLocation({ offset: anchor, position: safeIndex });
    onProgress({
      position: safeIndex,
      total: pages.length,
      percent:
        safeIndex + step >= pages.length
          ? 100
          : (safeIndex / (pages.length - 1)) * 100,
      offset: anchor,
      updatedAt: Date.now(),
    });
  }, [safeIndex, pages, onProgress, fontsReady, anchor, step]);
  const go = useCallback(
    (next: number) => {
      if (!readerCanInteract()) return;
      const value =
        Math.floor(Math.max(0, Math.min(pages.length - 1, next)) / step) * step;
      if (value === safeIndex) return;
      if (Math.abs(value - safeIndex) > step) {
        commitText(value);
        return;
      }
      void turnPage(
        root.current,
        settings,
        value > safeIndex ? "next" : "prev",
        () => commitText(value),
        root.current?.dir === "rtl",
        previewText,
      );
    },
    [safeIndex, pages, settings, step],
  );
  useLayoutEffect(() => {
    navigation.current = {
      next: () => go(safeIndex + step),
      prev: () => go(safeIndex - step),
    };
  }, [go, safeIndex, step, navigation]);
  useEffect(() => {
    if (!jump) return;
    const target =
      jump.offset !== undefined ? indexFor(jump.offset) : jump.position;
    const value =
      Math.floor(Math.max(0, Math.min(pages.length - 1, target)) / step) * step;
    // Bookmark jumps are exact navigation, including when the saved passage
    // already shares the visible page. Do not round its offset to a page edge.
    commitText(value, jump.offset ?? pages[value].offset);
  }, [jump]);
  useLayoutEffect(() => {
    const el = root.current;
    if (settings.mode !== "scroll" || !el) return;
    // A resize can move the visible page before pagination catches up. Only
    // track scrolling at the measured size and pin the same passage on reflow.
    scrollToText(safeIndex);
    let frame = 0;
    const updatePosition = () => {
      frame = 0;
      if (!readerCanInteract()) return;
      if (
        pinnedScroll.current !== null &&
        Math.abs(el.scrollTop - pinnedScroll.current) < 1
      )
        return;
      pinnedScroll.current = null;
      const css = getComputedStyle(el);
      const width =
        el.clientWidth -
        parseFloat(css.paddingLeft) -
        parseFloat(css.paddingRight);
      const height =
        el.clientHeight -
        parseFloat(css.paddingTop) -
        parseFloat(css.paddingBottom);
      if (width !== dimensions.width || height !== dimensions.height) return;
      // Locate the sheet under the reading line in logarithmic time. Scroll
      // mode renders the sections as direct children, in document order.
      const top = el.getBoundingClientRect().top + el.clientHeight * 0.12;
      let lo = 0,
        hi = pages.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (el.children[mid].getBoundingClientRect().top <= top) lo = mid;
        else hi = mid - 1;
      }
      if (lo !== visibleIndex.current)
        setLocation({ offset: pages[lo].offset, position: lo });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updatePosition);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [settings.mode, settings.focus, pages, dimensions]);
  useEffect(() => {
    if (settings.mode !== "flip")
      return installReaderSwipe(root.current, direction, (action) =>
        navigation.current?.[action](),
      );
  }, [direction, settings.mode, navigation]);
  const capture = () => {
    if (!root.current || document.querySelector("[data-reader-overlay]"))
      return;
    const value = selectedOffsets(root.current);
    if (
      value &&
      value.end - value.start <= MAX_QUOTE_LENGTH &&
      text.slice(value.start, value.end).trim()
    )
      onSelect({
        text: text.slice(value.start, value.end),
        anchor: {
          type: "text",
          start: value.start,
          end: value.end,
          page: indexFor(value.start),
          chapter,
        },
      });
  };
  useEffect(() => {
    return watchReadingSelection(document, capture).dispose;
  }, [text, safeIndex, chapter, onSelect]);
  const pageContent = (page: Page) => (
    <div data-reading-text data-offset={page.offset}>
      {intersectMarks(
        marks.filter((m) => m.anchor.type === "text"),
        page.offset,
        page.offset + page.text.length,
      ).map((piece) =>
        piece.mark ? (
          <mark
            key={piece.start}
            data-mark={piece.mark.id}
            style={{ background: highlightColors[piece.mark.color] }}
            onClick={() => {
              if (!window.getSelection()?.toString()) onEdit(piece.mark!);
            }}
          >
            {text.slice(piece.start, piece.end)}
          </mark>
        ) : (
          <span key={piece.start}>{text.slice(piece.start, piece.end)}</span>
        ),
      )}
    </div>
  );
  const continuousPages = useMemo(
    () =>
      settings.mode === "scroll"
        ? pages.map((page, i) => (
            <section
              data-page={i}
              key={page.offset}
              className="text-page scroll-page"
            >
              {pageContent(page)}
              <small>{i + 1}</small>
            </section>
          ))
        : null,
    [settings.mode, pages, marks, onEdit],
  );
  return (
    <div
      ref={root}
      className={`text-reader mode-${settings.mode} font-${settings.font} layout-${settings.layout || "single"}`}
      dir={direction}
      style={{ fontSize: settings.fontSize, lineHeight: settings.lineHeight }}
    >
      {continuousPages ?? (
        <div className={spread ? "text-spread" : ""}>
          {pages.slice(safeIndex, safeIndex + step).map((page, n) => (
            <article
              className="text-page"
              data-page={safeIndex + n}
              key={`${page.offset}-${pages.length}`}
            >
              {pageContent(page)}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function EpubViewer({
  data,
  settings,
  palette,
  initial,
  onProgress,
  onNavigating,
  navigation,
  jump,
  onError,
  marks,
  onSelect,
  onEdit,
  onChapters,
  direction = "ltr",
  fallbackDirection,
  override,
  onDirection,
  frameKey,
}: ViewerProps & {
  fallbackDirection: "rtl" | "ltr";
  override?: "rtl" | "ltr";
  onDirection: (direction: "rtl" | "ltr") => void;
  frameKey: React.RefObject<(e: KeyboardEvent) => void>;
  data: ArrayBuffer;
  onError: (s: string) => void;
  palette?: AppState["preferences"]["palette"];
}) {
  const container = useRef<HTMLDivElement>(null);
  const bookRef = useRef<EpubBook | null>(null);
  const rendition = useRef<Rendition | null>(null);
  const currentSettings = useRef(settings);
  const marksRef = useRef(marks),
    selectRef = useRef(onSelect),
    editRef = useRef(onEdit);
  marksRef.current = marks;
  selectRef.current = onSelect;
  editRef.current = onEdit;
  const painted = useRef<string[]>([]);
  const currentPage = useRef(0);
  const chaptersRef = useRef<ReaderChapter[]>([]);
  const currentCfi = useRef(initial?.cfi);
  const restoringCfi = useRef(initial?.cfi);
  const boundary = useRef({ start: true, end: false });
  const refreshEdges = useRef<(() => void) | undefined>(undefined);
  const applyTypography = (doc: Document) => {
    const s = currentSettings.current;
    doc.body.style.setProperty(
      "font-family",
      s.font === "serif" ? "Georgia, serif" : "Arial, sans-serif",
      "important",
    );
    doc.body.style.setProperty("font-size", `${s.fontSize}px`, "important");
    doc.body.style.setProperty(
      "line-height",
      String(s.lineHeight),
      "important",
    );
  };
  const paint = () => {
    const view = rendition.current;
    if (!view) return;
    painted.current.forEach((cfi) => view.annotations.remove(cfi, "highlight"));
    painted.current = [];
    marksRef.current
      .filter((m) => m.anchor.type === "epub" && m.anchor.cfi)
      .forEach((m) => {
        try {
          view.annotations.highlight(
            m.anchor.cfi!,
            {},
            () => editRef.current(m),
            "reading-highlight",
            {
              fill: highlightColors[m.color],
              "fill-opacity": "0.45",
              "mix-blend-mode": "multiply",
            },
          );
          painted.current.push(m.anchor.cfi!);
        } catch {
          /* A malformed location must not prevent reading the edition. */
        }
      });
  };
  currentSettings.current = settings;
  const applyTheme = useCallback((target = rendition.current) => {
    const s = currentSettings.current;
    const css = container.current && getComputedStyle(container.current);
    const colors = [
      css?.getPropertyValue("--reader-bg").trim() || "#fffef8",
      css?.getPropertyValue("--reader-ink").trim() || "#29372e",
    ];
    target?.themes.default({
      body: {
        background: `${colors[0]} !important`,
        color: `${colors[1]} !important`,
        "font-family": `${s.font === "serif" ? "Georgia, serif" : "Arial, sans-serif"} !important`,
        "line-height": `${s.lineHeight} !important`,
      },
      a: { color: "inherit !important" },
    });
    target?.themes.fontSize(`${s.fontSize}px`);
    (
      target?.views() as unknown as
        | {
            forEach(
              callback: (frame: {
                contents?: { document: Document };
                expand: () => void;
              }) => void,
            ): void;
          }
        | undefined
    )?.forEach((frame) => {
      if (frame.contents?.document) applyTypography(frame.contents.document);
      frame.expand();
    });
  }, []);
  useEffect(() => {
    let active = true;
    let stopResize: (() => void) | undefined;
    let stopActivity: (() => void) | undefined;
    let resumeLocation = false;
    let removeEdges = () => {};
    type FrameSelection = {
      watcher: ReturnType<typeof watchReadingSelection>;
      pending?: { text: string; cfi: string };
      dispose: () => void;
    };
    const selections = new Map<Document, FrameSelection>();
    const pruneSelections = () => {
      for (const [doc, entry] of selections) {
        if (!doc.defaultView?.frameElement?.isConnected) {
          entry.dispose();
          selections.delete(doc);
        }
      }
    };
    (async () => {
      try {
        const {
          default: ePub,
          Rendition: EpubRendition,
          EpubCFI,
        } = await import("epubjs");
        const compareCfi = new EpubCFI();
        if (!active || !container.current) return;
        const book = ePub(data.slice(0));
        bookRef.current = book;
        const metadata = (await book.loaded.metadata) as Awaited<
          typeof book.loaded.metadata
        > & { direction?: string };
        if (!active || !container.current) return;
        const lang = normalizeBookLanguage(metadata.language);
        const detected =
          metadata.direction === "rtl" || metadata.direction === "ltr"
            ? metadata.direction
            : lang
              ? languageDirection(lang)
              : fallbackDirection;
        const pageDirection = override ?? detected;
        // epub.js reads the in-memory spine metadata for both the main rendition and curl previews.
        metadata.direction = pageDirection;
        onDirection(detected);
        restoringCfi.current = currentCfi.current;

        const size = () => {
          const el = container.current!;
          const css = getComputedStyle(el);
          return {
            width:
              el.clientWidth -
              parseFloat(css.paddingLeft) -
              parseFloat(css.paddingRight),
            height:
              el.clientHeight -
              parseFloat(css.paddingTop) -
              parseFloat(css.paddingBottom),
          };
        };
        let lastSize = size();
        const view = book.renderTo(container.current, {
          ...lastSize,
          flow:
            currentSettings.current.mode === "scroll"
              ? "scrolled-doc"
              : "paginated",
          spread:
            currentSettings.current.layout === "spread" &&
            currentSettings.current.mode !== "scroll"
              ? "auto"
              : "none",
          minSpreadWidth: 680,
          allowScriptedContent: false,
        });
        rendition.current = view;
        stopActivity = watchReaderActivity((focused) => {
          if (!active || !focused || !resumeLocation) return;
          resumeLocation = false;
          restoringCfi.current = currentCfi.current;
          void view.display(currentCfi.current);
        });
        view.on("displayed", () => {
          if (active) onNavigating?.();
        });
        const prepareFrame = (
          frame: {
            contents?: { document: Document; window: Window };
            expand: () => void;
          },
          previewOnly = false,
        ) => {
          pruneSelections();
          const contents = frame.contents;
          if (!contents) return;
          // epub.js seeks the CFI before its asynchronous content/theme hooks
          // finish. Style and measure now, so it cannot seek using 16px text
          // and then expand to the user's font after choosing the page.
          const doc = contents.document;
          doc.documentElement.dir = pageDirection;
          doc.documentElement.style.direction = pageDirection;
          doc.documentElement.style.touchAction = "pan-y pinch-zoom";
          applyTypography(doc);
          if (!previewOnly && !selections.has(doc)) {
            const skipInput = (e: KeyboardEvent) => {
              if (
                (e.target as Element)?.closest?.(
                  "input,textarea,select,[contenteditable]",
                ) ||
                doc.getSelection()?.toString()
              )
                return;
              frameKey.current(e);
            };
            doc.addEventListener("keydown", skipInput);
            const unsubscribe = installReaderSwipe(
              doc.documentElement,
              pageDirection,
              (action) => navigation.current?.[action](),
              () => active && currentSettings.current.mode !== "flip",
            );
            const entry: FrameSelection = {
              dispose: () => {
                unsubscribe();
                doc.removeEventListener("keydown", skipInput);
                entry.watcher.dispose();
              },
              watcher: watchReadingSelection(contents.document, () => {
                const selected =
                  contents.window.getSelection()?.toString() || "";
                const pending = entry.pending;
                if (
                  active &&
                  contents.window.frameElement?.isConnected &&
                  pending &&
                  selected === pending.text &&
                  !document.querySelector("[data-reader-overlay]")
                ) {
                  selectRef.current({
                    text: selected,
                    anchor: {
                      type: "epub",
                      cfi: pending.cfi,
                      page: currentPage.current,
                    },
                  });
                }
              }),
            };
            selections.set(contents.document, entry);
          }
          // Some editions place accessible image captions at left:-999em.
          // epub.js measures their text range as hundreds of blank columns.
          // Keep those captions in the accessibility tree, clipped in place.
          for (const element of contents.document.body.querySelectorAll<HTMLElement>(
            "*",
          )) {
            const css = contents.window.getComputedStyle(element);
            if (
              css.position !== "absolute" ||
              parseFloat(css.left) >= -1000 ||
              !Number.isFinite(parseFloat(css.left))
            )
              continue;
            for (const [property, value] of Object.entries({
              left: contents.window.getComputedStyle(contents.document.body)
                .paddingLeft,
              top: contents.window.getComputedStyle(contents.document.body)
                .paddingTop,
              width: "1px",
              height: "1px",
              "font-size": "0",
              "line-height": "0",
              margin: "0",
              overflow: "hidden",
              "clip-path": "inset(50%)",
            }))
              element.style.setProperty(property, value, "important");
          }
          frame.expand();
        };
        view.hooks.render.register(
          (frame: Parameters<typeof prepareFrame>[0]) => prepareFrame(frame),
        );
        view.hooks.unloaded.register(
          (frame: { contents?: { document: Document } }) => {
            const doc = frame.contents?.document;
            if (doc) {
              selections.get(doc)?.dispose();
              selections.delete(doc);
            }
          },
        );
        view.on(
          "selected",
          (cfi: string, contents: { window: Window; document: Document }) => {
            const text = contents.window.getSelection()?.toString() || "";
            if (
              text.trim() &&
              text.length <= MAX_QUOTE_LENGTH &&
              !document.querySelector("[data-reader-overlay]")
            ) {
              const entry = selections.get(contents.document);
              if (entry) {
                entry.pending = { text, cfi };
                entry.watcher.schedule();
              }
            }
          },
        );
        const scrollViewport = () =>
          currentSettings.current.mode === "scroll"
            ? container.current?.querySelector<HTMLElement>(".epub-container")
            : null;
        view.on(
          "relocated",
          (loc: {
            start: {
              cfi: string;
              href: string;
              index: number;
              displayed: { page: number; total: number };
            };
            end: { cfi: string };
            atEnd: boolean;
            atStart: boolean;
          }) => {
            if (!active) return;
            if (!readerCanInteract()) {
              resumeLocation = true;
              return;
            }
            const anchor = restoringCfi.current || currentCfi.current;
            const containsAnchor =
              !!anchor &&
              compareCfi.compare(loc.start.cfi, anchor) <= 0 &&
              compareCfi.compare(anchor, loc.end.cfi) <= 0;
            // Resizing/typography can emit an intermediate location before
            // display(anchor) finishes. Never save that unrelated passage.
            if (restoringCfi.current && !containsAnchor) return;
            restoringCfi.current = undefined;
            pruneSelections();
            currentPage.current = loc.start.displayed.page - 1;
            // Retain the exact passage while it is still on the visible page.
            // Repeated fullscreen/font changes must not round it backwards.
            currentCfi.current = containsAnchor ? anchor : loc.start.cfi;
            const viewport = scrollViewport();
            const canScrollNext =
              viewport &&
              viewport.scrollTop + viewport.clientHeight <
                viewport.scrollHeight - 1;
            const canScrollPrev = viewport && viewport.scrollTop > 1;
            boundary.current = {
              start: !!loc.atStart && !canScrollPrev,
              end: !!loc.atEnd && !canScrollNext,
            };
            refreshEdges.current?.();
            const length =
              (book.spine as unknown as { length: number }).length || 1;
            const withinChapter = viewport
              ? Math.max(0, viewport.scrollTop) /
                Math.max(1, viewport.scrollHeight)
              : (loc.start.displayed.page - 1) /
                Math.max(1, loc.start.displayed.total);
            const fraction = (loc.start.index + withinChapter) / length;
            onProgress({
              position: loc.start.displayed.page - 1,
              total: loc.start.displayed.total,
              cfi: currentCfi.current,
              chapterId: chapterAtHref(chaptersRef.current, loc.start.href)?.id,
              chapterTitle: chapterAtHref(chaptersRef.current, loc.start.href)
                ?.title,
              percent: boundary.current.end
                ? 100
                : Math.min(99, fraction * 100),
              updatedAt: Date.now(),
            });
          },
        );
        // Imported EPUBs are untrusted: iframe scripting remains disabled.
        const preview = async (dir: "next" | "prev", signal?: AbortSignal) => {
          signal?.throwIfAborted();
          if (
            !container.current ||
            !currentCfi.current ||
            (dir === "next" ? boundary.current.end : boundary.current.start)
          )
            return null;
          const stage = previewStage(container.current);
          const shadow = new EpubRendition(book, {
            ...size(),
            flow: "paginated",
            spread:
              currentSettings.current.layout === "spread" ? "auto" : "none",
            minSpreadWidth: 680,
            allowScriptedContent: false,
          });
          try {
            shadow.hooks.render.register(
              (frame: Parameters<typeof prepareFrame>[0]) =>
                prepareFrame(frame, true),
            );
            await shadow.attachTo(stage);
            signal?.throwIfAborted();
            applyTheme(shadow);
            await shadow.display(currentCfi.current);
            signal?.throwIfAborted();
            await (dir === "next" ? shadow.next() : shadow.prev());
            await pageFrame();
            return await capturePage(stage, signal);
          } finally {
            shadow.destroy();
            stage.remove();
          }
        };
        const move = (dir: "next" | "prev") => {
          if (
            !active ||
            !readerCanInteract() ||
            (dir === "next" ? boundary.current.end : boundary.current.start)
          )
            return;
          restoringCfi.current = undefined;
          const viewport = scrollViewport();
          if (viewport) {
            // In scrolled-doc flow epub.js next/prev jump a whole spine item.
            const top = viewport.scrollTop;
            viewport.scrollTop +=
              (dir === "next" ? 1 : -1) *
              Math.max(1, viewport.clientHeight - 24);
            if (Math.abs(top - viewport.scrollTop) > 1) {
              void view.reportLocation();
              return;
            }
          }
          onNavigating?.();
          return dir === "next" ? view.next() : view.prev();
        };
        refreshEdges.current = () => {
          removeEdges();
          removeEdges = installPageGestures(
            container.current,
            currentSettings.current,
            pageDirection === "rtl",
            preview,
            move,
            (dir) =>
              !(dir === "next" ? boundary.current.end : boundary.current.start),
          );
        };
        navigation.current = {
          next: () => {
            void turnPage(
              container.current,
              currentSettings.current,
              "next",
              () => move("next"),
              pageDirection === "rtl",
              preview,
            );
          },
          prev: () => {
            void turnPage(
              container.current,
              currentSettings.current,
              "prev",
              () => move("prev"),
              pageDirection === "rtl",
              preview,
            );
          },
        };
        await book.ready;
        if (!active) return;
        const toc = await book.loaded.navigation;
        chaptersRef.current = epubChapters(
          toc.toc,
          (
            book.spine as unknown as {
              spineItems: { href: string; idref?: string }[];
            }
          ).spineItems,
        );
        onChapters?.(chaptersRef.current);
        applyTheme();
        await view.display(currentCfi.current);
        paint();
        refreshEdges.current();
        if (!active) return;
        stopResize = observeReaderSize(container.current, () => {
          if (!container.current) return;
          const nextSize = size();
          if (
            nextSize.width === lastSize.width &&
            nextSize.height === lastSize.height
          )
            return;
          lastSize = nextSize;
          restoringCfi.current = currentCfi.current;
          // epub.js supports this third argument, though its bundled .d.ts
          // omits it. Pin resize to our passage instead of a transient location.
          (
            view as Rendition & {
              resize(width: number, height: number, cfi?: string): void;
            }
          ).resize(nextSize.width, nextSize.height, currentCfi.current);
        });
      } catch (e) {
        if (active)
          onError(
            e instanceof Error ? e.message : "The EPUB could not be opened.",
          );
      }
    })();
    return () => {
      active = false;
      stopResize?.();
      stopActivity?.();
      removeEdges();
      selections.forEach((entry) => entry.dispose());
      selections.clear();
      refreshEdges.current = undefined;
      rendition.current?.destroy();
      bookRef.current?.destroy();
      rendition.current = null;
      navigation.current = null;
    };
  }, [data, fallbackDirection, override]);
  useEffect(() => {
    paint();
    refreshEdges.current?.();
  }, [marks]);
  useEffect(() => {
    refreshEdges.current?.();
  }, [settings]);
  useEffect(() => {
    const view = rendition.current;
    if (!view) return;
    const cfi = currentCfi.current;
    restoringCfi.current = cfi;
    view.flow(settings.mode === "scroll" ? "scrolled-doc" : "paginated");
    view.spread(
      settings.layout === "spread" && settings.mode !== "scroll"
        ? "auto"
        : "none",
      680,
    );
    if (cfi) void view.display(cfi);
  }, [settings.mode, settings.layout]);
  useEffect(() => {
    applyTheme();
  }, [palette, settings.theme, applyTheme]);
  useEffect(() => {
    const cfi = currentCfi.current;
    restoringCfi.current = cfi;
    applyTheme();
    if (cfi) void rendition.current?.display(cfi);
  }, [settings.fontSize, settings.lineHeight, settings.font, applyTheme]);
  useEffect(() => {
    if (jump?.cfi || jump?.href) {
      onNavigating?.();
      restoringCfi.current = jump.cfi;
      currentCfi.current = jump.cfi;
      void rendition.current?.display(jump.cfi || jump.href);
    }
  }, [jump]);
  return <div className="epub-reader" dir={direction} ref={container} />;
}

function PdfViewer({
  data,
  language,
  url,
  settings,
  initial,
  onProgress,
  navigation,
  jump,
  onError,
  marks,
  onSelect,
  onEdit,
  onChapters,
  direction = "ltr",
}: ViewerProps & {
  language: Language;
  data?: ArrayBuffer | Blob;
  url?: string;
  onError: (s: string) => void;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pdfChapters, setPdfChapters] = useState<ReaderChapter[]>([]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let task: { destroy: () => Promise<void> } | undefined;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        let transport:
          | InstanceType<typeof pdfjs.PDFDataRangeTransport>
          | undefined;
        if (data instanceof Blob || (!data && url)) {
          const readRange = async (start: number, end: number) => {
            controller.signal.throwIfAborted();
            return data instanceof Blob
              ? {
                  bytes: new Uint8Array(
                    await data.slice(start, end).arrayBuffer(),
                  ),
                  size: data.size,
                }
              : readerFileChunk(url!, start, end, controller.signal);
          };
          const first = await readRange(0, 262144);
          if (!active) return;
          class BookRanges extends pdfjs.PDFDataRangeTransport {
            requestDataRange(begin: number, end: number) {
              void (async () => {
                try {
                  const bytes = new Uint8Array(end - begin);
                  for (let at = begin; at < end; at += 1024 * 1024) {
                    const chunk = await readRange(
                      at,
                      Math.min(at + 1024 * 1024, end),
                    );
                    bytes.set(chunk.bytes, at - begin);
                  }
                  if (active) this.onDataRange(begin, bytes);
                } catch (e) {
                  if (active)
                    onError(
                      e instanceof Error
                        ? e.message
                        : "The PDF pages could not be loaded.",
                    );
                }
              })();
            }
            abort() {
              controller.abort();
            }
          }
          transport = new BookRanges(
            first.size,
            first.bytes,
            first.bytes.length === first.size,
          );
        }
        const loading = pdfjs.getDocument({
          ...(data instanceof ArrayBuffer
            ? { data: data.slice(0) }
            : {
                range: transport,
                disableAutoFetch: true,
                disableStream: true,
                rangeChunkSize: 262144,
              }),
          wasmUrl: new URL("/pdfjs/wasm/", window.location.href).href,
          standardFontDataUrl: new URL(
            "/pdfjs/standard_fonts/",
            window.location.href,
          ).href,
          cMapUrl: new URL("/pdfjs/cmaps/", window.location.href).href,
          cMapPacked: true,
          useSystemFonts: false,
        });
        task = loading;
        const document = await loading.promise;
        if (active) {
          setPdf(document);
          void (async () => {
            const chapters: ReaderChapter[] = [];
            const walk = async (
              items: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>,
              depth: number,
            ) => {
              if (!items || depth > 12) return;
              for (const item of items) {
                if (chapters.length >= 500 || !active) break;
                try {
                  const dest =
                    typeof item.dest === "string"
                      ? await document.getDestination(item.dest)
                      : item.dest;
                  const page =
                    dest &&
                    (typeof dest[0] === "number"
                      ? dest[0]
                      : await document.getPageIndex(dest[0]));
                  if (
                    typeof page === "number" &&
                    page >= 0 &&
                    page < document.numPages
                  )
                    chapters.push({
                      id: `pdf:${page}:${chapters.length}`,
                      title: item.title,
                      page,
                      depth,
                    });
                } catch {
                  /* An invalid outline entry must not prevent reading. */
                }
                await walk(item.items, depth + 1);
              }
            };
            await walk(await document.getOutline(), 0);
            if (active) {
              setPdfChapters(chapters);
              onChapters?.(chapters);
            }
          })().catch(() => {
            if (active) onChapters?.([]);
          });
        }
      } catch (e) {
        if (active)
          onError(
            e instanceof Error ? e.message : "The PDF could not be opened.",
          );
      }
    })();
    return () => {
      active = false;
      controller.abort();
      void task?.destroy();
    };
  }, [data, url]);
  return pdf ? (
    <PdfPages
      pdf={pdf}
      language={language}
      direction={direction}
      settings={settings}
      initial={initial}
      jump={jump}
      navigation={navigation}
      onProgress={onProgress}
      marks={marks}
      onSelect={onSelect}
      onEdit={onEdit}
      onError={onError}
      chapters={pdfChapters}
    />
  ) : (
    <div className="pdf-reader">
      <span className="pdf-loading" role="status" aria-label="Loading PDF">
        <CircleNotch className="spin" size={30} />
      </span>
    </div>
  );
}
