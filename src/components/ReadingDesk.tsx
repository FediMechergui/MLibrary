import {
  ArrowRight,
  BookOpen,
  UploadSimple,
  SlidersHorizontal,
  GlobeHemisphereWest,
} from "@phosphor-icons/react";
import type { Book, Language, ShelfEntry, SourcePreference } from "../types";
import { displayAuthor } from "../lib/citations";
import { BookCover } from "./BookCover";
import { experienceText } from "../lib/experience-i18n";
import { readerText } from "../lib/reader-i18n";
import { studioText } from "../lib/studio-i18n";
export function ReadingDesk({
  language,
  entries,
  featured,
  sources,
  minutes,
  onRead,
  onDetails,
  onImport,
  onExplore,
  onSource,
  onPreferences,
  onQdl,
  autoCovers,
}: {
  language: Language;
  entries: ShelfEntry[];
  featured: Book[];
  sources: Record<string, SourcePreference>;
  minutes: number;
  onRead: (book: Book) => void;
  onDetails: (book: Book) => void;
  onImport: () => void;
  onExplore: () => void;
  onSource: (source: string) => void;
  onPreferences: () => void;
  onQdl: () => void;
  autoCovers: boolean;
}) {
  const t = experienceText(language),
    recent = entries.find((e) => e.status === "reading" && e.progress),
    display = recent?.book || featured[0];
  return (
    <section className="reading-desk" aria-label={t.hello}>
      <div className="desk-intro">
        <span className="desk-label">
          <i />
          {t.hello}
        </span>
        <h1>
          {t.title.split("\n").map((line) => (
            <span key={line}>{line}</span>
          ))}
        </h1>
        <p>{t.intro}</p>
        <div className="desk-actions">
          <button className="button primary" onClick={onExplore}>
            {t.find}
            <ArrowRight size={18} />
          </button>
          <button className="button secondary" onClick={onImport}>
            <UploadSimple size={18} />
            {t.upload}
          </button>
        </div>
        <div className="desk-stats">
          <div>
            <strong>{entries.length}</strong>
            <span>{t.shelf}</span>
          </div>
          <div>
            <strong>{entries.filter((e) => e.offline).length}</strong>
            <span>{t.offline}</span>
          </div>
          <div>
            <strong>{minutes}</strong>
            <span>{t.minutes}</span>
          </div>
        </div>
      </div>
      {display && (
        <article className={`desk-book ${recent ? "is-current" : ""}`}>
          <button
            className="desk-cover"
            onClick={() => (recent ? onRead(display) : onDetails(display))}
            aria-label={display.title}
          >
            <BookCover book={display} auto={autoCovers && !recent} />
          </button>
          <div className="desk-book-copy">
            <span className="desk-label">{recent ? t.continue : t.browse}</span>
            <h2 dir="auto">{display.title}</h2>
            <p dir="auto">{displayAuthor(display.authors[0])}</p>
            {recent?.progress && (
              <>
                <div className="desk-progress">
                  <i style={{ width: `${recent.progress.percent}%` }} />
                </div>
                <small>
                  {recent.progress.chapterTitle ||
                    `${Math.round(recent.progress.percent)}%`}
                </small>
              </>
            )}
            <button
              className="text-button"
              aria-label={`${recent ? t.continue : t.read}: ${display.title}`}
              onClick={() => onRead(display)}
            >
              <BookOpen size={18} />
              {recent ? t.continue : t.read}
              <ArrowRight size={17} />
            </button>
          </div>
        </article>
      )}
      <div className="desk-collections" aria-label={t.quick}>
        {[
          ["gutenberg", t.classics],
          ["openiti", t.arabic],
          ["gallica", t.french],
          ["globalgrey", t.stories],
          ["doab", t.research],
        ]
          .filter(([source]) => sources[source]?.enabled !== false)
          .map(([source, label]) => (
            <button key={source} onClick={() => onSource(source)}>
              {label}
              <ArrowRight size={14} />
            </button>
          ))}
        <button onClick={onQdl}>
          <GlobeHemisphereWest size={16} />
          {studioText(language)("qdl")}
        </button>
        <button
          aria-label={readerText(language)("preferences")}
          onClick={onPreferences}
        >
          <SlidersHorizontal size={18} />
        </button>
      </div>
    </section>
  );
}
