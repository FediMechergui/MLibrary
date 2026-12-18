// MLibrary's editorial taxonomy, not a recovered AnyBooks catalogue.
// Canonical English labels keep shelf filters consistent across book languages.
const rows = [
  [
    "speculative",
    "Vampires",
    "Vampires",
    "مصاصو الدماء",
    "vampire|vampirism|vampirisme|مصاص دماء|مصاص الدماء|مصاصي الدماء|مصاصو دماء|مصاصون",
  ],
  [
    "speculative",
    "Werewolves",
    "Loups-garous",
    "المستذئبون",
    "werewolf|shapeshifters|lycanthropy|loup garou|مستذئب",
  ],
  [
    "speculative",
    "Witches & magic",
    "Sorcières et magie",
    "السحر والساحرات",
    "witches|witchcraft|wizards|sorcery|sorcellerie|سحر|ساحرات",
  ],
  [
    "speculative",
    "Fantasy",
    "Fantasy",
    "الفانتازيا",
    "fantasy fiction|fantastique|خيال فانتازي",
  ],
  [
    "speculative",
    "Dark fantasy",
    "Dark fantasy",
    "الفانتازيا المظلمة",
    "fantasy dark|fantasy fiction dark|fantasy sombre|فانتازيا مظلمة",
  ],
  [
    "speculative",
    "Science fiction",
    "Science-fiction",
    "الخيال العلمي",
    "sci fi|scifi|science fiction|خيال علمي|الخيال العلمي",
  ],
  [
    "speculative",
    "Dystopia",
    "Dystopie",
    "الديستوبيا",
    "dystopian|dystopias|dystopies|ديستوبيا",
  ],
  [
    "speculative",
    "Horror",
    "Horreur",
    "الرعب",
    "horror tales|horror fiction|ghost stories|horreur|رعب",
  ],
  [
    "speculative",
    "Mythology",
    "Mythologie",
    "الأساطير",
    "myths|folklore|mythologie|اساطير",
  ],
  [
    "speculative",
    "Magical realism",
    "Réalisme magique",
    "الواقعية السحرية",
    "magic realism|realisme magique|واقعية سحرية",
  ],
  [
    "romance",
    "Dark romance",
    "Dark romance",
    "الرومانسية المظلمة",
    "romance dark|romances dark|romance sombre|رومانسية مظلمة",
  ],
  [
    "romance",
    "Romance",
    "Romance",
    "الرومانسية",
    "love stories|romance fiction|romans sentimentaux|romantic fiction|رومانسية|قصص حب",
  ],
  [
    "romance",
    "Paranormal romance",
    "Romance paranormale",
    "الرومانسية الخارقة",
    "romance paranormal|romance paranormale|رومانسية خارقة",
  ],
  [
    "romance",
    "Historical romance",
    "Romance historique",
    "الرومانسية التاريخية",
    "romance historical|romance historique|رومانسية تاريخية",
  ],
  [
    "romance",
    "Romantic suspense",
    "Suspense romantique",
    "التشويق الرومانسي",
    "romance suspense|romantic thrillers|suspense romantique|تشويق رومانسي",
  ],
  [
    "romance",
    "Romantic comedy",
    "Comédie romantique",
    "الكوميديا الرومانسية",
    "rom com|romantic comedies|comedie romantique|كوميديا رومانسية",
  ],
  [
    "romance",
    "Enemies to lovers",
    "Ennemis devenus amants",
    "من العداوة إلى الحب",
    "enemies to lovers|ennemis devenus amants",
  ],
  [
    "romance",
    "Slow burn",
    "Amour progressif",
    "الحب المتدرج",
    "slow burn romance|slow burn|amour progressif",
  ],
  [
    "romance",
    "Found family",
    "Famille choisie",
    "العائلة المختارة",
    "found family|chosen family|famille choisie",
  ],
  [
    "mystery",
    "Crime",
    "Crime",
    "الجريمة",
    "crime fiction|criminals|criminels|crimes|جريمة|الجريمة|جرائم|الجرائم",
  ],
  [
    "mystery",
    "Thriller",
    "Thriller",
    "الإثارة",
    "thrillers|thrillers fiction|thrillers general|thriller fiction|اثارة|روايات الإثارة",
  ],
  [
    "mystery",
    "Psychological thriller",
    "Thriller psychologique",
    "الإثارة النفسية",
    "thrillers psychological|psychological suspense|thriller psychologique|اثارة نفسية",
  ],
  [
    "mystery",
    "Mystery",
    "Mystère",
    "الغموض",
    "detective and mystery stories|mystery and detective|mystery fiction|roman policier|romans policiers|polars|polar|غموض|روايات بوليسية|رواية بوليسية|الروايات البوليسية",
  ],
  [
    "mystery",
    "Detective",
    "Enquête policière",
    "التحقيقات",
    "detectives|private investigators|police procedural|detective fiction|enquete policiere|تحقيقات",
  ],
  [
    "mystery",
    "True crime",
    "Crime réel",
    "الجرائم الحقيقية",
    "true crime|crime reel|جرائم حقيقية",
  ],
  [
    "mystery",
    "Espionage",
    "Espionnage",
    "التجسس",
    "spy stories|spies|intelligence officers|espionnage|تجسس",
  ],
  [
    "mystery",
    "Noir",
    "Roman noir",
    "الرواية السوداء",
    "noir fiction|hard boiled|hardboiled|roman noir|رواية سوداء",
  ],
  [
    "history",
    "Revolution",
    "Révolution",
    "الثورة",
    "revolutions|revolutionaries|revolutionary movements|revolution francaise|ثورة|الثورات|ثورات",
  ],
  [
    "history",
    "History",
    "Histoire",
    "التاريخ",
    "historical studies|histoire|تاريخ",
  ],
  [
    "history",
    "Historical fiction",
    "Roman historique",
    "الرواية التاريخية",
    "historical novels|fiction historical|roman historique|romans historiques|رواية تاريخية|روايات تاريخية|الروايات التاريخية",
  ],
  ["history", "War", "Guerre", "الحرب", "war stories|world war|guerre|حرب"],
  [
    "history",
    "Politics",
    "Politique",
    "السياسة",
    "political science|political fiction|politique|سياسة",
  ],
  [
    "history",
    "Social justice",
    "Justice sociale",
    "العدالة الاجتماعية",
    "civil rights|social justice|justice sociale|عدالة اجتماعية",
  ],
  [
    "history",
    "Colonialism",
    "Colonialisme",
    "الاستعمار",
    "colonialism|postcolonialism|colonialisme|استعمار",
  ],
  [
    "literature",
    "Adventure",
    "Aventure",
    "المغامرة",
    "adventure stories|adventure fiction|aventures|مغامرة",
  ],
  [
    "literature",
    "Coming of age",
    "Roman d’apprentissage",
    "رواية النضج",
    "bildungsroman|coming of age|passage a l age adulte|النضج",
  ],
  [
    "literature",
    "Family saga",
    "Saga familiale",
    "الملحمة العائلية",
    "family sagas|sagas|family life fiction|saga familiale|ملحمة عائلية",
  ],
  [
    "literature",
    "Satire",
    "Satire",
    "السخرية",
    "satirical fiction|satirical|satire|سخرية",
  ],
  [
    "literature",
    "Humor",
    "Humour",
    "الفكاهة",
    "humorous stories|humour|humor|فكاهة",
  ],
  ["literature", "Poetry", "Poésie", "الشعر", "poems|poesie|شعر"],
  [
    "literature",
    "Short stories",
    "Nouvelles",
    "القصص القصيرة",
    "short fiction|nouvelles|قصص قصيرة",
  ],
  ["literature", "Drama", "Théâtre", "المسرح", "plays|theatre|مسرح"],
  [
    "literature",
    "Classics",
    "Classiques",
    "الكلاسيكيات",
    "classic literature|classic fiction|classiques|كلاسيكيات",
  ],
  [
    "literature",
    "Fiction",
    "Fiction",
    "الخيال الأدبي",
    "fiction|belletristik|romans|روايات|رواية|الروايات",
  ],
  [
    "literature",
    "Literature",
    "Littérature",
    "الأدب",
    "literary fiction|literature|litterature|ادب",
  ],
  [
    "ideas",
    "Philosophy",
    "Philosophie",
    "الفلسفة",
    "philosophical|philosophie|فلسفة",
  ],
  ["ideas", "Psychology", "Psychologie", "علم النفس", "psychologie|علم النفس"],
  ["ideas", "Science", "Sciences", "العلوم", "natural science|sciences|علوم"],
  ["ideas", "Religion", "Religion", "الدين", "religious studies|religions|دين"],
  [
    "ideas",
    "Spirituality",
    "Spiritualité",
    "الروحانية",
    "spiritual life|spiritualite|روحانية",
  ],
  [
    "ideas",
    "Biography",
    "Biographie",
    "السيرة",
    "biographies|autobiography|biographie|سيرة ذاتية|تراجم",
  ],
  [
    "ideas",
    "Memoir",
    "Mémoires",
    "المذكرات",
    "memoirs|personal narratives|memoires|مذكرات",
  ],
  [
    "ideas",
    "Self-development",
    "Développement personnel",
    "تطوير الذات",
    "self help|personal development|developpement personnel|تنمية بشرية|تطوير الذات",
  ],
  [
    "ideas",
    "Business",
    "Entreprise",
    "الأعمال",
    "business|entrepreneurship|entreprise|ريادة الاعمال",
  ],
  [
    "ideas",
    "Economics",
    "Économie",
    "الاقتصاد",
    "economic|economics|economie|اقتصاد",
  ],
  [
    "ideas",
    "Travel",
    "Voyage",
    "السفر",
    "travel writing|travel|voyages|رحلات|سفر",
  ],
  [
    "ideas",
    "Nature",
    "Nature",
    "الطبيعة",
    "natural history|ecology|nature|طبيعة",
  ],
  [
    "audience",
    "Young adult",
    "Jeunes adultes",
    "اليافعون",
    "young adult fiction|teen fiction|adolescent fiction|jeune adulte|يافعين|يافعون|اليافعين",
  ],
  [
    "audience",
    "Children",
    "Jeunesse",
    "الأطفال",
    "children s stories|children s literature|juvenile literature|juvenile fiction|litterature jeunesse|اطفال",
  ],
];
rows.push(
  [
    "ideas",
    "Art",
    "Art",
    "الفن",
    "art history|art criticism|beaux arts|فن|فنون",
  ],
  [
    "literature",
    "Women's fiction",
    "Fiction féminine",
    "الأدب النسائي",
    "chick lit|women s fiction|litterature feminine|ادب نسائي",
  ],
  [
    "ideas",
    "Christianity",
    "Christianisme",
    "المسيحية",
    "christian|christianity|christianisme|مسيحية",
  ],
  [
    "literature",
    "Comics",
    "Bandes dessinées",
    "القصص المصورة",
    "comic books|comics|bandes dessinees|قصص مصورة",
  ],
  [
    "literature",
    "Contemporary fiction",
    "Fiction contemporaine",
    "الرواية المعاصرة",
    "contemporary|contemporary fiction|fiction contemporaine|رواية معاصرة",
  ],
  [
    "ideas",
    "Cooking",
    "Cuisine",
    "الطبخ",
    "cookbooks|cookery|cooking|cuisine|طبخ",
  ],
  [
    "ideas",
    "Education",
    "Éducation",
    "التعليم",
    "education|pedagogy|pedagogie|تعليم|تربية",
  ],
  [
    "literature",
    "LGBTQ+ literature",
    "Littérature LGBTQ+",
    "أدب مجتمع الميم",
    "gay and lesbian|lgbt|lgbtq|lgbtq fiction|queer fiction|queer literature|gay fiction|lesbian fiction|ادب مجتمع الميم",
  ],
  [
    "literature",
    "Graphic novels",
    "Romans graphiques",
    "الروايات المصورة",
    "graphic novel|graphic novels|romans graphiques|روايات مصورة",
  ],
  ["ideas", "Music", "Musique", "الموسيقى", "music|musique|موسيقى"],
  [
    "ideas",
    "Nonfiction",
    "Non-fiction",
    "الكتب غير الخيالية",
    "non fiction|nonfiction|ouvrages documentaires|غير خيالي",
  ],
  [
    "speculative",
    "Paranormal",
    "Paranormal",
    "ما وراء الطبيعة",
    "supernatural|paranormal|surnaturel|ما وراء الطبيعة",
  ],
  [
    "ideas",
    "Sexuality",
    "Sexualité",
    "الجنسانية",
    "sex|sexuality|sexualite|جنسانية",
  ],
  ["ideas", "Sports", "Sports", "الرياضة", "sport|sports|athletics|رياضة"],
  [
    "mystery",
    "Suspense",
    "Suspense",
    "التشويق",
    "suspense|suspense fiction|تشويق",
  ],
  [
    "audience",
    "Middle grade",
    "Romans 8–12 ans",
    "أدب الناشئة",
    "middle grade fiction|middle readers|livres 8 12 ans|للناشئة",
  ],
  [
    "literature",
    "Gothic fiction",
    "Roman gothique",
    "الأدب القوطي",
    "gothic novels|gothic horror|romans gothiques|الرواية القوطية|أدب قوطي",
  ],
  [
    "literature",
    "Fairy tales",
    "Contes de fées",
    "الحكايات الخرافية",
    "fairy tale|conte de fees|حكايات خرافية|قصص خرافية",
  ],
  [
    "ideas",
    "Essays",
    "Essais",
    "المقالات",
    "essay collections|essais litteraires|مقالات|فنون المقال",
  ],
  [
    "ideas",
    "Islam",
    "Islam",
    "الإسلام",
    "islamic studies|islamic civilization|civilisation islamique|اسلام|الدراسات الاسلامية",
  ],
  [
    "ideas",
    "Mathematics",
    "Mathématiques",
    "الرياضيات",
    "maths|mathematiques|رياضيات",
  ],
  [
    "ideas",
    "Technology",
    "Technologie",
    "التقنية",
    "technologies|تكنولوجيا|التكنولوجيا|تقنية",
  ],
  [
    "ideas",
    "Artificial intelligence",
    "Intelligence artificielle",
    "الذكاء الاصطناعي",
    "machine learning|apprentissage automatique|ذكاء اصطناعي|تعلم الآلة",
  ],
);
export const normalizeSubject = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const broad = new Set([
  "Fiction",
  "Literature",
  "History",
  "Science",
  "Romance",
  "Fantasy",
]);
export const bookTaxonomy = rows.map(([group, en, fr, ar, extra]) => ({
  id: normalizeSubject(en).replaceAll(" ", "-"),
  group,
  label: en,
  labels: { en, fr, ar },
  specific: !broad.has(en),
  aliases: [
    ...new Set([en, fr, ar, ...extra.split("|")].map(normalizeSubject)),
  ],
}));
const housekeeping =
  /^(accessible book|protected daisy|in ?library|overdrive|large type books|lending library|internet archive wishlist|nyt bestseller.*|fiction in english|general|texts|downloadable books|english literature translations.*|[\d -]+)$/i;
const byLabel = new Map(bookTaxonomy.map((entry) => [entry.label, entry]));
// Index aliases by their first word. A record with hundreds of subjects only
// needs one Unicode normalisation per subject, not one per taxonomy alias.
const aliasIndex = new Map();
for (const entry of bookTaxonomy) {
  for (const alias of entry.aliases) {
    const head = alias.split(" ", 1)[0];
    if (!aliasIndex.has(head)) aliasIndex.set(head, []);
    aliasIndex.get(head).push({ entry, alias: " " + alias + " " });
  }
}
export function meaningfulTags(values = []) {
  // Keep each provider's hierarchy intact: “Fiction / Thrillers / Psychological”
  // conveys a subgenre that would be lost by splitting it into isolated words.
  const matches = new Set(),
    other = [];
  if (!Array.isArray(values)) return [];
  for (const raw of values.slice(0, 500)) {
    if (typeof raw !== "string") continue;
    const text = raw.slice(0, 500).replace(/^#+/, "").trim();
    const key = normalizeSubject(text);
    if (!key || housekeeping.test(key)) continue;
    if (key === "roman") {
      matches.add(byLabel.get("Fiction"));
      continue;
    }
    const subject = " " + key + " ";
    let recognized = false;
    for (const word of new Set(key.split(" "))) {
      for (const { entry, alias } of aliasIndex.get(word) || []) {
        if (!subject.includes(alias)) continue;
        if (
          entry.label === "Science" &&
          /science fiction|political science/.test(key)
        )
          continue;
        if (entry.label === "Fiction" && /non fiction/.test(key)) continue;
        matches.add(entry);
        recognized = true;
      }
    }
    if (!recognized) other.push(text);
  }
  const found = bookTaxonomy.filter((entry) => matches.has(entry));
  found.sort((a, b) => Number(b.specific) - Number(a.specific));
  const tags = found.map((t) => t.label),
    seen = new Set(tags.map(normalizeSubject));
  for (const s of other) {
    for (const part of s.split(/\s+\/\s+|--/)) {
      const tag = part.trim().slice(0, 32),
        key = normalizeSubject(tag);
      if (key && !housekeeping.test(key) && !seen.has(key)) {
        tags.push(tag);
        seen.add(key);
        if (tags.length >= 12) return tags.slice(0, 12);
      }
    }
  }
  return tags.slice(0, 12);
}
export const hasSpecificTags = (tags) =>
  tags.some((tag) => byLabel.get(tag)?.specific);
export const genreLabel = (tag, language = "en") =>
  byLabel.get(tag)?.labels[language] || tag;

// Metadata may arrive from an older endpoint or a restored backup. Keep only
// exact public record URLs and labels supplied by that particular record.
export function tagSourcesFor(sources, tags) {
  if (!Array.isArray(sources) || !tags?.length) return [];
  const records = new Map();
  for (const row of sources.slice(0, 12)) {
    if (typeof row?.url !== "string" || !Array.isArray(row.tags)) continue;
    const { url } = row;
    const name = /^https:\/\/openlibrary\.org\/works\/OL\d{1,16}W$/.test(url)
      ? "Open Library"
      : /^https:\/\/books\.google\.com\/books\?id=[\w-]{1,64}$/.test(url)
        ? "Google Books"
        : null;
    if (!name || row.name !== name) continue;
    const hits = new Set(row.tags.slice(0, 12));
    const previous = records.get(url)?.tags || [];
    const matched = tags.filter(
      (tag) => hits.has(tag) || previous.includes(tag),
    );
    if (matched.length) records.set(url, { name, url, tags: matched });
  }
  return [...records.values()];
}
