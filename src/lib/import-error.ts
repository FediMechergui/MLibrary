import type { Language } from "../types";
const messages = {
  en: {
    mobi: "This MOBI could not be decoded. It may be incomplete or use an unsupported Kindle format.",
    timeout:
      "Converting this Kindle book took too long. The import was stopped; you can try another copy.",
    storage:
      "There is not enough storage to save this book. Free some space and try again.",
  },
  fr: {
    mobi: "Ce MOBI n’a pas pu être décodé. Il est peut-être incomplet ou utilise un format Kindle non pris en charge.",
    timeout:
      "La conversion du livre Kindle a pris trop de temps. L’importation a été arrêtée ; essayez une autre copie.",
    storage:
      "L’espace disponible est insuffisant. Libérez de l’espace puis réessayez.",
  },
  ar: {
    mobi: "تعذّر قراءة ملف MOBI. قد يكون غير مكتمل أو بتنسيق Kindle غير مدعوم.",
    timeout:
      "استغرق تحويل كتاب Kindle وقتًا طويلًا. تم إيقاف الاستيراد؛ يمكنك تجربة نسخة أخرى.",
    storage:
      "لا توجد مساحة كافية لحفظ الكتاب. حرّر بعض المساحة ثم أعد المحاولة.",
  },
};
export function importErrorMessage(
  error: unknown,
  language: Language,
  fallback: string,
) {
  if (!(error instanceof Error)) return fallback;
  const t = messages[language];
  if (error.message === "MOBI_DRM") return fallback;
  if (error.name === "QuotaExceededError") return t.storage;
  if (error.message === "MOBI_TIMEOUT") return t.timeout;
  if (/MOBI|KF8/i.test(error.message)) return t.mobi;
  return fallback;
}
