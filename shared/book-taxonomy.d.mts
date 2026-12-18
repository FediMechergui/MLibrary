export type Genre = {
  id: string;
  group: string;
  label: string;
  labels: { en: string; fr: string; ar: string };
  specific: boolean;
  aliases: string[];
};
export const bookTaxonomy: Genre[];
export function normalizeSubject(value: unknown): string;
export function meaningfulTags(values?: string[]): string[];
export function hasSpecificTags(tags: string[]): boolean;
export function genreLabel(tag: string, language?: string): string;
export type TagSource = {
  name: "Open Library" | "Google Books";
  url: string;
  tags: string[];
};
export function tagSourcesFor(sources: unknown, tags: string[]): TagSource[];
