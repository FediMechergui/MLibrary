import type { Book } from "../src/types";
export function lookupId(query: unknown): string | undefined;
export function publisherEdition(query: string): Book | undefined;
export function standardRecord(record: {
  path: string;
  title: string;
  author: string;
}): Book;
