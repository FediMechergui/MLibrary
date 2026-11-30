import type { Book } from "../types";
import { API } from "./api";
import { normalizeTags } from "./annotations";
export const sourceTags = (book: Book) =>
  normalizeTags(
    book.subjects
      .filter(
        (s) => !/^(accessible book|protected daisy|in ?library)$/i.test(s),
      )
      .join(", "),
  );
export const tagIdentity = (book: Book) =>
  JSON.stringify([book.id, book.title, book.authors, book.isbn]);
export async function lookupTags(
  book: Book,
  signal?: AbortSignal,
): Promise<{
  tags: string[];
  sources: { name: string; url: string }[];
  partial: boolean;
}> {
  const work =
    book.source === "openlibrary" ? book.id.split(":").pop() || "" : "";
  const isbn =
    book.isbn
      ?.find((id) => /^(?:\d{9}[\dXx]|\d{13})$/.test(id.replace(/[-\s]/g, "")))
      ?.replace(/[-\s]/g, "") || "";
  const response = await fetch(
    `${API}/api/book-tags?${new URLSearchParams({ title: book.title.slice(0, 500), author: book.authors[0]?.slice(0, 500) || "", language: book.language, ...(/^OL\d+W$/.test(work) ? { work } : {}), ...(isbn ? { isbn } : {}) })}`,
    { signal },
  );
  if (!response.ok) throw new Error("Tag lookup failed");
  const result = await response.json();
  return { ...result, tags: normalizeTags((result.tags || []).join(", ")) };
}
