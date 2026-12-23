import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { collectionSources } from "../../shared/collections.mjs";
import { mockReadiness } from "./reader-fixtures";

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

// With AUDIT_SAMPLES=1, replay the real files and matching content manifests
// collected by AUDIT_SAVE=1 node scripts/audit-collections.mjs. CI uses tiny
// deterministic files. Both paths use the app's actual catalog and download code.
for (const source of collectionSources) {
  test(
    source + " opens a catalogue result and saves the book offline",
    async ({ page, request }) => {
      const real = process.env.AUDIT_SAMPLES === "1";
      const sample = real
        ? JSON.parse(
            await readFile("artifacts/collections/" + source + ".json", "utf8"),
          )
        : null;
      const endpoint =
        "/api/search?source=" + source + "&lane=indexed&language=all";
      const book =
        sample?.book || (await (await request.get(endpoint)).json()).books[0];
      const format = book.formats.includes("EPUB") ? "epub" : "pdf";
      const id = book.id.slice(source.length + 1);
      const bytes = await readFile(
        (real ? "artifacts/collections/" + source : "tests/fixtures/reader") +
          "." +
          format,
      );
      await page.route("**/api/trending?**", (route) =>
        route.fulfill({ json: { books: [] } }),
      );
      await page.route("**/api/search?**", (route) => {
        const url = new URL(route.request().url());
        // Only one file is available in this replay. Unrelated Loyal Books
        // records cannot resolve to alternate editions here.
        if (source === "loyalbooks" && url.searchParams.get("source") === "all")
          return route.fulfill({
            json: {
              books: [],
              sources: [],
              errors: [],
              page: 1,
              hasMore: false,
            },
          });
        // Keep NYU's optional live extension out of deterministic tests.
        if (source === "aco" && url.searchParams.get("source") === "aco")
          url.searchParams.set("lane", "indexed");
        return route.continue({ url: url.href });
      });
      if (sample || source === "hindawi")
        await page.route("**/api/content?**", (route) => {
          expect(new URL(route.request().url()).searchParams.get("id")).toBe(
            book.id,
          );
          return route.fulfill({
            json: sample?.info || {
              type: "remote",
              format,
              sourceUrl: book.sourceUrl,
              url: book.sourceUrl,
              file: { source, id, format },
            },
          });
        });
      let fetched = 0;
      await page.route("**/api/file?**", (route) => {
        const params = new URL(route.request().url()).searchParams;
        expect(params.get("source")).toBe(source);
        expect(params.get("id")).toBe(id);
        expect(params.get("format")).toBe(format);
        const body = bytes.subarray(
          Number(params.get("start")),
          Number(params.get("end")) + 1,
        );
        fetched += body.length;
        return route.fulfill({
          body,
          headers: { "X-Book-Length": String(bytes.length) },
        });
      });
      await mockReadiness(page, { [book.id]: format });
      await page.goto("/");
      await page
        .getByLabel("All sources", { exact: true })
        .selectOption(source);
      if (real) {
        const search = page.getByRole("textbox", {
          name: "Search the catalogue",
        });
        await search.fill(book.title.slice(0, 150));
        await search.press("Enter");
      }
      await page
        .locator("#catalogue .book-open")
        .and(page.getByRole("button", { name: book.title, exact: true }))
        .first()
        .click();
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: "Start reading",
          exact: true,
        })
        .click();
      if (format === "pdf") {
        const canvas = page.locator(".pdf-reader canvas").first();
        await expect(canvas).toBeVisible({ timeout: 35000 });
        await expect
          .poll(() =>
            canvas.evaluate(
              (el: HTMLCanvasElement) => el.width > 100 && el.height > 100,
            ),
          )
          .toBe(true);
      } else {
        const body = page
          .frameLocator(".epub-reader iframe")
          .first()
          .locator("body");
        await expect(body).toBeVisible({ timeout: 35000 });
        await expect
          .poll(() =>
            body.evaluate(
              (el: HTMLBodyElement) =>
                !!(el.innerText.trim() || el.querySelector("svg,image,img")),
            ),
          )
          .toBe(true);
      }
      expect(fetched).toBe(bytes.length);
      await expect
        .poll(() =>
          page.evaluate(
            (id) =>
              JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id]
                ?.offline,
            book.id,
          ),
        )
        .toBe(true);
      expect(page.context().pages()).toHaveLength(1);
    },
  );
}
