import type { Page } from "@playwright/test";

// Register after any content mocks. A book is eligible only when its specific
// fixture has a readable format. Regular reader requests use the test's mocks.
export async function mockReadiness(
  page: Page,
  formats: Record<string, "text" | "epub" | "pdf"> = {},
) {
  await page.route("**/api/content?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("probe") !== "1") return route.fallback();
    const id = params.get("id") ?? "";
    const format = Object.hasOwn(formats, id) ? formats[id] : undefined;
    const requested = params.get("format");
    return route.fulfill({
      json:
        format && (requested === "auto" || requested === format)
          ? { type: "verified", format }
          : { type: "source", available: false },
    });
  });
}

// Older saved records may still need explicit recovery. Reach those via the
// user's library so recovery tests never require an unreadable search hit.
export async function openSavedBook(
  page: Page,
  book: { id: string; title: string },
  sources: Record<string, object> = {},
) {
  await page.addInitScript(
    ({ book, sources }) => {
      if (window.top !== window || localStorage.getItem("mlibrary:v1")) return;
      localStorage.setItem(
        "mlibrary:v1",
        JSON.stringify({
          version: 1,
          preferences: { autoCovers: false },
          sources,
          shelf: {
            [book.id]: {
              book,
              addedAt: 1,
              status: "want",
              offline: false,
              bookmarks: [],
            },
          },
        }),
      );
    },
    { book, sources },
  );
  await mockReadiness(page);
  await page.goto("/");
  await page.getByRole("button", { name: /^My library/ }).click();
  await page
    .locator(".book-open")
    .and(page.getByRole("button", { name: book.title, exact: true }))
    .click();
  await page
    .getByRole("button", { name: "Open in reader", exact: true })
    .click();
}
