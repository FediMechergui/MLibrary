export type Language = "en" | "fr" | "ar";
export type AppPalette = "forest" | "burgundy";
export type Book = {
  id: string;
  title: string;
  authors: string[];
  language: string;
  languageMode?: "auto" | "custom";
  languages: string[];
  source: string;
  sourceUrl: string;
  cover: string | null;
  subjects: string[];
  description: string;
  access: "read" | "borrow" | "source";
  rights: string;
  formats: string[];
  year?: number;
  publisher?: string;
  editionCount?: number;
  downloads?: number;
  isbn?: string[];
  editionKey?: string;
  alternatives?: Book[];
  coverSource?: string;
  originalCover?: string | null;
  coverMode?: "auto" | "custom";
};
export type BookContent =
  | {
      type: "text";
      text: string;
      chapters: { title: string; url: string; id?: string }[];
      sourceUrl: string;
      attribution: string;
      chapter?: string;
      sections?: Record<string, string>;
    }
  | {
      type: "epub";
      data: ArrayBuffer;
      attribution?: string;
      sourceUrl?: string;
    }
  | {
      type: "pdf";
      data: ArrayBuffer | Blob;
      attribution?: string;
      sourceUrl?: string;
    }
  | { type: "pdf-url"; url: string; attribution?: string; sourceUrl?: string }
  | {
      type: "source";
      reason?: string;
      alternative?: Book | null;
      url: string;
      embedUrl?: string;
      available: boolean;
      message: string;
      attribution: string;
    };
export type HighlightColor = "honey" | "sage" | "rose" | "sky";
export type ReadingAnchor = {
  type: "text" | "epub" | "pdf" | "source";
  start?: number;
  end?: number;
  cfi?: string;
  page: number;
  chapter?: string;
  ocr?: boolean;
  region?: { x: number; y: number; width: number; height: number };
};
export type QuoteDesign = {
  format: "story" | "square" | "portrait" | "landscape";
  layout: "editorial" | "centered" | "minimal" | "poster";
  font: "serif" | "sans";
  fontSize: number;
  lineHeight: number;
  align: "start" | "center" | "end";
  background: string;
  foreground: string;
  accent: string;
  padding: number;
  showTitle: boolean;
  showAuthor: boolean;
  showBrand: boolean;
  showPage: boolean;
  backgroundImage?: string;
  imageShade: number;
};
export type ReadingMark = {
  id: string;
  book: Book;
  text: string;
  anchor: ReadingAnchor;
  fragments?: ReadingFragment[];
  color: HighlightColor;
  note: string;
  tags: string[];
  quoted: boolean;
  favorite: boolean;
  cardStyle: "paper" | "forest" | "clay";
  cardDesign?: QuoteDesign;
  createdAt: number;
};
export type ReadingFragment = { text: string; anchor: ReadingAnchor };
export type ReaderSelection = ReadingFragment & {
  fragments?: ReadingFragment[];
};
export type Progress = {
  position: number;
  total: number;
  percent: number;
  cfi?: string;
  offset?: number;
  chapter?: string;
  fragment?: string;
  chapterId?: string;
  chapterTitle?: string;
  updatedAt: number;
};
export type Bookmark = {
  id: string;
  position: number;
  cfi?: string;
  offset?: number;
  label: string;
  createdAt: number;
  chapter?: string;
  fragment?: string;
  kind?: "page" | "chapter";
  chapterId?: string;
  href?: string;
};
export type ReaderChapter = {
  id: string;
  title: string;
  depth: number;
  href?: string;
  page?: number;
  chapter?: string;
};
export type ShelfEntry = {
  book: Book;
  pageDirection?: "rtl" | "ltr";
  addedAt: number;
  status: "want" | "reading" | "finished";
  progress?: Progress;
  bookmarks: Bookmark[];
  readingUpdatedAt?: number;
  offline: boolean;
  tags?: string[];
  tagsMode?: "auto" | "custom";
  tagSources?: import("../shared/book-taxonomy.mjs").TagSource[];
  tagsCheckedAt?: number;
  tagsVersion?: number;
  coverLookup?: { identity: string; checkedAt: number };
};
export type ReaderSettings = {
  theme: "paper" | "sepia" | "night";
  mode: "flip" | "page" | "scroll";
  layout: "single" | "spread";
  fontSize: number;
  lineHeight: number;
  font: "serif" | "sans";
  highlightColor: HighlightColor;
  focus: boolean;
  brightness?: number;
  keepAwake?: boolean;
};
export type AppState = {
  sync?: {
    clocks: Record<string, { at: number; device: string }>;
    activity: Record<string, Record<string, number>>;
  };
  version: 1;
  language: Language;
  shelf: Record<string, ShelfEntry>;
  activity: Record<string, number>;
  dailyGoal: number;
  achievements?: Record<string, number>;
  settings: ReaderSettings;
  marks: Record<string, ReadingMark>;
  preferences: {
    genres: string[];
    purposes: string[];
    languages: Language[];
    palette?: AppPalette;
    autoCovers?: boolean;
  };
  sources: Record<string, SourcePreference>;
};
export type ReaderFormat = "auto" | "text" | "epub" | "pdf";
export type SourcePreference = {
  enabled?: boolean;
  format?: ReaderFormat;
  fallback?: string;
  language?: string;
};
export type SearchResult = {
  books: Book[];
  sources: {
    source: string;
    count: number;
    language?: string;
    hasMore: boolean;
  }[];
  errors: { source: string; message: string }[];
  hasMore: boolean;
  page: number;
  updatedAt: string;
  stale?: boolean;
};
export type Source = {
  id: string;
  name: string;
  languages: string[];
  url: string;
  kind: string;
  description: string;
  rights: string;
  audit?: {
    status: "working" | "limited" | "blocked" | "directory";
    checkedAt: string;
    finding: string;
    solution: string;
  };
};
