import type { Book } from "../types";
import { visibleCover } from "../lib/catalogue-sources";
import { useEffect, useState } from "react";
export function BookCover({
  book,
  large = false,
}: {
  book: Book;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [book.cover]);
  const hash = [...book.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const image = !failed && visibleCover(book, book.cover);
  return (
    <div
      className={`book-cover palette-${hash % 7} ${large ? "large" : ""}`}
      dir={book.language === "ar" ? "rtl" : "ltr"}
    >
      {image ? (
        <img
          src={image}
          alt={book.title}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <>
          <span className="cover-author">
            {book.authors[0]?.replace(/^([^,]+), (.+)$/, "$2 $1") || "MLibrary"}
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
