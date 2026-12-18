import { useEffect, useRef, useState } from "react";
import type { Book } from "../types";
import { visibleCover } from "../lib/catalogue-sources";
import {
  canFillCatalogueCover,
  coverAuthor,
  coverIdentity,
  observeCover,
  resolvedBook,
} from "../lib/cover-lookup";

// Original jacket art remains available immediately, including offline.
// The shapes are sized in the cover's own coordinate system.
function Ornament({ variant }: { variant: number }) {
  return (
    <svg
      className="cover-art jacket-art"
      viewBox="0 0 120 76"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      aria-hidden="true"
    >
      {variant === 0 ? (
        <>
          <circle cx="60" cy="32" r="20" fill="currentColor" stroke="none" />
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d={"M 7 " + (44 + i * 5) + " q 18 -8 36 0 t 35 0 t 35 0"}
            />
          ))}
          <path d="M 60 6 v-5 M 89 11 l-7 6 M 31 11 l7 6 M 92 31 h8 M28 31 h-8" />
        </>
      ) : variant === 1 ? (
        <>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path
              key={i}
              d={
                "M" +
                (21 + i * 6) +
                " 70 V43 a" +
                (39 - i * 6) +
                " " +
                (39 - i * 6) +
                " 0 0 1 " +
                (78 - i * 12) +
                " 0 V70"
              }
            />
          ))}
          <path d="M10 70h100" />
          <circle cx="60" cy="57" r="5" fill="currentColor" />
        </>
      ) : variant === 2 ? (
        <>
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse
              key={i}
              cx="60"
              cy="24"
              rx="9"
              ry="21"
              transform={"rotate(" + i * 30 + " 60 38)"}
            />
          ))}
          <circle cx="60" cy="38" r="6" fill="currentColor" />
        </>
      ) : variant === 3 ? (
        <>
          <path d="M3 66 44 14 88 66ZM37 66 83 25 117 66ZM44 14 32 66M44 14 55 66M83 25 92 66" />
          <circle cx="66" cy="15" r="10" fill="currentColor" />
        </>
      ) : (
        <>
          <circle cx="60" cy="38" r="29" />
          <circle cx="60" cy="38" r="35" />
          <path d="M14 38 51 30 60 3 69 30 106 38 69 46 60 73 51 46Z" />
          <path d="M60 3v70M14 38h92M41 19l38 38M79 19 41 57" />
          <circle cx="60" cy="38" r="5" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function BookCover({
  book,
  large = false,
  auto = false,
  onResolved,
}: {
  book: Book;
  large?: boolean;
  auto?: boolean;
  onResolved?: (book: Book) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [failedExtra, setFailedExtra] = useState<string>();
  const [extra, setExtra] = useState<{ key: string; cover: string }>();
  const current = useRef({ book, onResolved });
  current.current = { book, onResolved };
  const key = coverIdentity(book);
  const original = visibleCover(book, book.cover);
  const missing = !original || original === failed;
  const search = auto && missing && canFillCatalogueCover(book);
  useEffect(() => {
    if (!search || !element.current) return;
    return observeCover(element.current, current.current.book, (match) => {
      setExtra({ key, cover: match.cover });
      const { book, onResolved } = current.current;
      if (
        coverIdentity(book) === key &&
        !book.cover &&
        book.coverMode !== "custom"
      )
        onResolved?.(resolvedBook(book));
    });
  }, [key, search]);
  const fallback =
    extra?.key === key && auto && book.coverMode !== "custom"
      ? extra.cover
      : null;
  const image = missing
    ? failedExtra === fallback
      ? null
      : fallback
    : original;
  const fail = (value: string) =>
    value === original ? setFailed(value) : setFailedExtra(value);
  const needsJacket = !image || image !== loaded || image === failed;
  let hash = 2166136261;
  for (let i = 0; i < book.id.length; i++)
    hash = Math.imul(hash ^ book.id.charCodeAt(i), 16777619) >>> 0;
  return (
    <div
      ref={element}
      className={[
        "book-cover",
        "palette-" + (hash % 7),
        large ? "large" : "",
        needsJacket ? "local-jacket" : "",
      ].join(" ")}
      dir={book.language === "ar" ? "rtl" : "ltr"}
    >
      {image && image !== failed && (
        <img
          key={image}
          src={image}
          className={loaded === image ? "cover-loaded" : "cover-loading"}
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            const target = event.currentTarget;
            if (
              book.coverMode !== "custom" &&
              (target.naturalWidth <= 10 || target.naturalHeight <= 10)
            )
              fail(image);
            else setLoaded(image);
          }}
          alt={book.title}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          onError={() => fail(image)}
        />
      )}
      {needsJacket && (
        <>
          <span className="cover-author" dir="auto">
            {coverAuthor(book.authors[0]) || "MLibrary"}
          </span>
          <strong dir="auto">{book.title}</strong>
          <Ornament variant={(hash >>> 8) % 5} />
          <span className="cover-edition">MLibrary</span>
        </>
      )}
    </div>
  );
}
