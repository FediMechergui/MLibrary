import { useEffect, useRef, useState } from "react";
import { Translate, Lightbulb, Copy, NotePencil } from "@phosphor-icons/react";
import type { Book, Language } from "../types";
import { API } from "../lib/api";

type Action = "translate" | "explain";
const labels = {
  en: {
    title: "Understand this passage",
    translate: "Translate",
    explain: "Explain meaning",
    language: "Answer language",
    hint: "AI · Only when you tap: this passage and its book attribution are sent for processing. Answers may be imperfect.",
    working: "Reading your passage…",
    cancel: "Cancel",
    copy: "Copy answer",
    copied: "Copied",
    add: "Add to note",
    added: "Added to note",
    translation: "AI translation",
    explanation: "AI explanation",
    long: "Select up to 4,000 characters for translation or explanation.",
    unavailable:
      "Passage assistance is temporarily unavailable. You can still save your highlight or quote.",
    notConfigured:
      "Passage assistance has not been activated yet. You can still save your highlight or quote.",
    busy: "Too many requests right now. Please try again in a minute.",
    quota: "The shared AI allowance has been reached. Please try later.",
    shorter: "Please select a shorter passage and try again.",
    refused:
      "An answer is unavailable for this passage. Try a different selection.",
    noteFull: "Your note is full. Copy the answer instead.",
    copyFailed: "Could not copy. You can select the answer text.",
  },
  fr: {
    title: "Comprendre ce passage",
    translate: "Traduire",
    explain: "Expliquer le sens",
    language: "Langue de la réponse",
    hint: "IA · Uniquement à votre demande : le passage et la référence du livre sont envoyés pour traitement. Les réponses peuvent être imparfaites.",
    working: "Lecture du passage…",
    cancel: "Annuler",
    copy: "Copier la réponse",
    copied: "Copié",
    add: "Ajouter à la note",
    added: "Ajouté à la note",
    translation: "Traduction IA",
    explanation: "Explication IA",
    long: "Sélectionnez au maximum 4 000 caractères pour traduire ou expliquer.",
    unavailable:
      "L’assistance est temporairement indisponible. Vous pouvez toujours enregistrer votre surlignage ou citation.",
    notConfigured:
      "L’assistance n’est pas encore activée. Vous pouvez enregistrer votre surlignage ou citation.",
    busy: "Trop de demandes. Réessayez dans une minute.",
    quota: "Le quota partagé de l’IA est atteint. Réessayez plus tard.",
    shorter: "Sélectionnez un passage plus court et réessayez.",
    refused:
      "Aucune réponse disponible pour ce passage. Essayez une autre sélection.",
    noteFull: "La note est pleine. Copiez la réponse à la place.",
    copyFailed:
      "Copie impossible. Vous pouvez sélectionner le texte de la réponse.",
  },
  ar: {
    title: "فهم هذا المقطع",
    translate: "ترجمة",
    explain: "شرح المعنى",
    language: "لغة الإجابة",
    hint: "ذكاء اصطناعي · عند الطلب فقط: يُرسل المقطع واسم الكتاب ومؤلفه للمعالجة. قد تتضمن الإجابات أخطاء.",
    working: "جارٍ قراءة المقطع…",
    cancel: "إلغاء",
    copy: "نسخ الإجابة",
    copied: "تم النسخ",
    add: "إضافة إلى الملاحظة",
    added: "أُضيفت إلى الملاحظة",
    translation: "ترجمة بالذكاء الاصطناعي",
    explanation: "شرح بالذكاء الاصطناعي",
    long: "حدد مقطعًا لا يتجاوز ٤٠٠٠ حرف للترجمة أو الشرح.",
    unavailable: "المساعدة غير متاحة مؤقتًا. يمكنك حفظ التظليل أو الاقتباس.",
    notConfigured: "لم تُفعّل المساعدة بعد. يمكنك حفظ التظليل أو الاقتباس.",
    busy: "طلبات كثيرة حاليًا. حاول بعد دقيقة.",
    quota: "اكتمل رصيد الذكاء الاصطناعي المشترك. حاول لاحقًا.",
    shorter: "حدد مقطعًا أقصر وحاول مجددًا.",
    refused: "لا تتوفر إجابة لهذا المقطع. جرّب تحديدًا آخر.",
    noteFull: "الملاحظة ممتلئة. انسخ الإجابة بدلًا من ذلك.",
    copyFailed: "تعذر النسخ. يمكنك تحديد نص الإجابة.",
  },
};

export function PassageAssistant({
  book,
  text,
  language,
  note,
  onNote,
}: {
  book: Book;
  text: string;
  language: Language;
  note: string;
  onNote: (note: string) => void;
}) {
  const t = labels[language];
  const [target, setTarget] = useState<Language>(language);
  const [result, setResult] = useState<{ action: Action; text: string } | null>(
    null,
  );
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, string>());
  useEffect(() => {
    request.current?.abort();
    setPending(null);
    setResult(null);
    setError("");
    setMessage("");
    return () => request.current?.abort();
  }, [text, book.title, book.authors.join(";"), target]);

  const ask = async (action: Action) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setMessage("");
    setResult(null);
    const key = JSON.stringify([
      action,
      target,
      text,
      book.title,
      book.authors,
    ]);
    const cached = cache.current.get(key);
    if (cached) {
      setResult({ action, text: cached });
      setPending(null);
      return;
    }
    setPending(action);
    try {
      const response = await fetch(`${API}/api/passage-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          language: target,
          text,
          title: book.title.slice(0, 300),
          author: book.authors.join(", ").slice(0, 300),
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(28000),
        ]),
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (
        !response.ok ||
        typeof body.text !== "string" ||
        !body.text.trim() ||
        body.text.length > 12000
      ) {
        const errors: Record<string, string> = {
          not_configured: t.notConfigured,
          busy: t.busy,
          quota_reached: t.quota,
          shorter_selection: t.shorter,
          unavailable_for_selection: t.refused,
        };
        setError(errors[body.code] || t.unavailable);
        return;
      }
      cache.current.set(key, body.text);
      if (cache.current.size > 6)
        cache.current.delete(cache.current.keys().next().value!);
      setResult({ action, text: body.text });
    } catch {
      if (!controller.signal.aborted) setError(t.unavailable);
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  };
  const answerNote = result
    ? `${result.action === "translate" ? t.translation : t.explanation} (${target}):\n${result.text}`
    : "";
  const nextNote = [note.trim(), answerNote].filter(Boolean).join("\n\n");
  const alreadyAdded = !!answerNote && note.includes(answerNote);
  return (
    <section className="passage-assistant" aria-label={t.title}>
      <div className="passage-assistant-heading">
        <strong>{t.title}</strong>
        <span>AI</span>
      </div>
      <label className="passage-language">
        {t.language}
        <select
          aria-label={t.language}
          value={target}
          onChange={(e) => setTarget(e.target.value as Language)}
        >
          <option value="en">English</option>
          <option value="fr">Français</option>
          <option value="ar">العربية</option>
        </select>
      </label>
      <div className="passage-assistant-actions">
        <button
          type="button"
          className="button secondary"
          disabled={!text.trim() || text.length > 4000 || !!pending}
          onClick={() => void ask("translate")}
        >
          <Translate size={18} />
          {t.translate}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={!text.trim() || text.length > 4000 || !!pending}
          onClick={() => void ask("explain")}
        >
          <Lightbulb size={18} />
          {t.explain}
        </button>
      </div>
      <small className="passage-assistant-hint">
        {text.length > 4000 ? t.long : t.hint}
      </small>
      {pending && (
        <div className="passage-progress">
          <span role="status">{t.working}</span>
          <button
            className="text-button"
            type="button"
            onClick={() => {
              request.current?.abort();
              setPending(null);
            }}
          >
            {t.cancel}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div
          className="passage-answer"
          aria-label={
            result.action === "translate" ? t.translation : t.explanation
          }
          role="region"
        >
          <p dir={target === "ar" ? "rtl" : "ltr"} lang={target}>
            {result.text}
          </p>
          <div className="passage-assistant-actions">
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result.text);
                  setMessage(t.copied);
                } catch {
                  setMessage(t.copyFailed);
                }
              }}
            >
              <Copy size={16} />
              {t.copy}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={nextNote.length > 4000 || alreadyAdded}
              onClick={() => {
                onNote(nextNote);
                setMessage(t.added);
              }}
            >
              <NotePencil size={16} />
              {alreadyAdded ? t.added : t.add}
            </button>
          </div>
          {nextNote.length > 4000 && !alreadyAdded && (
            <small>{t.noteFull}</small>
          )}
        </div>
      )}
      {message && <small role="status">{message}</small>}
    </section>
  );
}
