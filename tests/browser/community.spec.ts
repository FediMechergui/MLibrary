import { test, expect } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";
import { readFile } from "node:fs/promises";

for (const [source, id, url] of [
  ["unglue", "140714", "https://unglue.it/work/140714/"],
  [
    "fadedpage",
    "201410E7",
    "https://www.fadedpage.com/showbook.php?pid=201410E7",
  ],
  [
    "globalgrey",
    "on-liberty",
    "https://www.globalgreyebooks.com/book-page/on-liberty-ebook.html",
  ],
])
  test(`${source} downloads into the reader and reopens offline`, async ({
    page,
  }) => {
    const epub = await readFile("tests/fixtures/reader.epub");
    const book = {
      id: `${source}:${id}`,
      source,
      sourceUrl: url,
      title: `${source} edition`,
      authors: ["Fixture author"],
      language: "en",
      languages: ["en"],
      cover: null,
      subjects: [],
      description: "",
      access: "read",
      rights: "Publisher credits retained",
      formats: ["EPUB"],
    };
    await page.route("**/api/import-community?**", (r) =>
      r.fulfill({ json: { book } }),
    );
    await page.route("**/api/content?**", (r) =>
      r.fulfill({
        json: {
          type: "remote",
          format: "epub",
          url,
          sourceUrl: url,
          attribution: book.rights,
          file: { source, id, format: "epub" },
        },
      }),
    );
    await page.route("**/api/file?**", (r) => {
      const p = new URL(r.request().url()).searchParams;
      expect(p.get("source")).toBe(source);
      expect(p.get("id")).toBe(id);
      return r.fulfill({
        body: epub,
        headers: { "X-Book-Length": String(epub.length) },
      });
    });
    await mockReadiness(page);
    await page.goto("/");
    await page
      .getByRole("button", { name: "Our sources", exact: true })
      .click();
    const row = page.locator(`[data-source="${source}"]`);
    await row.locator("summary").click();
    await row.getByLabel("Book page link").fill(url);
    await row.getByRole("button", { name: "Download & read" }).click();
    await expect(page.locator(".epub-reader iframe")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id]?.offline,
          book.id,
        ),
      )
      .toBe(true);
    await page.getByRole("button", { name: "Back to library" }).click();
    await page.getByRole("button", { name: /^My library/ }).click();
    await page.context().setOffline(true);
    await page.locator(".book-open").first().click();
    await page
      .getByRole("button", { name: "Continue reading", exact: true })
      .click();
    await expect(page.locator(".epub-reader iframe")).toBeVisible();
    await page.context().setOffline(false);
  });
