import type { Language } from "../types";
const messages = {
  en: {
    fullscreen: "Enter fullscreen",
    exitFullscreen: "Exit fullscreen",
    chapters: "Chapters",
    searchChapters: "Find a chapter",
    bookmarkChapter: "Bookmark chapter",
    removeChapter: "Remove chapter bookmark",
    noChapters:
      "This edition has no chapter outline. You can still bookmark pages.",
    noMatches: "No matching chapters",
    chapterSaved: "Chapter bookmarked",
    covers: "Choose a cover",
    findCovers: "Find alternate covers",
    searching: "Finding covers…",
    originalCover: "Original cover",
    generatedCover: "Library cover",
    coverHint:
      "Covers from other editions change only your library’s appearance, not the book file.",
    noCovers:
      "No alternate covers found. Try the book’s original title and author.",
    coverError: "Cover search is unavailable. Your current cover is unchanged.",
    coverCredit: "Cover source",
    curlHint: "Drag a page edge to turn; drag back to cancel.",
  },
  fr: {
    fullscreen: "Passer en plein écran",
    exitFullscreen: "Quitter le plein écran",
    chapters: "Chapitres",
    searchChapters: "Trouver un chapitre",
    bookmarkChapter: "Marquer le chapitre",
    removeChapter: "Retirer le signet du chapitre",
    noChapters:
      "Cette édition ne contient pas de sommaire. Vous pouvez marquer les pages.",
    noMatches: "Aucun chapitre correspondant",
    chapterSaved: "Chapitre marqué",
    covers: "Choisir une couverture",
    findCovers: "Chercher d’autres couvertures",
    searching: "Recherche de couvertures…",
    originalCover: "Couverture d’origine",
    generatedCover: "Couverture de la bibliothèque",
    coverHint:
      "Les couvertures d’autres éditions modifient uniquement l’apparence de votre bibliothèque, pas le fichier du livre.",
    noCovers:
      "Aucune autre couverture trouvée. Essayez le titre original et l’auteur.",
    coverError:
      "La recherche de couvertures est indisponible. Votre couverture est conservée.",
    coverCredit: "Source de la couverture",
    curlHint:
      "Faites glisser le bord pour tourner ; revenez en arrière pour annuler.",
  },
  ar: {
    fullscreen: "القراءة بملء الشاشة",
    exitFullscreen: "الخروج من ملء الشاشة",
    chapters: "الفصول",
    searchChapters: "ابحث عن فصل",
    bookmarkChapter: "حفظ الفصل",
    removeChapter: "إزالة علامة الفصل",
    noChapters: "لا تتضمن هذه النسخة فهرس فصول. يمكنك حفظ علامات الصفحات.",
    noMatches: "لا توجد فصول مطابقة",
    chapterSaved: "تم حفظ الفصل",
    covers: "اختر غلافًا",
    findCovers: "البحث عن أغلفة بديلة",
    searching: "جارٍ البحث عن الأغلفة…",
    originalCover: "الغلاف الأصلي",
    generatedCover: "غلاف المكتبة",
    coverHint: "يغيّر الغلاف مظهر الكتاب في مكتبتك فقط، ولا يغيّر ملف الكتاب.",
    noCovers: "لم نجد أغلفة بديلة. جرّب العنوان الأصلي واسم المؤلف.",
    coverError: "البحث عن الأغلفة غير متاح الآن. لم يتغير غلافك.",
    coverCredit: "مصدر الغلاف",
    curlHint: "اسحب حافة الصفحة لقلبها، وأعدها للخلف للإلغاء.",
  },
};
export const readerUpdateText = (language: Language) => messages[language];
