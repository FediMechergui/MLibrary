import { expect, test, type Page, type Request } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });

const wiki = {
  id: "wikisource:en:54321",
  source: "wikisource",
  sourceUrl: "https://en.wikisource.org/?curid=54321",
  title: "A Walk by the Sea",
  authors: ["Wikisource"],
  language: "en",
  languages: ["en"],
  subjects: [],
  description: "",
  rights: "Wikisource attribution",
  access: "read",
  formats: ["TXT"],
};
const match = {
  id: wiki.id,
  cover: "https://covers.openlibrary.org/b/id/888-L.jpg?default=false",
  coverSource: "https://openlibrary.org/works/OL812W",
};
const pixel = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Blank.jpg";
const custom = "https://covers.openlibrary.org/b/id/999-L.jpg?default=false";

async function searchWiki(
  page: Page,
  {
    cover = null,
    matched = false,
  }: { cover?: string | null; matched?: boolean } = {},
) {
  const lookups: Request[] = [];
  await page.route("**/data/featured.json", (r) =>
    r.fulfill({ json: { books: [] } }),
  );
  await page.route("**/api/discovery-preview**", (r) =>
    r.fulfill({ json: {} }),
  );
  await page.route("**/api/trending**", (r) =>
    r.fulfill({ json: { books: [] } }),
  );
  await page.route("**/api/book-tags?**", (r) =>
    r.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.route("**/api/search?**", (r) => {
    const live = new URL(r.request().url()).searchParams.get("lane") === "live";
    return r.fulfill({
      json: {
        books: live ? [{ ...wiki, cover }] : [],
        sources: live ? [{ source: "wikisource", count: 1 }] : [],
        errors: [],
        page: 1,
        hasMore: false,
      },
    });
  });
  await page.route("**/api/cover-backfill**", (r) => {
    lookups.push(r.request());
    return r.fulfill({ json: { matches: matched ? [match] : [] } });
  });
  await page.route("https://covers.openlibrary.org/**", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="#547062"/></svg>',
    }),
  );
  await page.route(pixel, (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }),
  );
  await mockReadiness(page, { [wiki.id]: "text" });
  await page.goto("/");
  const search = page.getByRole("textbox", { name: "Search the catalogue" });
  await search.fill(wiki.title);
  await search.press("Enter");
  const card = page.locator("#catalogue .book-card");
  await expect(card.locator(".book-open")).toHaveAttribute(
    "aria-label",
    wiki.title,
  );
  await card.scrollIntoViewIfNeeded();
  return { card, lookups };
}

const savedBook = (page: Page) =>
  page.evaluate(
    (id) =>
      JSON.parse(localStorage.getItem("mlibrary:v1") || "{}").shelf?.[id]?.book,
    wiki.id,
  );

test("a visible Wikisource result can borrow cover art while keeping its text source and citation", async ({
  page,
}) => {
  const { card, lookups } = await searchWiki(page, { matched: true });
  await expect(card.locator(".book-cover img")).toHaveAttribute(
    "src",
    match.cover,
  );
  await expect(card.locator(".book-cover .cover-art")).toHaveCount(0);
  expect(lookups).toHaveLength(1);
  expect(lookups[0].method()).toBe("POST");
  expect(new URL(lookups[0].url()).searchParams.get("scope")).toBe("catalogue");
  expect(lookups[0].postDataJSON().books).toEqual([
    expect.objectContaining({ id: wiki.id, title: wiki.title, author: "" }),
  ]);
  await card.locator(".save-button").click();
  await expect
    .poll(() => savedBook(page))
    .toMatchObject({
      ...match,
      source: wiki.source,
      sourceUrl: wiki.sourceUrl,
    });
  await card.locator(".book-open").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".detail-cover img")).toHaveAttribute(
    "src",
    match.cover,
  );
  await dialog.locator(".edition-citation summary").click();
  const reference = await dialog
    .locator(".edition-citation textarea")
    .inputValue();
  expect(reference).toContain(wiki.sourceUrl);
  expect(reference).not.toContain(match.coverSource);
});

test("a one-pixel provider placeholder falls back to titled art without a lookup loop", async ({
  page,
}) => {
  await page.clock.install();
  const { card, lookups } = await searchWiki(page, { cover: pixel });
  await expect.poll(() => lookups.length).toBe(1);
  await page.getByRole("button", { name: "Cover grid" }).click();
  const cover = card.locator(".book-cover");
  await expect(cover.locator(".cover-art")).toBeVisible();
  await expect(cover).toContainText(wiki.title);
  await card.locator(".book-open").click();
  await expect(page.locator(".detail-cover .cover-art")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.clock.fastForward(5000);
  await expect(cover.locator(".cover-art")).toBeVisible();
  expect(lookups).toHaveLength(1);
});

test("turning off automatic covers also pauses catalogue matching", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() =>
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({ version: 1, preferences: { autoCovers: false } }),
    ),
  );
  const { card, lookups } = await searchWiki(page, { matched: true });
  await page.getByRole("button", { name: "Cover grid" }).click();
  await page.clock.fastForward(5000);
  await expect(card.locator(".book-cover .cover-art")).toBeVisible();
  expect(lookups).toEqual([]);
});

test("a saved custom cover wins when the same edition appears in search", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(
    (book) => {
      const entry = {
        book,
        status: "want",
        addedAt: 1,
        tags: ["Travel"],
        bookmarks: [],
      };
      localStorage.setItem(
        "mlibrary:v1",
        JSON.stringify({ version: 1, shelf: { [book.id]: entry } }),
      );
    },
    { ...wiki, cover: custom, coverMode: "custom" },
  );
  const { card, lookups } = await searchWiki(page, { matched: true });
  await page.clock.fastForward(5000);
  await expect(card.locator(".book-cover img")).toHaveAttribute("src", custom);
  expect(await savedBook(page)).toMatchObject({
    cover: custom,
    coverMode: "custom",
  });
  expect(lookups).toEqual([]);
});
