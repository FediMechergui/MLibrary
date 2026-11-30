import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { DownloadSimple } from "@phosphor-icons/react";
import type { Language } from "../types";
import { annaSlowLinks, openNativeSource } from "../lib/source-view";
import { readerText } from "../lib/reader-i18n";

export function AnnaDownload({
  url,
  language,
}: {
  url: string;
  language: Language;
}) {
  const r = readerText(language);
  const links = annaSlowLinks(url);
  const [error, setError] = useState(false);
  const native = Capacitor.isNativePlatform();
  if (!links) return <p role="alert">{r("providerOpenError")}</p>;
  const action = (href: string, label: string, primary = false) => (
    <a
      className={`button ${primary ? "primary" : "secondary"}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={
        native
          ? (event) => {
              event.preventDefault();
              setError(false);
              void openNativeSource(href, language).catch(() => setError(true));
            }
          : undefined
      }
    >
      {label}
    </a>
  );
  return (
    <div className="reader-message anna-download">
      <DownloadSimple size={40} weight="thin" />
      <h2>{r("annaSlowTitle")}</h2>
      <p>{r("annaSlowInstructions")}</p>
      {action(links.primary, r("annaSlowDownload"), true)}
      {action(links.alternate, r("annaSlowAlternate"))}
      <p>{r(native ? "annaSlowNative" : "annaSlowWeb")}</p>
      {action(links.book, r("annaBookPage"))}
      {error && <p role="alert">{r("providerOpenError")}</p>}
    </div>
  );
}
