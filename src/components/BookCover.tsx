import { displayAuthor } from "../lib/citations";
import type { Book } from "../types";
import { visibleCover } from "../lib/catalogue-sources";
import { useState } from "react";
export function BookCover({
  book,
  large = false,
}: {
  book: Book;
  large?: boolean;
}) {
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const hash = [...book.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const image = visibleCover(book, book.cover);
  return (
    <div
      className={`book-cover palette-${hash % 7} ${large ? "large" : ""}`}
      dir={book.language === "ar" ? "rtl" : "ltr"}
    >
      {image && failed !== image && (
        <img
          key={image}
          src={image}
          className={loaded === image ? "cover-loaded" : "cover-loading"}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(image)}
          alt={book.title}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(image)}
        />
      )}
      {(!image || loaded !== image || failed === image) && (
        <>
          <span className="cover-author">
            {displayAuthor(book.authors[0]) || "MLibrary"}
          </span>
          <strong>{book.title}</strong>
          <div className={`cover-art art-${hash % 4}`} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <span className="cover-edition">
            {book.language === "ar"
              ? "المكتبة المفتوحة"
              : "THE LIBRARY EDITION"}
          </span>
        </>
      )}
    </div>
  );
}
