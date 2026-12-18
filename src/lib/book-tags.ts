import type { Book } from "../types";
import { API } from "./api";
import {
  meaningfulTags,
  tagSourcesFor,
  type TagSource,
} from "../../shared/book-taxonomy.mjs";
import { normalizeIsbn } from "../../shared/catalog-books.mjs";
import { cachedRequest } from "./request-cache";
export const sourceTags = (book: Book) => meaningfulTags(book.subjects);
export const tagIdentity = (book: Book) =>
  JSON.stringify([book.id, book.title, book.authors, book.isbn, book.language]);
export async function lookupTags(
  book: Book,
  signal?: AbortSignal,
): Promise<{
  tags: string[];
  sources: TagSource[];
  partial: boolean;
}> {
  const work =
    book.source === "openlibrary" ? book.id.split(":").pop() || "" : "";
  const isbn = book.isbn?.map(normalizeIsbn).find(Boolean);
  const query = new URLSearchParams({
    title: book.title.trim().slice(0, 500),
    author: book.authors[0]?.trim().slice(0, 500) || "",
    language: book.language,
    ...(/^OL\d{1,16}W$/.test(work) ? { work } : {}),
    ...(isbn ? { isbn } : {}),
  });
  const url = API + "/api/book-tags?" + query;
  return cachedRequest(
    url,
    async (shared) => {
      const response = await fetch(url, { signal: shared });
      if (!response.ok) throw new Error("Tag lookup failed");
      const result = await response.json();
      const tags = meaningfulTags(result.tags);
      return {
        tags,
        sources: tagSourcesFor(result.sources, tags),
        partial: !!result.partial,
      };
    },
    signal,
    300000,
  );
}
