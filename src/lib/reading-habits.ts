import type { AppState, Language } from "../types";

export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function readingHabits(
  state: Pick<AppState, "activity" | "shelf" | "marks">,
  now = new Date(),
) {
  const days = Object.keys(state.activity)
    .filter(
      (day) =>
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        day <= dayKey(now) &&
        state.activity[day] >= 60,
    )
    .sort();
  let best = 0,
    run = 0,
    last = "";
  for (const day of days) {
    const previous = new Date(`${day}T12:00:00`);
    previous.setDate(previous.getDate() - 1);
    run = dayKey(previous) === last ? run + 1 : 1;
    best = Math.max(best, run);
    last = day;
  }
  const date = new Date(now);
  if ((state.activity[dayKey(date)] || 0) < 60)
    date.setDate(date.getDate() - 1);
  let streak = 0;
  while ((state.activity[dayKey(date)] || 0) >= 60) {
    streak++;
    date.setDate(date.getDate() - 1);
  }
  return {
    streak,
    best,
    days: days.length,
    today: Math.max(0, state.activity[dayKey(now)] || 0),
    seconds: Object.values(state.activity).reduce(
      (sum, seconds) => sum + Math.max(0, seconds),
      0,
    ),
    finished: Object.values(state.shelf).filter(
      (entry) => entry.status === "finished",
    ).length,
    quotes: Object.values(state.marks).filter((mark) => mark.quoted).length,
  };
}
export const achievements = [
  {
    id: "firstRead",
    metric: "seconds",
    target: 60,
    title: ["First page", "Première page", "الصفحة الأولى"],
    detail: [
      "Read for one minute",
      "Lire pendant une minute",
      "اقرأ لمدة دقيقة",
    ],
  },
  {
    id: "hourRead",
    metric: "seconds",
    target: 3600,
    title: ["An hour well spent", "Une heure bien remplie", "ساعة مع كتاب"],
    detail: [
      "Read for one hour in total",
      "Lire une heure au total",
      "اقرأ ساعة إجمالًا",
    ],
  },
  {
    id: "fiveHours",
    metric: "seconds",
    target: 18000,
    title: ["A quiet habit", "Une habitude paisible", "عادة هادئة"],
    detail: [
      "Read for five hours in total",
      "Lire cinq heures au total",
      "اقرأ خمس ساعات إجمالًا",
    ],
  },
  {
    id: "longReader",
    metric: "seconds",
    target: 90000,
    title: ["Between the lines", "Entre les lignes", "بين السطور"],
    detail: [
      "Read for 25 hours in total",
      "Lire 25 heures au total",
      "اقرأ ٢٥ ساعة إجمالًا",
    ],
  },
  {
    id: "threeDays",
    metric: "best",
    target: 3,
    title: [
      "Three days together",
      "Trois jours de suite",
      "ثلاثة أيام متتالية",
    ],
    detail: [
      "Keep a three-day streak",
      "Lire trois jours consécutifs",
      "حافظ على سلسلة من ثلاثة أيام",
    ],
  },
  {
    id: "sevenDays",
    metric: "best",
    target: 7,
    title: [
      "A week of stories",
      "Une semaine de lectures",
      "أسبوع من الحكايات",
    ],
    detail: [
      "Keep a seven-day streak",
      "Lire sept jours consécutifs",
      "حافظ على سلسلة من سبعة أيام",
    ],
  },
  {
    id: "thirtyDays",
    metric: "best",
    target: 30,
    title: ["A chapter every day", "Chaque jour, un chapitre", "فصل كل يوم"],
    detail: [
      "Keep a 30-day streak",
      "Lire 30 jours consécutifs",
      "حافظ على سلسلة من ٣٠ يومًا",
    ],
  },
  {
    id: "firstBook",
    metric: "finished",
    target: 1,
    title: ["The final page", "La dernière page", "الصفحة الأخيرة"],
    detail: [
      "Finish your first book",
      "Terminer un premier livre",
      "أكمل كتابك الأول",
    ],
  },
  {
    id: "fiveBooks",
    metric: "finished",
    target: 5,
    title: ["Five worlds", "Cinq univers", "خمسة عوالم"],
    detail: ["Finish five books", "Terminer cinq livres", "أكمل خمسة كتب"],
  },
  {
    id: "tenQuotes",
    metric: "quotes",
    target: 10,
    title: ["Words to keep", "Des mots à garder", "كلمات تبقى"],
    detail: [
      "Save ten quotes",
      "Enregistrer dix citations",
      "احفظ عشرة اقتباسات",
    ],
  },
  {
    id: "fiftyQuotes",
    metric: "quotes",
    target: 50,
    title: [
      "A personal anthology",
      "Une anthologie personnelle",
      "مختاراتك الخاصة",
    ],
    detail: ["Save 50 quotes", "Enregistrer 50 citations", "احفظ ٥٠ اقتباسًا"],
  },
  {
    id: "thirtyReadingDays",
    metric: "days",
    target: 30,
    title: ["Time for books", "Du temps pour lire", "وقت للكتب"],
    detail: [
      "Read on 30 different days",
      "Lire pendant 30 jours différents",
      "اقرأ في ٣٠ يومًا مختلفًا",
    ],
  },
] as const;
export const habitLocale = (values: readonly string[], language: Language) =>
  values[{ en: 0, fr: 1, ar: 2 }[language]];
export function awardAchievements(state: AppState, now = Date.now()): AppState {
  const stats = readingHabits(state, new Date(now));
  const unlocked = achievements.filter(
    (item) =>
      !state.achievements?.[item.id] && stats[item.metric] >= item.target,
  );
  return unlocked.length
    ? {
        ...state,
        achievements: {
          ...state.achievements,
          ...Object.fromEntries(unlocked.map((item) => [item.id, now])),
        },
      }
    : state;
}
/** Split short reading intervals at the user's local midnight, including DST. */
export function addReadingInterval(
  activity: Record<string, number>,
  start: number,
  end: number,
) {
  if (end <= start) return activity;
  const next = { ...activity };
  while (start < end) {
    const day = new Date(start),
      midnight = new Date(start);
    midnight.setHours(24, 0, 0, 0);
    const until = Math.min(end, midnight.getTime());
    const seconds = Math.floor((until - start) / 1000);
    if (seconds > 0) next[dayKey(day)] = (next[dayKey(day)] || 0) + seconds;
    start = until;
  }
  return next;
}
