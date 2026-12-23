import { expect, test, type Page } from "@playwright/test";
import { openSavedBook } from "./reader-fixtures";
import type { Book, BookContent } from "../../src/types";

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });

const work: Book = {
  id: "openlibrary:OL66554W",
  title: "Pride and Prejudice",
  authors: ["Jane Austen"],
  language: "en",
  languages: ["en", "fr"],
  source: "openlibrary",
  sourceUrl: "https://openlibrary.org/works/OL66554W",
  cover: null,
  subjects: [],
  description: "",
  access: "source",
  rights: "Availability depends on the edition",
  formats: [],
};
const edition: Book = {
  ...work,
  id: "gutenberg:1342",
  authors: ["Austen, Jane"],
  languages: ["en"],
  source: "gutenberg",
  sourceUrl: "https://www.gutenberg.org/ebooks/1342",
  access: "read",
  rights: "Project Gutenberg",
  formats: ["TXT"],
};

type SourceResponse = Extract<BookContent, { type: "source" }>;

function unavailable(alternative: Book | null): SourceResponse {
  return {
    type: "source",
    reason: "no-edition",
    url: work.sourceUrl,
    available: false,
    message: "No readable edition",
    attribution: "Open Library",
    alternative,
  };
}

async function openWork(
  page: Page,
  response: SourceResponse,
  disabled = false,
) {
  await page.route("**/api/content?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("id")).toBe(work.id);
    expect(params.get("language")).toBe(work.language);
    if (disabled)
      expect(params.get("exclude")?.split(",")).toContain("gutenberg");
    return route.fulfill({ json: response });
  });
  await openSavedBook(
    page,
    work,
    disabled ? { gutenberg: { enabled: false } } : {},
  );
}

async function shelf(page: Page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf || {},
  );
}

test("opening a saved Open Library work reads the matching book and preserves the original", async ({
  page,
}) => {
  await openWork(page, unavailable(edition));
  await expect(page.locator(".text-page").first()).toContainText(
    "The Project Gutenberg eBook of Pride and Prejudice",
  );
  await expect(page.locator(".unavailable-edition, .source-panel")).toHaveCount(
    0,
  );
  const saved = await shelf(page);
  expect(Object.keys(saved).sort()).toEqual([edition.id, work.id].sort());
  expect(saved[work.id].status).toBe("want");
  expect(saved[edition.id].book).toMatchObject({
    source: edition.source,
    sourceUrl: edition.sourceUrl,
    authors: edition.authors,
  });
});

test("a failed alternate download keeps the original Open Library link", async ({
  page,
}) => {
  await page.route("**/data/gutenberg-1342.json", (route) => route.abort());
  await page.route(work.sourceUrl, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Original work</h1>" }),
  );
  await openWork(page, unavailable(edition));
  const error = page.locator('.reader-message[role="alert"]');
  await expect(error).toBeVisible();
  await expect(page.locator(".source-panel")).toHaveCount(0);
  await error.getByRole("button", { name: "Original edition" }).click();
  await expect(page.locator(".source-panel iframe")).toHaveAttribute(
    "src",
    work.sourceUrl,
  );
  const saved = await shelf(page);
  expect(Object.keys(saved)).toEqual([work.id]);
  expect(saved[work.id]).toMatchObject({ status: "want", offline: false });
});

const recoveryCases: [string, Book | null, boolean][] = [
  [
    "a different language",
    { ...edition, language: "fr", languages: ["fr"] },
    false,
  ],
  [
    "a different author",
    { ...edition, authors: ["A different author"] },
    false,
  ],
  ["a disabled source", edition, true],
  ["no match", null, false],
];
for (const [reason, alternative, disabled] of recoveryCases) {
  test(`Open Library keeps source recovery available for ${reason}`, async ({
    page,
  }) => {
    await openWork(page, unavailable(alternative), disabled);
    await expect(
      page.locator(".unavailable-edition").getByRole("button", {
        name: "Open source reader",
      }),
    ).toBeVisible();
    await expect(page.locator(".text-page, .source-panel")).toHaveCount(0);
    const saved = await shelf(page);
    expect(Object.keys(saved)).toEqual([work.id]);
    expect(saved[work.id]).toMatchObject({ status: "want", offline: false });
  });
}

const scan = {
  type: "source",
  url: "https://archive.org/details/scan-one",
  embedUrl: "https://archive.org/embed/scan-one",
  alternative: null,
  available: true,
  message: "",
  attribution: "Open Library",
} satisfies SourceResponse;

async function interceptScans(page: Page) {
  const requests: string[] = [];
  await page.route(
    /^https:\/\/archive\.org(?:\.example\.invalid)?\//,
    (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        contentType: "text/html",
        body: "<h1>Public scan</h1>",
      });
    },
  );
  return requests;
}

test("a verified public scan opens directly inside the Open Library reader", async ({
  page,
}) => {
  const requests = await interceptScans(page);
  await openWork(page, scan);
  const frame = page.locator(".reader .source-reader iframe");
  await expect(frame).toHaveAttribute("src", scan.embedUrl);
  await expect(
    frame.contentFrame().getByRole("heading", { name: "Public scan" }),
  ).toBeVisible();
  await expect(page.locator(".source-panel, .unavailable-edition")).toHaveCount(
    0,
  );
  expect(requests).toContain(scan.embedUrl);
});

for (const [reason, override] of [
  ["a different item", { embedUrl: "https://archive.org/embed/scan-two" }],
  [
    "a different host",
    { embedUrl: "https://archive.org.example.invalid/embed/scan-one" },
  ],
  ["an unavailable scan", { available: false }],
] as const) {
  test(`Open Library never automatically loads an embed for ${reason}`, async ({
    page,
  }) => {
    const requests = await interceptScans(page);
    await openWork(page, { ...scan, ...override });
    await expect(page.locator(".unavailable-edition")).toBeVisible();
    await expect(page.locator(".reader iframe, .source-panel")).toHaveCount(0);
    expect(requests).toEqual([]);
  });
}
