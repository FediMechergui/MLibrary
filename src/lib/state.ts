import { useState, useCallback, useRef, useEffect } from "react";
import { nativeLibrary, persistLibrary, savedLibrary } from "./device-library";
import { migrateBooks, saveOffline } from "./offline-books";
import type { AppState, Book, BookContent } from "../types";
import { embeddedMetadata, imagePdf } from "./book-metadata";
import { importLanguage } from "./reading-direction";
import { hashBookFile } from "./file-hash";
import { stampChanges } from "./library-sync";
import { sourceTags } from "./book-tags";
import { dayKey } from "./reading-habits";
import {
  stampReadingChanges,
  persistReadingCheckpoints,
} from "./reading-checkpoints";
export const defaults: AppState = {
  version: 1,
  language: "en",
  shelf: {},
  activity: {},
  dailyGoal: 20,
  achievements: {},
  marks: {},
  sources: {},
  preferences: {
    genres: [],
    purposes: [],
    languages: ["en", "fr", "ar"],
    palette: "forest",
    autoCovers: true,
  },
  settings: {
    theme: "paper",
    mode: "flip",
    layout: "single",
    fontSize: 20,
    lineHeight: 1.8,
    font: "serif",
    highlightColor: "honey",
    focus: false,
    brightness: -1,
    keepAwake: true,
  },
};
function load(): AppState {
  try {
    const raw = savedLibrary();
    return raw?.version === 1
      ? {
          ...defaults,
          ...raw,
          settings: {
            ...defaults.settings,
            ...raw.settings,
            keepAwake: raw.settings?.keepAwake !== false,
            brightness:
              Number.isFinite(raw.settings?.brightness) &&
              raw.settings.brightness >= 0
                ? Math.max(10, Math.min(100, raw.settings.brightness))
                : -1,
          },
          marks: raw.marks && typeof raw.marks === "object" ? raw.marks : {},
          sources:
            raw.sources && typeof raw.sources === "object" ? raw.sources : {},
          preferences: {
            ...defaults.preferences,
            ...raw.preferences,
            palette:
              raw.preferences?.palette === "burgundy" ? "burgundy" : "forest",
          },
        }
      : defaults;
  } catch {
    return defaults;
  }
}
export function useLibraryState() {
  const [state, setState] = useState<AppState>(load);
  const current = useRef(state);
  const update = useCallback(
    (fn: (previous: AppState) => AppState, preserveClocks = false) => {
      // Save synchronously: Android can suspend the WebView before React
      // evaluates a queued state updater during pagehide or reader cleanup.
      const previous = current.current;
      const changed = stampReadingChanges(previous, fn(previous));
      const next = preserveClocks ? changed : stampChanges(previous, changed);
      if (next === previous) return;
      if (!persistLibrary(next)) return;
      current.current = next;
      if (!nativeLibrary) persistReadingCheckpoints(previous, next);
      setState(next);
    },
    [],
  );
  const migrating = useRef(false);
  const [migration, setMigration] = useState("");
  useEffect(() => {
    if (!nativeLibrary || migrating.current) return;
    migrating.current = true;
    void migrateBooks(
      current.current,
      (book) => {
        update((s) => {
          const entry = s.shelf[book.id];
          if (entry?.offline || (!entry && s.sync?.clocks[`shelf:${book.id}`]))
            return s;
          return {
            ...s,
            shelf: {
              ...s.shelf,
              [book.id]: { ...(entry || newEntry(book)), offline: true },
            },
          };
        });
      },
      (id) => Object.hasOwn(current.current.shelf, id),
      setMigration,
    ).then(
      () => setMigration(""),
      () => setMigration("failed"),
    );
  }, [update]);
  return [state, update, migration] as const;
}
export function localDay(date = new Date()) {
  return dayKey(date);
}
export function currentStreak(activity: Record<string, number>) {
  const day = new Date();
  if (!(activity[localDay(day)] >= 60)) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (activity[localDay(day)] >= 60) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}
export const newEntry = (book: Book) => ({
  book,
  addedAt: Date.now(),
  status: "want" as const,
  bookmarks: [],
  offline: false,
  tags: sourceTags(book),
  tagsMode: "auto" as const,
});
export async function importBook(
  file: File,
  language: string,
  origin?: { title?: string; sourceUrl: string },
  signal?: AbortSignal,
): Promise<Book> {
  signal?.throwIfAborted();
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (
    !extension ||
    ![
      "epub",
      "pdf",
      "mobi",
      "azw3",
      "txt",
      "png",
      "jpg",
      "jpeg",
      "webp",
    ].includes(extension) ||
    !file.size
  )
    throw new Error("Invalid file");
  // PDFs stay file-backed. Hash and inspect small ranges instead of copying a
  // large scan into a contiguous buffer before it even reaches the reader.
  let buffer = await (
    extension === "pdf" ? file.slice(0, 5) : file
  ).arrayBuffer();
  signal?.throwIfAborted();
  const bytes = new Uint8Array(buffer);
  if (
    (extension === "pdf" &&
      new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") ||
    (extension === "epub" && (bytes[0] !== 0x50 || bytes[1] !== 0x4b))
  )
    throw new Error("Invalid file");
  const hash =
    extension === "pdf"
      ? await hashBookFile(file, signal)
      : Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
  const isImage = ["png", "jpg", "jpeg", "webp"].includes(extension);
  if (isImage) buffer = await imagePdf(buffer);
  const isMobi = ["mobi", "azw3"].includes(extension);
  let cover: string | null = null;
  if (isMobi) {
    const { mobiToEpub } = await import("./mobi-import");
    const converted = await mobiToEpub(buffer, file.name, language, signal);
    buffer = converted.data;
    cover = converted.cover;
  }
  const format = isImage ? "pdf" : isMobi ? "epub" : extension;
  const metadata = await embeddedMetadata(
    extension === "pdf" ? file : buffer,
    format,
    signal,
    language,
  );
  signal?.throwIfAborted();
  const text = format === "txt" ? new TextDecoder().decode(buffer) : "";
  const title =
    origin?.title ||
    metadata.title ||
    file.name.replace(/\.[^.]+$/, "").replace(/_/g, " ");
  const bookLanguage = importLanguage(metadata.language, language, text, title);
  const book: Book = {
    id: `local:${hash}`,
    title,
    authors: metadata.authors || [],
    language: bookLanguage,
    languageMode: "auto",
    languages: [bookLanguage],
    source: "local",
    sourceUrl: origin?.sourceUrl || "",
    cover,
    subjects: metadata.subjects || [],
    description: metadata.description || "",
    access: "read",
    rights: "Personal copy imported on this device.",
    formats: [isMobi ? extension.toUpperCase() : format.toUpperCase()],
  };
  const content: BookContent =
    format === "txt"
      ? {
          type: "text",
          text,
          chapters: [],
          sourceUrl: "",
          attribution: "",
        }
      : format === "pdf"
        ? {
            type: "pdf",
            data:
              extension === "pdf"
                ? file.slice(0, file.size, "application/pdf")
                : new Blob([buffer], { type: "application/pdf" }),
          }
        : { type: "epub", data: buffer };
  signal?.throwIfAborted();
  await saveOffline(book, content);
  return book;
}
