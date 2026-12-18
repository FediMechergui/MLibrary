import { useState } from "react";
import type { Book, Language } from "../types";
import { importCommunityBook } from "../lib/api";

const copy = {
  en: {
    link: "Book page link",
    import: "Download & read",
    busy: "Finding the edition…",
    opening: "Could not open the provider. Try its website in your browser.",
    support: "Original publisher credits stay in the downloaded edition.",
  },
  fr: {
    link: "Lien de la page du livre",
    import: "Télécharger et lire",
    busy: "Recherche de l’édition…",
    opening:
      "Impossible d’ouvrir la source. Essayez son site dans votre navigateur.",
    support: "Les crédits d’origine restent dans l’édition téléchargée.",
  },
  ar: {
    link: "رابط صفحة الكتاب",
    import: "تنزيل وقراءة",
    busy: "جارٍ البحث عن النسخة…",
    opening: "تعذر فتح المصدر. جرّب موقعه في متصفحك.",
    support: "تبقى حقوق وبيانات الناشر الأصلي في النسخة المنزّلة.",
  },
};
export function CommunityImport({
  source,
  language,
  onRead,
}: {
  source: string;
  language: Language;
  onRead: (book: Book) => void;
}) {
  const t = copy[language],
    [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const samples: Record<string, string> = {
    unglue: "https://unglue.it/work/140714/",
    fadedpage: "https://www.fadedpage.com/showbook.php?pid=20140519",
    globalgrey:
      "https://www.globalgreyebooks.com/book-page/on-liberty-ebook.html",
  };
  return (
    <form
      className="publisher-import"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          onRead((await importCommunityBook(url.trim())).book);
        } catch (e) {
          setError(e instanceof Error ? e.message : t.opening);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="source-field">
        <span>{t.link}</span>
        <input
          type="url"
          required
          dir="ltr"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={samples[source]}
        />
      </label>
      <p className="source-hint">{t.support}</p>
      <button className="button primary" disabled={busy}>
        {busy ? t.busy : t.import}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
