import type { Language } from "../types";
const text = {
  en: {
    title: "Focus & lighting",
    awake: "Keep screen awake",
    awakeHint:
      "Keep the screen on while reading. Your normal timeout returns when you leave the reader.",
    dnd: "Do Not Disturb",
    quiet: "Silence interruptions while reading. Alarms stay on.",
    grant: "Allow Do Not Disturb access",
    permission:
      "Android needs your permission once. Allow MLibrary, return here, then turn on Do Not Disturb.",
    web: "Notification silencing is available in the Android app. On the web, use your device’s Do Not Disturb setting.",
    paused: "Your device has paused Do Not Disturb.",
    brightness: "Reading brightness",
    system: "Use device brightness",
    dim: "On the web, this dims the reading surface; device brightness stays unchanged.",
    restored:
      "Your previous settings return when you leave the reader or switch apps.",
    error:
      "The setting could not be applied. Check Android permissions and try again.",
    streak: "Reading streak",
    days: "days",
    best: "Best streak",
    today: "Today’s reading",
    hint: "One minute of reading keeps your streak. Yesterday’s streak stays active until today ends.",
    achievements: "Achievements",
    earned: "Earned",
    locked: "In progress",
    view: "View reading journey",
    goal: "Daily goal reached",
    remaining: "min to your daily goal",
    covers: "Fill missing covers",
    coverHint:
      "Match missing artwork on visible catalogue books and your shelf using Open Library and Wikisource. Your cover choices are preserved.",
    coverOn: "Automatic covers are on",
    coverOff: "Automatic covers are paused",
  },
  fr: {
    title: "Concentration et lumière",
    awake: "Garder l’écran allumé",
    awakeHint:
      "L’écran reste allumé pendant la lecture. La mise en veille habituelle revient en quittant le lecteur.",
    dnd: "Ne pas déranger",
    quiet:
      "Coupez les interruptions pendant la lecture. Les alarmes restent actives.",
    grant: "Autoriser Ne pas déranger",
    permission:
      "Android demande votre autorisation. Autorisez MLibrary, revenez ici, puis activez Ne pas déranger.",
    web: "Le silence des notifications est disponible dans l’application Android. Sur le web, utilisez le mode Ne pas déranger de votre appareil.",
    paused: "Votre appareil a suspendu Ne pas déranger.",
    brightness: "Luminosité de lecture",
    system: "Luminosité de l’appareil",
    dim: "Sur le web, seule la surface de lecture est assombrie.",
    restored:
      "Vos réglages précédents reviennent en quittant la lecture ou en changeant d’application.",
    error:
      "Réglage impossible. Vérifiez les autorisations Android et réessayez.",
    streak: "Jours consécutifs",
    days: "jours",
    best: "Meilleure série",
    today: "Lecture du jour",
    hint: "Une minute de lecture prolonge votre série. Celle d’hier reste active jusqu’à la fin de la journée.",
    achievements: "Réussites",
    earned: "Obtenu",
    locked: "En cours",
    view: "Voir mon parcours",
    goal: "Objectif quotidien atteint",
    remaining: "min avant votre objectif",
    covers: "Compléter les couvertures",
    coverHint:
      "Open Library et Wikisource complètent les couvertures manquantes du catalogue visible et de votre bibliothèque. Vos choix sont conservés.",
    coverOn: "Couvertures automatiques activées",
    coverOff: "Couvertures automatiques en pause",
  },
  ar: {
    title: "التركيز والإضاءة",
    awake: "إبقاء الشاشة مضاءة",
    awakeHint:
      "تبقى الشاشة مضاءة أثناء القراءة وتعود مهلة الإطفاء المعتادة عند مغادرة القارئ.",
    dnd: "عدم الإزعاج",
    quiet: "أوقف المقاطعات أثناء القراءة مع إبقاء المنبهات مفعلة.",
    grant: "السماح بعدم الإزعاج",
    permission:
      "يحتاج أندرويد إلى إذنك مرة واحدة. اسمح لتطبيق MLibrary ثم عد وفعّل عدم الإزعاج.",
    web: "كتم الإشعارات متاح في تطبيق أندرويد. على الويب استخدم وضع عدم الإزعاج في جهازك.",
    paused: "أوقف جهازك وضع عدم الإزعاج مؤقتًا.",
    brightness: "إضاءة القراءة",
    system: "استخدام إضاءة الجهاز",
    dim: "على الويب يتم تعتيم سطح القراءة فقط دون تغيير إضاءة الجهاز.",
    restored:
      "تعود إعداداتك السابقة عند مغادرة القارئ أو الانتقال إلى تطبيق آخر.",
    error: "تعذّر تطبيق الإعداد. تحقق من أذونات أندرويد وحاول مجددًا.",
    streak: "سلسلة القراءة",
    days: "أيام",
    best: "أفضل سلسلة",
    today: "قراءة اليوم",
    hint: "دقيقة واحدة تحافظ على سلسلتك. تبقى سلسلة الأمس فعالة حتى نهاية اليوم.",
    achievements: "الإنجازات",
    earned: "مكتسب",
    locked: "قيد التقدم",
    view: "عرض رحلة القراءة",
    goal: "اكتمل هدف اليوم",
    remaining: "دقيقة لإكمال هدفك اليومي",
    covers: "إكمال الأغلفة الناقصة",
    coverHint:
      "يُكمل Open Library وويكي مصدر الأغلفة الناقصة للكتب المعروضة وفي مكتبتك مع الاحتفاظ باختياراتك.",
    coverOn: "الأغلفة التلقائية مفعّلة",
    coverOff: "الأغلفة التلقائية متوقفة",
  },
};
export const comfortText = (language: Language) => text[language];
