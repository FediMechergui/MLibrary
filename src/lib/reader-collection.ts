import type { ReaderSelection, ReadingFragment, ReadingMark } from "../types";

export const MAX_QUOTE_LENGTH = 20000;
export const MAX_PASSAGES = 40;
export const fragmentsOf = (value: ReaderSelection): ReadingFragment[] =>
  value.fragments?.length
    ? value.fragments
    : [{ text: value.text, anchor: value.anchor }];

export function combinePassages(
  values: ReaderSelection[],
): ReaderSelection | null {
  const seen = new Set<string>();
  const fragments = values.flatMap(fragmentsOf).filter((fragment) => {
    const key = JSON.stringify(fragment.anchor) + fragment.text;
    if (!fragment.text.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!fragments.length) return null;
  const text = fragments.map((part) => part.text.trim()).join("\n\n[…]\n\n");
  if (fragments.length > MAX_PASSAGES || text.length > MAX_QUOTE_LENGTH)
    throw new Error("collection-limit");
  return { text, anchor: fragments[0].anchor, fragments };
}

// Project every location for painting, but retain the saved mark's identity.
export function markFragments(marks: ReadingMark[]): ReadingMark[] {
  return marks.flatMap((mark) =>
    fragmentsOf(mark).map(({ anchor }) => ({ ...mark, anchor })),
  );
}

export function passagePages(value: ReaderSelection) {
  return [
    ...new Set(fragmentsOf(value).map((part) => part.anchor.page + 1)),
  ].join(", ");
}
