import { ArrowSquareOut, CaretDown } from "@phosphor-icons/react";
import type { Language } from "../types";
import { genreLabel, type TagSource } from "../../shared/book-taxonomy.mjs";
import "./edition-topics.css";

type Credit = { name: string; tags: string[] };

export function TopicSources({
  language,
  sources,
  credits = [],
}: {
  language: Language;
  sources: TagSource[];
  credits?: Credit[];
}) {
  const title = {
    en: "Topic sources",
    fr: "Sources des thèmes",
    ar: "مصادر الموضوعات",
  }[language];
  return (
    <details className="topic-sources">
      <summary>
        {title}
        <CaretDown aria-hidden size={14} />
      </summary>
      <ul>
        {credits.map(({ name, tags }) => (
          <li key={name}>
            <strong dir="auto">{name}</strong>
            <span dir="auto">{tags.join(language === "ar" ? "، " : ", ")}</span>
          </li>
        ))}
        {sources.map(({ url, name, tags }) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer" dir="auto">
              {name}
              <ArrowSquareOut aria-hidden size={14} />
            </a>
            <span dir="auto">
              {tags
                .map((tag) => genreLabel(tag, language))
                .join(language === "ar" ? "، " : ", ")}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
