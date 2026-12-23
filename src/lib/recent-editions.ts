import { normalizeSubject } from "../../shared/book-taxonomy.mjs";
import type { Book } from "../types";

// A small, session-only index of public editions that actually made it onto a
// shelf or results screen. Draft search text never triggers a network request.
export class RecentEditions {
  private readonly entries = new Map<string, { book: Book; words: string }>();

  add(books: Book[]) {
    for (const card of books) {
      for (const { alternatives, ...book } of [
        card,
        ...(card.alternatives || []),
      ]) {
        if (book.access !== "read") continue;
        if (this.entries.has(book.id)) continue;
        if (this.entries.size >= 128)
          this.entries.delete(this.entries.keys().next().value!);
        const words = normalizeSubject(
          [book.title, ...(book.authors || []), ...(book.subjects || [])].join(
            " ",
          ),
        );
        this.entries.set(book.id, { book, words });
      }
    }
  }

  match(query: string, language: string, source: string, excluded: string) {
    const terms: string = normalizeSubject(query);
    if (terms.length < 2 || /https?:|md5:|[a-f0-9]{32}/i.test(query)) return [];
    const tokens = terms.split(" ");
    const hidden = new Set(excluded.split(","));
    const matches: Book[] = [];
    for (const { book, words } of this.entries.values()) {
      if (
        hidden.has(book.source) ||
        (source !== "all" && source !== book.source)
      )
        continue;
      if (
        language !== "all" &&
        book.language !== language &&
        !book.languages.includes(language)
      )
        continue;
      if (!tokens.every((term) => words.includes(term))) continue;
      matches.push(book);
      if (matches.length === 6) break;
    }
    return matches;
  }

  clear() {
    this.entries.clear();
  }
}
