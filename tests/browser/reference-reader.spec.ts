import { expect, test } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

test.use({ serviceWorkers: "block" });

for (const available of [true, false]) {
  test(
    "an archive link is resolved locally and the publisher edition is " +
      (available ? "verified" : "hidden on failure"),
    async ({ page }) => {
      const id = "44efbc326bec2fb11cd689c74bc87e10";
      const edition = "standardebooks:jane-austen/pride-and-prejudice";
      const requests: string[] = [];
      page.on("request", (r) => requests.push(r.url()));
      await page.route("**/api/trending**", (route) =>
        route.fulfill({ json: { books: [] } }),
      );
      await page.route("**/api/discovery-preview**", (route) =>
        route.fulfill({ json: {} }),
      );
      await mockReadiness(page, available ? { [edition]: "epub" } : {});
      await page.goto("/");
      const search = page.getByRole("textbox", {
        name: "Search the catalogue",
      });
      await search.fill(
        "https://annas-archive.gd/md5/" + id + "?token=private",
      );
      const checked = page.waitForResponse((r) => {
        const u = new URL(r.url());
        return (
          u.pathname === "/api/content" &&
          u.searchParams.get("probe") === "1" &&
          u.searchParams.get("id") === edition
        );
      });
      await search.press("Enter");
      await checked;
      const results = page.locator("#catalogue");
      if (available) {
        await expect(results.locator(".edition-caption")).toContainText(
          "Standard Ebooks",
        );
        await expect(results.locator(".book-open")).toHaveCount(1);
        await results.locator(".book-open").click();
        await expect(page.getByRole("dialog")).toContainText("Jane Austen");
        await expect(
          page.getByRole("dialog").getByText("Start reading"),
        ).toBeVisible();
      } else {
        await expect(results).toContainText("No readable editions found");
        await expect(results.locator(".book-open")).toHaveCount(0);
      }
      expect(
        requests.some(
          (u) =>
            u.includes(id) || /fruitice|annas-archive|token=private/.test(u),
        ),
      ).toBe(false);
    },
  );
}
