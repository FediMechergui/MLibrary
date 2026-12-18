import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Scan, Plus, Minus, ArrowsInSimple } from "@phosphor-icons/react";
import type {
  Bookmark,
  Language,
  Progress,
  ReaderChapter,
  ReaderSelection,
  ReaderSettings,
  ReadingAnchor,
  ReadingMark,
} from "../types";
import { paintTextMarks } from "../lib/selection";
import { watchReadingSelection } from "../lib/selection-settler";
import { combinePassages, MAX_QUOTE_LENGTH } from "../lib/reader-collection";
import { observeReaderSize, readerCanInteract } from "../lib/reader-activity";
import {
  capturePage,
  installPageGestures,
  previewStage,
  turnPage,
  waitForPage,
} from "../lib/page-curl";
import { studioText } from "../lib/studio-i18n";
import { ScanQuote } from "./ScanQuote";
import { readingViewsText } from "../lib/reading-views-i18n";
import { renderPdfPage, releasePdfCache } from "../lib/pdf-render-cache";
import { experienceText } from "../lib/experience-i18n";
import { observePdfPage } from "../lib/pdf-visibility";
import { installReaderSwipe } from "../lib/reader-swipe";

type Props = {
  pdf: PDFDocumentProxy;
  settings: ReaderSettings;
  language: Language;
  direction: "ltr" | "rtl";
  initial?: Progress;
  jump: Bookmark | null;
  marks: ReadingMark[];
  chapters: ReaderChapter[];
  navigation: React.RefObject<{ next: () => void; prev: () => void } | null>;
  onProgress: (p: Progress) => void;
  onSelect: (p: ReaderSelection) => void;
  onEdit: (p: ReadingMark) => void;
  onError: (message: string) => void;
};

function PageSurface({
  pdf,
  page,
  width,
  height,
  fit,
  zoom,
  scrollRoot,
  marks,
  onEdit,
  onReady,
  onScan,
  onError,
  language,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  width: number;
  height: number;
  fit: boolean;
  zoom: number;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  marks: ReadingMark[];
  language: Language;
  onEdit: Props["onEdit"];
  onReady: (page: number) => void;
  onError: Props["onError"];
  onScan: (page: number, canvas: HTMLCanvasElement) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    text = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(fit),
    [ready, setReady] = useState(false);
  // Off-screen sheets retain their actual aspect ratio. Recalculate even the
  // placeholders on resize/zoom so a distant bookmark stays in the same place.
  const [base, setBase] = useState<{ width: number; height: number }>();
  const scale = base
    ? zoom *
      Math.min(2, width / base.width, fit ? height / base.height : Infinity)
    : 1;
  const size = base
    ? { width: base.width * scale, height: base.height * scale }
    : {
        width: width * zoom,
        height: Math.min(fit ? height : Infinity, width * Math.SQRT2) * zoom,
      };
  const latest = useRef({ onReady, onError });
  latest.current = { onReady, onError };
  useEffect(() => {
    if (box.current && scrollRoot.current)
      return observePdfPage(box.current, scrollRoot.current, setVisible);
  }, [scrollRoot]);
  useEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    let active = true,
      layer: { cancel: () => void } | undefined;
    const controller = new AbortController();
    const bitmap = canvas.current;
    setReady(false);
    void (async () => {
      try {
        // Set dimensions in the overscan region before rasterization finishes.
        const source = await pdf.getPage(page + 1),
          geometry = source.getViewport({ scale: 1 });
        if (!active) return;
        setBase((previous) =>
          previous?.width === geometry.width &&
          previous.height === geometry.height
            ? previous
            : { width: geometry.width, height: geometry.height },
        );
        const rendered = await renderPdfPage(
          pdf,
          page,
          width,
          height,
          fit,
          zoom,
          controller.signal,
        );
        const { viewport, ratio } = rendered;
        if (!active || !canvas.current || !text.current) return;
        const image = canvas.current;
        image.width = Math.ceil(viewport.width * ratio);
        image.height = Math.ceil(viewport.height * ratio);
        image.style.width = `${viewport.width}px`;
        image.style.height = `${viewport.height}px`;
        image.getContext("2d")!.drawImage(rendered.canvas, 0, 0);
        image.dataset.renderSource = rendered.cached ? "cache" : "render";
        if (!active || !text.current) return;
        const { TextLayer } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (!active) return;
        text.current.replaceChildren();
        const task = new TextLayer({
          textContentSource: rendered.text,
          container: text.current,
          viewport,
        });
        layer = task;
        await task.render();
        if (active) {
          setReady(true);
          latest.current.onReady(page);
        }
      } catch (error) {
        if (
          active &&
          !(
            error instanceof Error &&
            error.name === "RenderingCancelledException"
          )
        )
          latest.current.onError(
            error instanceof Error
              ? error.message
              : "Could not display the PDF page.",
          );
      }
    })();
    return () => {
      active = false;
      controller.abort();
      layer?.cancel();
      if (bitmap && !bitmap.isConnected) bitmap.width = bitmap.height = 0;
    };
  }, [pdf, page, width, height, fit, visible, zoom]);
  useEffect(() => {
    if (!ready || !text.current) return;
    const highlights = marks.filter(
      (m) => m.anchor.type === "pdf" && m.anchor.page === page && !m.anchor.ocr,
    );
    if (highlights.length || text.current.querySelector("mark[data-mark]"))
      paintTextMarks(text.current, highlights);
  }, [marks, ready, page]);
  return (
    <section
      className="pdf-sheet"
      data-pdf-page={page}
      ref={box}
      style={{ minHeight: size.height, overflowAnchor: fit ? "none" : "auto" }}
    >
      <div
        className="pdf-page"
        style={
          {
            width: size.width,
            height: size.height,
            "--total-scale-factor": scale,
          } as React.CSSProperties
        }
      >
        {visible && (
          <>
            <canvas ref={canvas} aria-label={`PDF page ${page + 1}`} />
            <div
              ref={text}
              className="textLayer"
              data-reading-text
              data-offset="0"
              data-pdf-text-page={page}
              onClick={(event) => {
                const id = (event.target as HTMLElement).closest<HTMLElement>(
                  "[data-mark]",
                )?.dataset.mark;
                const mark = marks.find((m) => m.id === id);
                if (mark && !window.getSelection()?.toString()) onEdit(mark);
              }}
            />
          </>
        )}
      </div>
      {ready && (
        <button
          className="button secondary scan-page-button"
          aria-label={studioText(language)("scan")}
          aria-describedby={`pdf-page-number-${page}`}
          onClick={() => canvas.current && onScan(page, canvas.current)}
        >
          <Scan size={18} />
          {studioText(language)("scan")} · {page + 1}
        </button>
      )}
      <small className="pdf-page-number" id={`pdf-page-number-${page}`}>
        {page + 1}
      </small>
    </section>
  );
}

export function PdfPages(props: Props) {
  const {
    pdf,
    settings,
    initial,
    jump,
    navigation,
    onProgress,
    onSelect,
    onEdit,
    marks,
    language,
    direction,
    chapters,
    onError,
  } = props;
  useEffect(() => () => releasePdfCache(pdf), [pdf]);
  const root = useRef<HTMLDivElement>(null),
    rendered = useRef(new Set<number>());
  const [index, setIndex] = useState(
    Math.max(0, Math.min(pdf.numPages - 1, initial?.position || 0)),
  );
  const [size, setSize] = useState({ width: 700, height: 700 });
  const [zoom, setZoom] = useState(1),
    [pinching, setPinching] = useState(false);
  const zoomRef = useRef(zoom),
    contentRoot = useRef<HTMLDivElement>(null);
  zoomRef.current = zoom;
  const zoomCopy = readingViewsText(language);
  const copy = experienceText(language);
  const [pageDraft, setPageDraft] = useState(String(index + 1));
  useEffect(() => setPageDraft(String(index + 1)), [index]);
  const suppressSelection = useRef(0);
  const zoomAnchor = useRef<{
    page: number;
    x: number;
    y: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const changeZoom = (value: number, point?: { x: number; y: number }) => {
    const next = Math.round(Math.max(0.5, Math.min(3, value)) * 100) / 100;
    const viewport = root.current;
    if (!viewport || next === zoomRef.current) return;
    const bounds = viewport.getBoundingClientRect();
    const clientX = point?.x ?? bounds.x + bounds.width / 2;
    const clientY = point?.y ?? bounds.y + bounds.height / 2;
    const hit = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-pdf-page]");
    const sheet =
      (hit && viewport.contains(hit) ? hit : null) ||
      viewport.querySelector<HTMLElement>(`[data-pdf-page="${index}"]`) ||
      viewport.querySelector<HTMLElement>("[data-pdf-page]");
    if (sheet) {
      const b = sheet.getBoundingClientRect();
      zoomAnchor.current = {
        page: Number(sheet.dataset.pdfPage),
        x: Math.max(0, Math.min(1, (clientX - b.x) / b.width)),
        y: Math.max(0, Math.min(1, (clientY - b.y) / b.height)),
        clientX: clientX - bounds.x,
        clientY: clientY - bounds.y,
      };
    }
    getSelection()?.removeAllRanges();
    suppressSelection.current = Math.max(
      suppressSelection.current,
      Date.now() + 100,
    );
    setZoom(next);
  };
  const zoomAction = useRef(changeZoom);
  zoomAction.current = changeZoom;
  const pageReady = useCallback(
    (page: number) => {
      if (settings.mode === "flip") rendered.current.add(page);
    },
    [settings.mode],
  );
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current,
      viewport = root.current;
    if (!anchor || !viewport) return;
    zoomAnchor.current = null;
    const sheet = viewport.querySelector<HTMLElement>(
      `[data-pdf-page="${anchor.page}"]`,
    );
    if (!sheet) return;
    const b = sheet.getBoundingClientRect(),
      r = viewport.getBoundingClientRect();
    viewport.scrollLeft += b.x + anchor.x * b.width - r.x - anchor.clientX;
    viewport.scrollTop += b.y + anchor.y * b.height - r.y - anchor.clientY;
  }, [zoom]);
  useEffect(() => {
    const viewport = root.current;
    if (!viewport) return;
    let gesture: {
      distance: number;
      zoom: number;
      target: number;
      point: { x: number; y: number };
    } | null = null;
    const distance = (touches: TouchList) =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
      );
    const start = (event: TouchEvent) => {
      if (
        event.touches.length !== 2 ||
        !readerCanInteract() ||
        document.querySelector("[data-reader-overlay]")
      )
        return;
      event.preventDefault();
      // Single-finger scrolling needs no blocking touchmove handler.
      viewport.addEventListener("touchmove", move, { passive: false });
      const point = {
        x: (event.touches[0].clientX + event.touches[1].clientX) / 2,
        y: (event.touches[0].clientY + event.touches[1].clientY) / 2,
      };
      gesture = {
        distance: distance(event.touches),
        zoom: zoomRef.current,
        target: zoomRef.current,
        point,
      };
      getSelection()?.removeAllRanges();
      suppressSelection.current = Infinity;
      setPinching(true);
      if (contentRoot.current) {
        const b = contentRoot.current.getBoundingClientRect();
        contentRoot.current.style.transformOrigin = `${point.x - b.x}px ${point.y - b.y}px`;
      }
    };
    const move = (event: TouchEvent) => {
      if (!gesture || event.touches.length !== 2) return;
      event.preventDefault();
      gesture.target = Math.max(
        0.5,
        Math.min(
          3,
          (gesture.zoom * distance(event.touches)) /
            Math.max(1, gesture.distance),
        ),
      );
      if (contentRoot.current)
        contentRoot.current.style.transform = `scale(${gesture.target / gesture.zoom})`;
    };
    const finish = (event: TouchEvent) => {
      if (!gesture || event.touches.length >= 2) return;
      viewport.removeEventListener("touchmove", move);
      if (contentRoot.current) contentRoot.current.style.transform = "";
      const value = gesture;
      gesture = null;
      suppressSelection.current = Date.now() + 600;
      setPinching(false);
      if (event.type !== "touchcancel")
        zoomAction.current(value.target, value.point);
    };
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomAction.current(zoomRef.current * (event.deltaY < 0 ? 1.1 : 1 / 1.1), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    viewport.addEventListener("touchstart", start, { passive: false });
    viewport.addEventListener("touchend", finish);
    viewport.addEventListener("touchcancel", finish);
    viewport.addEventListener("wheel", wheel, { passive: false });
    return () => {
      viewport.removeEventListener("touchstart", start);
      viewport.removeEventListener("touchmove", move);
      viewport.removeEventListener("touchend", finish);
      viewport.removeEventListener("touchcancel", finish);
      viewport.removeEventListener("wheel", wheel);
    };
  }, []);
  const [scan, setScan] = useState<{
    page: number;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const scrolling = settings.mode === "scroll",
    spread = !scrolling && settings.layout === "spread" && size.width >= 640,
    step = spread ? 2 : 1;
  const current = Math.floor(index / step) * step;
  const width = (size.width - (spread ? 24 : 0)) / step;
  useEffect(() => {
    if (scrolling || current + step >= pdf.numPages) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void renderPdfPage(
        pdf,
        current + step,
        width,
        size.height,
        true,
        zoom,
        controller.signal,
      ).catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pdf, current, step, width, size.height, scrolling, zoom]);
  useEffect(() => {
    if (!root.current) return;
    return observeReaderSize(root.current, () => {
      if (root.current)
        setSize((previous) => {
          const width = root.current!.clientWidth - 32,
            height = root.current!.clientHeight - 32;
          return previous.width === width && previous.height === height
            ? previous
            : { width, height };
        });
    });
  }, []);
  const chapterOrder = useMemo(
    () => [...chapters].sort((a, b) => (b.page || 0) - (a.page || 0)),
    [chapters],
  );
  useEffect(() => {
    const chapter = chapterOrder.find((c) => (c.page || 0) <= current);
    onProgress({
      position: current,
      total: pdf.numPages,
      percent:
        current + step >= pdf.numPages
          ? 100
          : (current / (pdf.numPages - 1)) * 100,
      chapterId: chapter?.id,
      chapterTitle: chapter?.title,
      updatedAt: Date.now(),
    });
  }, [current, step, pdf, onProgress, chapterOrder]);
  const pinnedScroll = useRef<number | null>(null);
  const scrollToSheet = (page: number) => {
    const viewport = root.current;
    const sheet = contentRoot.current?.children.item(page);
    if (!viewport || !sheet) return;
    // Move only this viewport. scrollIntoView can also move the reader shell
    // or reset the zoomed horizontal pan, particularly for RTL documents.
    viewport.scrollTop +=
      sheet.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    pinnedScroll.current = viewport.scrollTop;
  };
  const commit = async (target: number) => {
    const next =
      Math.floor(Math.max(0, Math.min(pdf.numPages - 1, target)) / step) * step;
    setIndex(next);
    if (scrolling) scrollToSheet(next);
    else if (next !== current) {
      rendered.current.clear();
      root.current?.scrollTo(0, 0);
      if (settings.mode === "flip" && zoom <= 1)
        await waitForPage(() => rendered.current.has(next), root.current);
    }
  };
  const preview = async (dir: "next" | "prev", signal?: AbortSignal) => {
    const target = current + (dir === "next" ? step : -step);
    if (!root.current || target < 0 || target >= pdf.numPages) return null;
    const stage = previewStage(root.current);
    const row = document.createElement("div");
    row.className = spread ? "pdf-spread" : "pdf-single";
    row.dir = direction;
    stage.append(row);
    try {
      for (let at = target; at < Math.min(pdf.numPages, target + step); at++) {
        const rendered = await renderPdfPage(
          pdf,
          at,
          width,
          size.height,
          true,
          zoom,
          signal || AbortSignal.timeout(15000),
        );
        const { viewport } = rendered;
        const image = document.createElement("canvas");
        image.width = rendered.canvas.width;
        image.height = rendered.canvas.height;
        image.style.width = `${viewport.width}px`;
        image.style.height = `${viewport.height}px`;
        image.getContext("2d")!.drawImage(rendered.canvas, 0, 0);
        row.append(image);
      }
      return await capturePage(stage, signal);
    } finally {
      row.querySelectorAll("canvas").forEach((canvas) => {
        canvas.width = canvas.height = 0;
      });
      stage.remove();
    }
  };
  useEffect(
    () =>
      pinching || zoom > 1
        ? () => {}
        : installPageGestures(
            root.current,
            settings,
            direction === "rtl",
            preview,
            (dir) => commit(current + (dir === "next" ? step : -step)),
            (dir) =>
              !scan &&
              (dir === "next" ? current + step < pdf.numPages : current > 0),
          ),
    [current, step, settings, scan, size, pdf, direction, zoom, pinching],
  );
  useLayoutEffect(() => {
    const go = (dir: "next" | "prev") => {
      if (
        scan ||
        pinching ||
        (dir === "next" ? current + step >= pdf.numPages : current === 0)
      )
        return;
      void turnPage(
        root.current,
        zoom > 1 ? { ...settings, mode: "page" } : settings,
        dir,
        () => commit(current + (dir === "next" ? step : -step)),
        direction === "rtl",
        preview,
      );
    };
    navigation.current = { next: () => go("next"), prev: () => go("prev") };
  }, [
    current,
    step,
    settings,
    size,
    scan,
    pinching,
    direction,
    navigation,
    zoom,
  ]);
  useEffect(() => {
    const viewport = root.current;
    if (!viewport || settings.mode === "flip" || scan || pinching || zoom > 1)
      return;
    return installReaderSwipe(
      viewport,
      direction,
      (dir) => navigation.current?.[dir](),
      () =>
        zoomRef.current <= 1 &&
        Date.now() >= suppressSelection.current &&
        Math.abs(viewport.scrollLeft) <= 1 &&
        viewport.scrollWidth <= viewport.clientWidth + 1,
    );
  }, [direction, settings.mode, navigation, scan, pinching, zoom]);
  useLayoutEffect(() => {
    if (scrolling) scrollToSheet(current);
    else root.current?.scrollTo(0, 0);
  }, [scrolling, pdf, width]);
  useEffect(() => {
    if (jump) void commit(jump.position);
  }, [jump]);
  useEffect(() => {
    if (!scrolling || !root.current) return;
    const viewport = root.current;
    const visiblePages = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const n = Number((entry.target as HTMLElement).dataset.pdfPage);
          if (entry.isIntersecting) visiblePages.add(n);
          else visiblePages.delete(n);
        }
        if (!readerCanInteract() || !visiblePages.size) return;
        // An explicit jump to a short final page can leave the preceding
        // page in view. Keep the exact target until the reader scrolls.
        if (
          pinnedScroll.current !== null &&
          Math.abs(viewport.scrollTop - pinnedScroll.current) < 1
        )
          return;
        pinnedScroll.current = null;
        setIndex(Math.min(...visiblePages));
      },
      {
        root: viewport,
        rootMargin: `0px 0px -${Math.floor(viewport.clientHeight * 0.65)}px 0px`,
        threshold: 0,
      },
    );
    root.current
      .querySelectorAll("[data-pdf-page]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [scrolling, pdf, size.height]);
  const capture = () => {
    const selection = document.getSelection();
    if (
      !root.current ||
      !selection ||
      selection.isCollapsed ||
      !selection.rangeCount ||
      scan ||
      Date.now() < suppressSelection.current ||
      document.querySelector("[data-reader-overlay]")
    )
      return;
    const range = selection.getRangeAt(0);
    if (
      !root.current.contains(range.startContainer) ||
      !root.current.contains(range.endContainer)
    )
      return;
    const fragments: ReaderSelection[] = [];
    root.current
      .querySelectorAll<HTMLElement>("[data-pdf-text-page]")
      .forEach((layer) => {
        if (!range.intersectsNode(layer)) return;
        const part = document.createRange();
        part.selectNodeContents(layer);
        if (layer.contains(range.startContainer))
          part.setStart(range.startContainer, range.startOffset);
        if (layer.contains(range.endContainer))
          part.setEnd(range.endContainer, range.endOffset);
        const text = part.cloneContents().textContent || "";
        if (!text.trim()) return;
        const prefix = document.createRange();
        prefix.selectNodeContents(layer);
        prefix.setEnd(part.startContainer, part.startOffset);
        const start = prefix.toString().length;
        fragments.push({
          text,
          anchor: {
            type: "pdf",
            page: Number(layer.dataset.pdfTextPage),
            start,
            end: start + text.length,
          },
        });
      });
    try {
      const value =
        fragments.length === 1 ? fragments[0] : combinePassages(fragments);
      if (value && value.text.length <= MAX_QUOTE_LENGTH) onSelect(value);
    } catch {
      /* Oversized selections are not saved. */
    }
  };
  const captureRef = useRef(capture);
  captureRef.current = capture;
  useEffect(() => {
    return watchReadingSelection(document, () => captureRef.current()).dispose;
  }, []);
  const crop = async (
    region: NonNullable<ReadingAnchor["region"]>,
    signal: AbortSignal,
  ) => {
    const page = await pdf.getPage(scan!.page + 1);
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 }),
      viewport = page.getViewport({
        scale: Math.min(
          4,
          2400 /
            Math.max(base.width * region.width, base.height * region.height),
        ),
      });
    const output = document.createElement("canvas");
    output.width = Math.max(1, Math.round(viewport.width * region.width));
    output.height = Math.max(1, Math.round(viewport.height * region.height));
    const task = page.render({
      canvas: output,
      viewport,
      transform: [
        1,
        0,
        0,
        1,
        -viewport.width * region.x,
        -viewport.height * region.y,
      ],
    });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await task.promise;
      signal.throwIfAborted();
      return output;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  };
  // In continuous mode a progress tick or page-number edit must not rebuild
  // hundreds of mounted page slots. Each sheet tracks its own visibility.
  const first = scrolling ? 0 : current;
  const count = scrolling ? pdf.numPages : Math.min(step, pdf.numPages - first);
  const pages = useMemo(
    () =>
      Array.from({ length: count }, (_, offset) => (
        <PageSurface
          key={first + offset}
          pdf={pdf}
          page={first + offset}
          width={width}
          height={size.height}
          fit={!scrolling}
          zoom={zoom}
          scrollRoot={root}
          marks={marks}
          language={language}
          onEdit={onEdit}
          onReady={pageReady}
          onScan={(page, canvas) => setScan({ page, canvas })}
          onError={onError}
        />
      )),
    [
      first,
      count,
      pdf,
      width,
      size.height,
      scrolling,
      zoom,
      marks,
      language,
      onEdit,
      pageReady,
      onError,
    ],
  );
  return (
    <div className="pdf-reader-shell">
      <div className="pdf-zoom-toolbar" role="group" aria-label={zoomCopy.zoom}>
        <form
          className="pdf-jump"
          onSubmit={(e) => {
            e.preventDefault();
            const target = Number(pageDraft);
            if (
              Number.isInteger(target) &&
              target > 0 &&
              target <= pdf.numPages
            )
              void commit(target - 1);
          }}
        >
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max={pdf.numPages}
            aria-label={copy.pages}
            value={pageDraft}
            onChange={(e) => setPageDraft(e.target.value)}
          />
          <span>
            {copy.of} {pdf.numPages}
          </span>
          <button type="submit">{copy.go}</button>
        </form>
        <button
          className="icon-button"
          aria-label={zoomCopy.zoomOut}
          disabled={zoom <= 0.5}
          onClick={() => changeZoom(zoom - 0.25)}
        >
          <Minus size={18} />
        </button>
        <output aria-live="polite">{Math.round(zoom * 100)}%</output>
        <button
          className="icon-button"
          aria-label={zoomCopy.zoomIn}
          disabled={zoom >= 3}
          onClick={() => changeZoom(zoom + 0.25)}
        >
          <Plus size={18} />
        </button>
        <button
          className="button secondary"
          aria-label={zoomCopy.fit}
          title={zoomCopy.fit}
          onClick={() => changeZoom(1)}
        >
          <ArrowsInSimple size={18} />
          <span className="pdf-fit-label">{zoomCopy.fit}</span>
        </button>
      </div>
      <div
        className={`pdf-reader mode-${settings.mode}${zoom > 1 ? " is-zoomed" : ""}`}
        ref={root}
        dir={direction}
        style={{ touchAction: zoom > 1 ? "pan-x pan-y" : "pan-y" }}
      >
        <div
          ref={contentRoot}
          className={spread ? "pdf-spread" : "pdf-single"}
          dir={direction}
        >
          {pages}
        </div>
        {scan && (
          <ScanQuote
            preview={scan.canvas}
            language={language}
            page={scan.page}
            onCrop={crop}
            onSelect={onSelect}
            onClose={() => setScan(null)}
          />
        )}
      </div>
    </div>
  );
}
