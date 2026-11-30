import type { ReaderChapter } from "../types";
type Toc = { id?: string; label?: string; href?: string; subitems?: Toc[] };
export function epubChapters(
  toc: Toc[],
  spine: { href: string; idref?: string }[],
): ReaderChapter[] {
  const result: ReaderChapter[] = [],
    seen = new Set<string>();
  let visited = 0;
  const walk = (items: Toc[], depth: number) => {
    if (depth > 12) return;
    for (const item of items) {
      if (++visited > 3000 || result.length >= 1500) break;
      const href = item.href || "";
      if (
        href &&
        !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href) &&
        !seen.has(href)
      ) {
        seen.add(href);
        result.push({
          id: href,
          href,
          title: item.label?.trim() || `Chapter ${result.length + 1}`,
          depth,
        });
      }
      if (item.subitems) walk(item.subitems, depth + 1);
    }
  };
  walk(toc, 0);
  if (!result.length)
    walk(
      spine.map((s, i) => ({
        href: s.href,
        label: s.idref?.replace(/[_-]/g, " ") || `Chapter ${i + 1}`,
      })),
      0,
    );
  return result;
}
export function chapterAtHref(chapters: ReaderChapter[], href: string) {
  const path = (s: string) => {
    const value = s.split("#")[0].replace(/^\.\//, "");
    try {
      return decodeURI(value);
    } catch {
      return value;
    }
  };
  return (
    chapters.find((c) => c.href === href) ||
    chapters.find((c) => c.href && path(c.href) === path(href))
  );
}
