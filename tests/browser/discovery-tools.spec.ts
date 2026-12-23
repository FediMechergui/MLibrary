import { expect, test, type Page } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

const textEdition = {
  id: "gutenberg:93123",
  source: "gutenberg",
  title: "Lanterns & Maps",
  authors: ["Lovelace, Ada"],
  language: "en",
  languages: ["en"],
  subjects: ["History"],
  access: "read",
  formats: ["TXT"],
  cover: null,
  description: "",
  sourceUrl: "https://www.gutenberg.org/ebooks/93123",
  rights: "Gutenberg credit",
  year: 1899,
};
const archiveUrl = "https://archive.org/details/edition-pdf";
const pdfEdition = {
  ...textEdition,
  id: "archive:edition-pdf",
  source: "archive",
  authors: ["Ada Lovelace"],
  access: "source",
  formats: ["PDF"],
  sourceUrl: archiveUrl + "?token=secret&tracking=private#fragment",
  rights: "Archive credit",
  year: 2001,
  publisher: "River Press",
  isbn: ["0-306-40615-2"],
};
const work = {
  ...textEdition,
  id: "openlibrary:OL442W",
  source: "openlibrary",
  title: "A Distant Harbour",
  sourceUrl: "https://openlibrary.org/works/OL442W",
  year: 1813,
  formats: [],
  rights: "Open Library credit",
  access: "source",
};

// This suite supplies a deterministic starter collection. A production service
// worker can otherwise serve the real offline collection before the fixture.
test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });

async function openDiscover(page: Page) {
  const searches: string[] = [],
    charts: string[] = [];
  await page.route("**/data/featured.json", (route) =>
    route.fulfill({ json: { books: [textEdition] } }),
  );
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({
      json: {
        gutenberg: {
          count: 1,
          books: [
            {
              ...textEdition,
              id: "gutenberg:93124",
              title: "Other Shores",
              sourceUrl: "https://www.gutenberg.org/ebooks/93124",
            },
          ],
        },
      },
    }),
  );
  await page.route("**/api/trending**", (route) => {
    charts.push(
      new URL(route.request().url()).searchParams.get("language") || "",
    );
    return route.fulfill({
      json: {
        books: [
          work,
          work,
          { ...work, id: "openlibrary:OL443W", title: textEdition.title },
        ],
        updatedAt: "2026-01-01T00:00:00Z",
        sourceUrl: "https://openlibrary.org/trending/daily",
      },
    });
  });
  await page.route("**/api/search?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    searches.push(params.get("q") || "");
    const book = params.get("lane") === "live" ? pdfEdition : textEdition;
    return route.fulfill({
      json: {
        books: [book],
        sources: [{ source: book.source, count: 1 }],
        page: 1,
        hasMore: false,
        errors: [],
      },
    });
  });
  await mockReadiness(page, {
    [textEdition.id]: "text",
    [pdfEdition.id]: "pdf",
    [work.id]: "text",
    "gutenberg:93124": "text",
    "openlibrary:OL443W": "text",
  });
  await page.goto("/");
  await expect(page.locator("#catalogue .book-open")).toHaveAttribute(
    "aria-label",
    textEdition.title,
  );
  return {
    searches,
    charts,
    search: page.getByRole("textbox", { name: "Search the catalogue" }),
  };
}

test("autocomplete keeps drafts local and submits only the chosen title", async ({
  page,
}) => {
  await page.clock.install();
  const { search, searches } = await openDiscover(page);
  const leakedDrafts: string[] = [];
  page.on("request", (request) => {
    if (/\bLanter?\b/i.test(request.url() + " " + (request.postData() || ""))) {
      leakedDrafts.push(request.url());
    }
  });
  const suggestions = page.getByRole("listbox", { name: "Search suggestions" });
  await search.fill("Lante");
  await expect(
    suggestions.getByRole("option", { name: textEdition.title }),
  ).toBeVisible();
  await search.press("Escape");
  await expect(suggestions).toHaveCount(0);
  await search.fill("Lanter");
  await search.press("ArrowDown");
  await expect(suggestions.getByRole("option", { selected: true })).toHaveText(
    textEdition.title,
  );
  await page.clock.fastForward(1000);
  expect(searches).toEqual([]);
  await search.press("Enter");
  await expect(page.locator("#catalogue .edition-total")).toHaveText("2");
  expect(leakedDrafts).toEqual([]);
  expect([...new Set(searches)]).toEqual([textEdition.title]);
  await page.locator(".header-search").getByTitle("Clear search").click();
  await expect(search).toHaveValue("");
  await expect(
    page.getByRole("group", { name: "Refine these results" }),
  ).toHaveCount(0);
  await expect(page.locator(".discovery-preview")).toBeVisible();
});

async function searchEditions(page: Page) {
  const { search } = await openDiscover(page);
  await search.fill("Lanterns");
  await search.press("Enter");
  const tools = page.getByRole("group", { name: "Refine these results" });
  const format = tools.getByLabel("All formats"),
    year = tools.getByLabel("Any year");
  await expect(year.locator("option")).toHaveCount(3);
  return { tools, format, year, results: page.locator("#catalogue") };
}

test("layout switches preserve filters and all filters must match one edition", async ({
  page,
}) => {
  const { tools, format, year, results } = await searchEditions(page);
  const cards = results.locator(".book-open"),
    caption = results.locator(".edition-caption");
  await expect(results.locator(".result-list .book-open")).toHaveCount(1);
  await expect(caption).toContainText("Project Gutenberg");
  await format.selectOption("PDF");
  await year.selectOption("1899");
  await expect(cards).toHaveCount(0);
  await expect(results).toContainText("No matching editions in these results");
  await year.selectOption("2001");
  await expect(caption).toHaveText(/Internet Archive.*2001.*PDF/);
  await tools.getByRole("button", { name: "Cover grid" }).click();
  await expect(results.locator(".result-list")).toHaveCount(0);
  await expect(results.locator(".book-grid .book-open")).toHaveCount(1);
  await tools.getByRole("button", { name: "Compact list" }).click();
  await expect(results.locator(".result-list .edition-caption")).toContainText(
    "Internet Archive",
  );
  await expect(tools.getByRole("button", { name: "Read now" })).toHaveCount(0);
  await tools.getByRole("button", { name: "Clear filters" }).click();
  await expect(format).toHaveValue("");
  await expect(year).toHaveValue("");
  await expect(caption).toHaveText(/Project Gutenberg.*1899.*TXT/);
  await expect(results.locator(".edition-total")).toHaveText("2");
});

test("the promoted edition supplies every citation format without private URL data", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) =>
          sessionStorage.setItem("copied", text),
      },
    });
  });
  const { format, results } = await searchEditions(page);
  await format.selectOption("PDF");
  await results.locator(".book-open").click();
  const detail = page.locator(".book-detail");
  await expect(detail).toContainText(pdfEdition.rights);
  await expect(detail).not.toContainText(textEdition.rights);
  const cite = detail.locator(".edition-citation");
  await cite.locator("summary").click();
  const output = cite.getByRole("textbox", { name: "Reference" });
  for (const [style, expected] of [
    [
      "Reference",
      [
        "Ada Lovelace",
        "Lanterns & Maps",
        "River Press",
        "2001",
        "Internet Archive",
        "ISBN 9780306406157",
      ],
    ],
    [
      "BibTeX",
      [
        "@book{mlibrary",
        "Lanterns \\& Maps",
        "year = {2001}",
        "url = {" + archiveUrl + "}",
      ],
    ],
    [
      "RIS",
      [
        "TY  - BOOK",
        "AU  - Ada Lovelace",
        "PY  - 2001",
        "SN  - 9780306406157",
        "UR  - " + archiveUrl,
        "ER  -",
      ],
    ],
  ] as const) {
    await cite.getByRole("button", { name: style, exact: true }).click();
    const text = await output.inputValue();
    for (const part of expected) expect(text).toContain(part);
    expect(text).toContain(archiveUrl);
    expect(text).not.toMatch(
      /token|secret|tracking|private|fragment|1899|Gutenberg/,
    );
    await cite.getByRole("button", { name: "Copy citation" }).click();
    await expect(cite.getByRole("status")).toHaveText("Citation copied");
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(
      text,
    );
  }
});

test("trending deduplicates featured works and distinguishes first publication from an edition year", async ({
  page,
}) => {
  const { charts } = await openDiscover(page);
  const shelf = page.getByRole("region", { name: "Trending today" });
  await expect(
    shelf.getByRole("button", { name: "Open Library daily chart" }),
  ).toBeVisible();
  await expect(shelf.locator(".book-open")).toHaveAttribute(
    "aria-label",
    work.title,
  );
  expect([...new Set(charts)]).toEqual(["en"]);
  await shelf.locator(".book-open").click();
  const cite = page.locator(".edition-citation");
  await cite.locator("summary").click();
  await cite.getByRole("button", { name: "RIS" }).click();
  const ris = await cite
    .getByRole("textbox", { name: "Reference" })
    .inputValue();
  expect(ris).toContain("N1  - First published 1813");
  expect(ris).not.toContain("PY  -");
});

test("disabling Open Library skips the chart request while other shelves still load", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({
        version: 1,
        sources: { openlibrary: { enabled: false } },
      }),
    ),
  );
  const { charts } = await openDiscover(page);
  await expect(page.locator(".discovery-preview")).toContainText(
    "Other Shores",
  );
  await expect(page.locator(".trending-shelf")).toHaveCount(0);
  expect(charts).toEqual([]);
});

test("expanded topics fit a 320px phone and run the selected search", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const { search, searches } = await openDiscover(page);
  const topics = page.getByRole("region", { name: "Explore by topic" });
  await topics.getByRole("button", { name: "All topics" }).click();
  await expect(topics.locator(".topic-track button")).toHaveCount(82);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await topics
    .getByRole("button", { name: "Dark romance", exact: true })
    .click();
  await expect(search).toHaveValue("Dark romance");
  await expect.poll(() => searches[0]).toBe("Dark romance");
});
test("a verified chart edition opens in the reader without another search", async ({
  page,
}) => {
  await page.route("**/api/content?**", (route) => {
    expect(new URL(route.request().url()).searchParams.get("id")).toBe(work.id);
    return route.fulfill({
      json: {
        type: "text",
        text: "A distant harbour at dawn. ".repeat(100),
        chapters: [],
        sourceUrl: work.sourceUrl,
        attribution: work.rights,
      },
    });
  });
  const { searches } = await openDiscover(page);
  await page.locator(".trending-shelf .book-open").first().click();
  const detail = page.getByRole("dialog");
  await expect(
    detail.getByRole("button", { name: "Find another edition" }),
  ).toHaveCount(0);
  await detail
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(page.locator(".text-page").first()).toContainText(
    "A distant harbour at dawn.",
  );
  expect(searches).toEqual([]);
});
