import { parseHTML } from "linkedom";
import { searchAco } from "../server/aco-catalog.mjs";
import { upstreamFetch } from "../server/upstream.mjs";

const clean = (value) => value?.replace(/\s+/gu, " ").trim();
const text = (element) => clean(element?.textContent);
const languageCodes = ["ar", "fr", "en"];

async function read(url) {
  const response = await upstreamFetch(url, { timeoutMs: 30000, retries: 2 });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response.text();
}

async function aco() {
  // Small offline index for discovery. Other queries use NYU's live catalogue.
  const rows = [];
  for (const q of [
    "جبران",
    "تاريخ",
    "الفلسفة",
    "الأدب",
    "ألف ليلة وليلة",
    "الشعر",
    "القاهرة",
    "العلم",
    "طه حسين",
    "لبنان",
  ]) {
    rows.push(...(await searchAco({ q })).rows);
  }
  return rows;
}

const storiesRoot = "https://www.storybookscanada.ca";
export function storyList(html, language) {
  const { document } = parseHTML(html);
  const stories = new Map();
  for (const card of document.querySelectorAll(".card")) {
    const href = card.querySelector(".card-header a")?.getAttribute("href");
    const key = href?.match(/^\/stories\/(?:en|ar|fr)\/(\d{4})\/$/)?.[1];
    const title = text(card.querySelector(".card-title"));
    if (!key || !title || href !== `/stories/${language}/${key}/`) continue;
    const image = card.querySelector(".card-image img")?.getAttribute("src");
    stories.set(key, {
      title,
      language,
      sourceUrl: storiesRoot + href,
      subjects: [
        "Children's stories",
        "African Storybook",
        text(card.querySelector(".bar-item")),
      ].filter(Boolean),
      cover: image?.startsWith(`/images/${key}/`)
        ? storiesRoot + image
        : undefined,
    });
  }
  return stories;
}

async function storybooks() {
  const lists = {};
  for (const language of languageCodes)
    lists[language] = storyList(
      await read(`${storiesRoot}/stories/${language}/`),
      language,
    );
  const rows = [];
  for (const [id, english] of lists.en) {
    // One colophon per work supplies the original writer for all translations.
    const { document } = parseHTML(await read(english.sourceUrl));
    const filename = document
      .querySelector('a[href^="/pdf/en/en-"]')
      ?.getAttribute("href")
      ?.match(/^\/pdf\/en\/en-(\d{4}_[a-zA-Z0-9_-]+)\.pdf$/)?.[1];
    if (!filename?.startsWith(id + "_"))
      throw new Error("Missing Storybooks PDF: " + id);
    const writer = [...document.querySelectorAll("h5")]
      .map(text)
      .find((s) => s.startsWith("Written by:"))
      ?.replace(/^Written by:\s*/, "");
    const license = document
      .querySelector('a[href*="creativecommons.org/licenses/"]')
      ?.getAttribute("href");
    const rights =
      (license || "Creative Commons") +
      " · See each edition for translation and illustration credits.";
    for (const pair of ["en", "fr", "ar", "ar-en", "ar-fr", "en-fr"]) {
      const [language, other] = pair.split("-");
      const story = lists[language].get(id);
      const translation = lists[other]?.get(id);
      if (!story || (other && !translation)) continue;
      rows.push({
        ...story,
        key: `${pair}-${id}`,
        title: translation
          ? `${story.title} · ${translation.title}`
          : story.title,
        authors: writer ? [writer] : [],
        languages: pair.split("-"),
        rights,
        files: {
          pdf:
            storiesRoot +
            (other
              ? `/editions/bilingual/${pair}/${filename}-bilingual_${pair}.pdf`
              : `/pdf/${pair}/${pair}-${filename}.pdf`),
        },
      });
    }
  }
  return rows;
}

const wellcomeRoot = "https://api.wellcomecollection.org/catalogue/v2/works";
const languages = { ara: "ar", eng: "en", fre: "fr", fra: "fr" };
export function wellcomeEdition(work) {
  if (!/^[a-z0-9]{8}$/.test(work.id)) return null;
  const example = work.id === "napev5wm";
  const language = example ? "ar" : languages[work.languages?.[0]?.id];
  const title = example
    ? "Kitāb Šarḥ Qānūnčah · MS Arabic 26"
    : clean(work.title?.split(" / ")[0]);
  if (!language || !title) return null;
  const locations = (work.items || []).flatMap((item) => item.locations || []);
  const editions = locations.filter(
    (location) =>
      location.locationType?.id === "iiif-presentation" &&
      /^https:\/\/iiif\.wellcomecollection\.org\/presentation\/v2\/b\d{7}[0-9x]$/.test(
        location.url,
      ) &&
      /^(pdm|cc0|cc-by|cc-by-sa)$/.test(location.license?.id) &&
      location.accessConditions?.some((c) => c.status?.id === "open"),
  );
  // A multi-volume catalogue record is not necessarily one complete PDF.
  if (editions.length !== 1) return null;
  const location = editions[0];
  const key = location.url.split("/").pop();
  const authors = (work.contributors || [])
    .filter(
      (c) =>
        c.primary ||
        !c.roles?.length ||
        c.roles.some((r) => r.label === "Author"),
    )
    .map((c) => clean(c.agent?.label))
    .filter(Boolean)
    .slice(0, 6);
  const year =
    Number(
      work.production?.[0]?.dates?.[0]?.label?.match(/\b[12]\d{3}\b/)?.[0],
    ) || undefined;
  return {
    key,
    title,
    authors,
    language,
    year,
    subjects: (work.subjects || [])
      .map((s) => clean(s.label))
      .filter(Boolean)
      .slice(0, 12),
    sourceUrl: `https://wellcomecollection.org/works/${work.id}`,
    cover: work.thumbnail?.url?.startsWith(
      "https://iiif.wellcomecollection.org/thumbs/",
    )
      ? work.thumbnail.url
      : undefined,
    files: { pdf: `https://iiif.wellcomecollection.org/pdf/${key}` },
    rights: location.license.label + " · Wellcome Collection",
  };
}

async function wellcome() {
  const include = "items,languages,contributors,subjects,production";
  const rows = [
    wellcomeEdition(
      JSON.parse(await read(`${wellcomeRoot}/napev5wm?include=${include}`)),
    ),
  ];
  for (const lang of ["ara", "fre", "eng"]) {
    for (let page = 1; page <= 8; page++) {
      const params = new URLSearchParams({
        languages: lang,
        availabilities: "online",
        workType: "a",
        pageSize: 100,
        include,
        page,
      });
      const data = JSON.parse(await read(wellcomeRoot + "?" + params));
      rows.push(...data.results.map(wellcomeEdition));
      if (!data.nextPage) break;
    }
  }
  return rows.filter(Boolean);
}

// The publisher's web catalogue can require interactive verification. Use
// bibliographic fields only from public catalogue snapshots. Neither arbitrary
// download URLs nor file mirrors from the metadata are used by the reader.
export function hindawiRows(titles, contributors, sections = []) {
  const credits = new Map(contributors.map((record) => [record.url, record]));
  const byTitle = new Map();
  for (const { title, author, category } of sections) {
    const group = category + "\n" + title;
    byTitle.set(group, byTitle.has(group) ? null : author);
  }
  const rows = [];
  for (const entry of titles) {
    const key = entry.link?.match(
      /^https:\/\/www\.hindawi\.org\/books\/(\d{8})\/$/,
    )?.[1];
    const title = clean(entry.title);
    if (!key || !title) continue;
    const credit = credits.get("/books/" + key);
    const author = clean(
      credit?.author || byTitle.get(entry.category + "\n" + entry.title),
    );
    const image = `https://s3.amazonaws.com/images.hindawi.org/kalimat/covers/svg/270x360/${key}.svg`;
    rows.push({
      key,
      title,
      language: "ar",
      authors: author ? [author] : [],
      subjects: [clean(entry.category)].filter(Boolean),
      sourceUrl: `https://www.safahat.org/books/${key}/`,
      cover: credit?.img === image ? image : undefined,
      files: { pdf: `https://downloads.hindawi.org/books/${key}.pdf` },
      rights:
        "Hindawi / Safahat · Publisher PDF. See the permission notice in each edition.",
    });
  }
  return rows;
}

async function hindawi() {
  const root = "https://raw.githubusercontent.com/";
  const base = root + "Abdallah4Z/Hindawi-arabic-books-scraper/master/";
  const titles = JSON.parse(await read(base + "books.json"));
  const sections = JSON.parse(
    await read(base + "cleaned_sections/metadata.json"),
  );
  const authors = await read(root + "Ma7moud3ly/hindawi-org/master/books.json");
  // This export contains Python's hexadecimal space escapes in descriptions.
  return hindawiRows(
    titles,
    JSON.parse(authors.replace(/\\x[a-f\d]{2}/gi, " ")),
    sections,
  );
}

async function queryWiki(site, params) {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: 2,
    ...params,
  });
  const result = JSON.parse(await read(`https://${site}/w/api.php?${query}`));
  // Commons occasionally cannot thumbnail one scan and rejects the entire
  // batch. Preserve the direct files and let the reader generate covers.
  if (
    params.iiurlwidth &&
    result.error?.info?.includes("normalize image parameters")
  ) {
    const fallback = { ...params };
    delete fallback.iiurlwidth;
    return queryWiki(site, fallback);
  }
  if (result.error) throw new Error(`${site}: ${result.error.info}`);
  return result;
}

function metadataValue(field) {
  if (!field?.value) return "";
  const { document } = parseHTML(
    "<html><body>" + field.value + "</body></html>",
  );
  return text(document.querySelector(".fn") || document.body);
}

export function commonsEdition(page, language) {
  const info = page.imageinfo?.[0];
  const url = info?.url?.split("?")[0];
  if (
    !page.pageid ||
    page.ns !== 6 ||
    !/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.pdf$/i.test(
      url,
    )
  )
    return null;
  const fields = info.extmetadata;
  const rights = metadataValue(fields?.LicenseShortName);
  if (!/^(Public domain|CC0|CC BY(?:-SA)? [1-4]\.\d)$/i.test(rights))
    return null;
  const artist = metadataValue(fields.Artist);
  const title = (
    metadataValue(fields.ObjectName) || page.title.slice(5)
  ).replace(/\.pdf$/i, "");
  if (!title) return null;
  return {
    key: String(page.pageid),
    language,
    title,
    authors: artist && artist.length < 180 ? [artist] : [],
    sourceUrl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(page.title.slice(5).replaceAll(" ", "_"))}`,
    cover: info.thumburl?.startsWith("https://thumb.wikimedia.org/")
      ? info.thumburl.split("?")[0]
      : undefined,
    files: { pdf: url },
    rights: rights + " · Wikimedia Commons",
  };
}

async function commons() {
  const params = {
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiextmetadatafilter: "Artist|ObjectName|LicenseShortName",
    iiurlwidth: 330,
  };
  const rows = new Map();
  const add = (data, language) => {
    for (const page of data.query?.pages || []) {
      const row = commonsEdition(page, language);
      if (row && !rows.has(row.key)) rows.set(row.key, row);
    }
  };
  const site = "commons.wikimedia.org";
  add(
    await queryWiki(site, {
      ...params,
      titles: "File:ألف ليلة وليلة (الجزء الأول).pdf",
    }),
    "ar",
  );
  for (const [language, category] of [
    ["ar", "Books in Arabic (Files)"],
    ["en", "English-language books"],
    ["fr", "French-language books"],
  ]) {
    let offset = 0;
    for (let page = 0; page < 8; page++) {
      const data = await queryWiki(site, {
        ...params,
        generator: "search",
        gsrnamespace: 6,
        gsrlimit: 50,
        gsroffset: offset,
        gsrsearch: `filemime:application/pdf incategory:"${category}"`,
      });
      add(data, language);
      offset = data.continue?.gsroffset;
      if (!offset) break;
    }
  }
  return [...rows.values()];
}

const fable = "Fables de La Fontaine (éd. 1874)/Le Corbeau et le Renard";
const article = "مجلة الرسالة/العدد 560/الأدب والأخلاق";
const curated = new Map([
  [fable, ["Le Corbeau et le Renard · 1874", "Jean de La Fontaine"]],
  [article, ["الأدب والأخلاق · مجلة الرسالة ٥٦٠", "عمر الدسوقي"]],
  ["موطني", ["موطني", "إبراهيم طوقان"]],
]);

export function exportEdition(page, language, author) {
  if (
    page.ns !== 0 ||
    !page.pageid ||
    page.missing ||
    page.redirect ||
    "disambiguation" in (page.pageprops || {}) ||
    !page.title ||
    page.length < 120 ||
    page.title === "Le Corbeau et le Renard"
  )
    return null;
  const [title, writer] = curated.get(page.title) || [page.title, author];
  const heading = page.title.replaceAll(" ", "_");
  const linked =
    page.links?.length === 1
      ? page.links[0].title.split(":").slice(1).join(":")
      : undefined;
  const attribution = writer || linked;
  const params = new URLSearchParams({
    lang: language,
    page: heading,
    format: "epub-3",
  });
  return {
    key: `${language}-${page.pageid}`,
    language,
    title,
    authors: attribution ? [attribution] : [],
    sourceUrl: `https://${language}.wikisource.org/wiki/${heading.split("/").map(encodeURIComponent).join("/")}`,
    cover: page.thumbnail?.source?.startsWith("https://upload.wikimedia.org/")
      ? page.thumbnail.source
      : undefined,
    files: { epub: "https://ws-export.wmcloud.org/?" + params },
    rights: "Wikisource · See edition history for contributors and licence.",
  };
}

async function wsexport() {
  const params = {
    prop: "info|pageprops|links|pageimages",
    plnamespace: 102,
    pllimit: 500,
    pithumbsize: 330,
    pilimit: 50,
  };
  const rows = new Map();
  const add = (data, language, author) => {
    for (const page of data.query?.pages || []) {
      const row = exportEdition(page, language, author);
      if (row && (!rows.has(row.key) || author)) rows.set(row.key, row);
    }
  };
  for (const [language, titles] of [
    ["ar", article + "|موطني"],
    ["fr", fable],
  ]) {
    add(
      await queryWiki(language + ".wikisource.org", { ...params, titles }),
      language,
    );
  }
  // Editorially selected work/edition pages rather than generic titles or
  // arbitrary full-text matches, which often lead to author or index pages.
  const categories = [
    ["en", "Category:Featured texts", 4],
    ["en", "Category:Validated texts", 6],
    ["fr", "Catégorie:Bon pour export", 10],
    ["ar", "تصنيف:روايات", 1],
    ["ar", "تصنيف:نصوص مصححة", 1],
    ["ar", "تصنيف:مجلة الرسالة/العدد 560", 1],
    ...["إبراهيم طوقان", "أحمد شوقي", "جبران خليل جبران", "المتنبي"].map(
      (author) => ["ar", "تصنيف:" + author, 3, author],
    ),
  ];
  for (const [language, category, limit, author] of categories) {
    let cursor;
    for (let i = 0; i < limit; i++) {
      const data = await queryWiki(language + ".wikisource.org", {
        ...params,
        generator: "categorymembers",
        gcmtitle: category,
        gcmlimit: 50,
        gcmnamespace: 0,
        gcmsort: "timestamp",
        gcmdir: "desc",
        ...(cursor && { gcmcontinue: cursor }),
      });
      add(data, language, author);
      cursor = data.continue?.gcmcontinue;
      if (!cursor) break;
    }
  }
  return [...rows.values()];
}

export const harvesters = {
  aco,
  storybooks,
  wellcome,
  hindawi,
  commons,
  wsexport,
};
