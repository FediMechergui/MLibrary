import { expect, test } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

test("two lanes and a later page share one card and preserve the chosen edition", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const edition = (source: string, formats: string[]) => ({
    id: source + ":97531",
    source,
    authors: [source === "gutenberg" ? "Verne, Jules" : "Jules Verne"],
    title: "Voyage au centre de la Terre",
    language: "fr",
    languages: ["fr"],
    subjects: [],
    access: source === "gutenberg" ? "read" : "source",
    formats,
    cover: null,
    description: "",
    sourceUrl: "",
    rights: "Credit for " + source,
  });
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/search?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const live = params.get("lane") === "live",
      second = params.get("page") === "2";
    const book = live
      ? edition("archive", ["PDF"])
      : second
        ? edition("standardebooks", ["EPUB"])
        : edition("gutenberg", ["TXT"]);
    return route.fulfill({
      json: {
        page: second ? 2 : 1,
        books: [book],
        hasMore: !second,
        sources: [{ source: book.source, count: 1 }],
        errors: [],
      },
    });
  });
  await mockReadiness(page, {
    "gutenberg:97531": "text",
    "archive:97531": "pdf",
    "standardebooks:97531": "epub",
  });
  await page.goto("/");
  const search = page.getByRole("textbox", { name: "Search the catalogue" });
  await search.fill("Voyage");
  await search.press("Enter");
  await expect(page.locator("#catalogue")).toContainText(
    "Voyage au centre de la Terre",
  );
  await page.getByRole("button", { name: "Browse more books" }).click();
  const cards = page.locator("#catalogue .book-open");
  await expect(
    page.getByRole("button", { name: "Browse more books" }),
  ).toHaveCount(0);
  await expect(cards).toHaveCount(1);
  await expect(cards.locator(".edition-total")).toHaveText("3");
  await cards.first().click();
  const selector = page.getByRole("combobox", { name: /Available editions/ });
  await expect(selector.locator("option")).toHaveCount(3);
  await page.getByRole("button", { name: "Edit book details" }).click();
  await expect(selector).toHaveCount(0);
  await page.locator(".modal-close[data-modal-close]").click();
  await cards.first().click();
  await expect(selector.locator("option")).toHaveCount(3);
  await selector.selectOption("archive:97531");
  await expect(page.locator(".detail-tags")).toContainText("PDF");
  await expect(page.locator(".book-detail")).toContainText(
    "Credit for archive",
  );
  await expect(page.locator(".book-detail")).not.toContainText(
    "Credit for gutenberg",
  );
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.locator(".book-detail .detail-buttons button").last().click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf),
      ),
    )
    .toEqual(["archive:97531"]);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf["archive:97531"]
          .book.alternatives,
    ),
  ).toBeUndefined();
});
