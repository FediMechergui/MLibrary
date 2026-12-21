import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  BookOpen,
  ArrowLeft,
  ArrowUpRight,
  UploadSimple,
} from "@phosphor-icons/react";
import type { BookContent, Bookmark, Language, Progress } from "../types";
import { openNativeSource, trustedSourceUrl } from "../lib/source-view";
import { readerText } from "../lib/reader-i18n";
import { QdlImport } from "./QdlImport";
import { qdlUrl } from "../lib/book-import";

// Online playback is narrower than the list of sites users can visit manually.
// Both URLs must point at exactly the same verified Internet Archive item.
export function publicArchiveReader(
  source: string,
  content: BookContent | null,
) {
  if (
    source !== "openlibrary" ||
    content?.type !== "source" ||
    content.available !== true ||
    typeof content.embedUrl !== "string"
  )
    return false;
  const id =
    /^https:\/\/archive\.org\/embed\/([A-Za-z0-9][A-Za-z0-9._-]{0,179})$/.exec(
      content.embedUrl,
    )?.[1];
  return (
    !!id &&
    !id.includes("..") &&
    content.url === `https://archive.org/details/${id}`
  );
}

function validFragment(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 200 &&
    /^page\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9.-]+)*$/.test(value)
  );
}

export function SourceReader({
  content,
  language,
  bookSource = "",
  initial,
  jump,
  onProgress,
  onImport,
}: {
  content: Extract<BookContent, { type: "source" }>;
  language: Language;
  bookSource?: string;
  initial?: Progress;
  jump?: Bookmark | null;
  onProgress?: (progress: Progress) => void;
  onImport?: (file: File) => void;
}) {
  const r = readerText(language),
    frame = useRef<HTMLIFrameElement>(null);
  const [error, setError] = useState(false);
  const native = Capacitor.isNativePlatform();
  const url = trustedSourceUrl(content.embedUrl || content.url);
  const inline = publicArchiveReader(bookSource, content);
  const open = () =>
    openNativeSource(content.url, language).catch(() => setError(true));
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (
        event.origin !== "https://archive.org" ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== "bookReaderFragmentChange" ||
        !validFragment(event.data.fragment)
      )
        return;
      const fragment = event.data.fragment;
      const page = Number(fragment.match(/^page\/n?(\d+)(?:\/|$)/)?.[1] || 0);
      if (!Number.isSafeInteger(page)) return;
      onProgress?.({
        position: page,
        total: 0,
        percent: 0,
        fragment,
        updatedAt: Date.now(),
      });
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [onProgress]);
  useEffect(() => {
    if (inline && url && frame.current && validFragment(jump?.fragment))
      frame.current.src = `${url}#${jump.fragment}`;
  }, [inline, url, jump]);
  if (!url || !trustedSourceUrl(content.url))
    return <p role="alert">{r("providerOpenError")}</p>;
  const viewer = (
    <iframe
      ref={frame}
      title={r("sourceReader")}
      src={`${url}${validFragment(initial?.fragment) ? `#${initial.fragment}` : ""}`}
      sandbox="allow-scripts allow-same-origin allow-forms"
      allow="fullscreen"
      referrerPolicy="no-referrer"
    />
  );
  if (inline)
    return (
      <div className="source-reader archive-reader">
        {viewer}
        <div className="archive-reader-link">
          {native ? (
            <button className="text-button" onClick={open}>
              {r("openSource")} <ArrowUpRight size={16} />
            </button>
          ) : (
            <a
              className="text-button"
              href={content.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {r("openSource")} <ArrowUpRight size={16} />
            </a>
          )}
          {error && <p role="alert">{r("providerOpenError")}</p>}
        </div>
      </div>
    );
  return (
    <div
      className={`source-reader ${content.available ? "has-edition" : "needs-edition"}`}
    >
      <div className="source-reader-info">
        <BookOpen size={26} />
        <div>
          <strong>
            {r(content.available ? "sourceReader" : "unreadable")}
          </strong>
          <p>
            {content.available
              ? r("sourceNote")
              : r("unreadable") + ". " + r("sourceNote")}
          </p>
        </div>
        {onImport && (
          <label className="button secondary">
            <UploadSimple size={18} />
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
        )}
      </div>
      {qdlUrl(content.url) ? (
        <QdlImport language={language} initialUrl={content.url} />
      ) : native ? (
        <div className="source-native-open">
          <button className="button primary" onClick={open}>
            {r("openSource")}
          </button>
          <p>{r("sourceQuoteHint")}</p>
          {error && <p role="alert">{r("providerOpenError")}</p>}
        </div>
      ) : (
        url && (
          <>
            <a
              className="button secondary"
              href={trustedSourceUrl(content.url) || undefined}
              target="_blank"
              rel="noopener noreferrer"
            >
              {r("openSource")}
            </a>
            {viewer}
            <p className="source-frame-help">
              {r("sourceNote")} · {r("sourceQuoteHint")}
            </p>
          </>
        )
      )}
    </div>
  );
}
export function SourcePanel({
  url,
  language,
  onClose,
}: {
  url: string;
  language: Language;
  onClose: () => void;
}) {
  const r = readerText(language);
  return (
    <div className="source-panel" role="dialog" aria-label={r("sourceReader")}>
      <header>
        <button
          className="icon-button"
          aria-label={r("back")}
          onClick={onClose}
        >
          <ArrowLeft size={23} />
        </button>
        <strong>{r("sourceReader")}</strong>
        <span>{new URL(url).hostname}</span>
      </header>
      <SourceReader
        content={{
          type: "source",
          url,
          embedUrl: url,
          available: true,
          attribution: "",
          message: "",
        }}
        language={language}
      />
    </div>
  );
}
