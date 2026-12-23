import { test, expect } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";
import { PDFDocument, StandardFonts } from "pdf-lib";
const book = (id: string, title: string) => ({
  id,
  title,
  authors: ["MLibrary Test"],
  language: "en",
  languages: ["en"],
  source: "gutenberg",
  sourceUrl: "",
  cover: null,
  subjects: [],
  description: "",
  access: "read",
  rights: "Test",
  formats: ["TXT"],
});
test("indexed results become readable before a slow provider finishes, without duplicating books", async ({
  page,
}) => {
  let finish: () => void = () => {};
  const hold = new Promise<void>((r) => (finish = r));
  await page.route("**/api/search?**", async (route) => {
    const lane = new URL(route.request().url()).searchParams.get("lane");
    if (lane === "live") await hold;
    await route.fulfill({
      json: {
        books: [
          book(
            "gutenberg:90001",
            lane === "live" ? "Indexed result" : "Indexed result",
          ),
          ...(lane === "live" ? [book("gutenberg:90002", "Later result")] : []),
        ],
        sources: [
          {
            source: lane === "live" ? "archive" : "gutenberg",
            count: 1,
            hasMore: false,
          },
        ],
        errors: [],
        hasMore: false,
        page: 1,
        updatedAt: new Date().toISOString(),
      },
    });
  });
  await mockReadiness(page, {
    "gutenberg:90001": "text",
    "gutenberg:90002": "text",
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Search the catalogue" })
    .fill("test");
  await page
    .getByRole("button", { name: "Search the catalogue", exact: true })
    .click();
  await expect(page.locator("#catalogue .book-card")).toHaveCount(1);
  await expect(page.getByText("Checking more sources…")).toBeVisible();
  finish();
  await expect(page.locator("#catalogue .book-card")).toHaveCount(2);
  await expect(page.getByText("Checking more sources…")).toBeHidden();
});
test("PDF pages reuse rasters, page jump works, and progress survives immediately closing the reader", async ({
  page,
}) => {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 12; i++)
    pdf.addPage([420, 600]).drawText(`Original reading test page ${i}`, {
      x: 30,
      y: 500,
      font,
      size: 18,
    });
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Pages.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(page.locator('[data-pdf-page="0"] .textLayer')).toContainText(
    "page 1",
  );
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Pages", exact: true })
    .click();
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator('[data-pdf-page="1"] .textLayer')).toContainText(
    "page 2",
  );
  await page
    .getByRole("button", { name: "Previous page", exact: true })
    .click();
  await expect(page.locator('[data-pdf-page="0"] canvas')).toHaveAttribute(
    "data-render-source",
    "cache",
  );
  await page
    .getByRole("spinbutton", { name: "Go to page", exact: true })
    .fill("10");
  await page
    .locator(".pdf-jump")
    .getByRole("button", { name: "Go", exact: true })
    .click();
  await expect(page.locator('[data-pdf-page="9"] .textLayer')).toContainText(
    "page 10",
  );
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  expect(
    await page.evaluate(
      () =>
        Object.values<any>(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        )[0].progress.position,
    ),
  ).toBe(9);
});
test("mobile navigation restores scroll and the shelf filters locally in list view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => {
    const shelf = Object.fromEntries(
      Array.from({ length: 24 }, (_, i) => {
        const id = `local:desk-${i}`;
        return [
          id,
          {
            book: {
              id,
              title: `Shelf book ${i}`,
              authors: ["Sample author"],
              language: "en",
              languages: ["en"],
              source: "local",
              sourceUrl: "",
              cover: null,
              subjects: [],
              description: "",
              access: "read",
              rights: "Test",
              formats: ["TXT"],
            },
            addedAt: i,
            status: "want",
            bookmarks: [],
            tags: ["test"],
            tagsMode: "custom",
          },
        ];
      }),
    );
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({ version: 1, language: "en", shelf }),
    );
  });
  await page.reload();
  await page.getByRole("button", { name: /^My library/ }).click();
  await page.evaluate(() => scrollTo(0, 600));
  await page.getByRole("button", { name: "Discover", exact: true }).click();
  await page.getByRole("button", { name: /^My library/ }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(600);
  await page.getByRole("button", { name: "Compact list", exact: true }).click();
  await page
    .getByRole("searchbox", { name: "Search your library", exact: true })
    .fill("Shelf book 12");
  await expect(page.locator(".shelf-list .book-card")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
