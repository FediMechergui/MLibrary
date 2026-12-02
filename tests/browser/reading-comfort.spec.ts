import { test, expect, type Page } from "@playwright/test";

const book = (
  id: string,
  title: string,
  cover: string | null = null,
  coverMode?: string,
) => ({
  id,
  title,
  authors: ["Sample Author"],
  language: "en",
  languages: ["en"],
  source: "local",
  sourceUrl: "",
  cover,
  coverMode,
  subjects: ["Fiction"],
  description: "",
  access: "read",
  rights: "Original test fixture",
  formats: ["TXT"],
});
const entry = (value: ReturnType<typeof book>) => ({
  book: value,
  addedAt: 1000,
  status: "want",
  offline: false,
  bookmarks: [],
  tags: ["Fiction"],
});
async function seed(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("mlibrary:v1"))
      localStorage.setItem(
        "mlibrary:v1",
        JSON.stringify({
          version: 1,
          language: "en",
          shelf: {},
          marks: {},
          activity: {},
          dailyGoal: 20,
          settings: { mode: "page" },
          ...value,
        }),
      );
  }, extra);
  await page.route("**/api/book-tags?**", (route) =>
    route.fulfill({ json: { tags: ["Fiction"], sources: [], partial: false } }),
  );
}
async function importText(page: Page) {
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "A focused reading session.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "An original passage for a quiet reading session. ".repeat(700),
      ),
    });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Next page", exact: true }),
  ).toBeEnabled();
}
async function setRange(page: Page, value: string) {
  await page
    .locator("#reading-brightness")
    .evaluate((node: HTMLInputElement, value) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(node, value);
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
}
test("reader brightness persists, remains accessible in fullscreen and releases its shade on exit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await seed(page, { preferences: { autoCovers: false } });
  await importText(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await expect(
    page.getByRole("switch", { name: "Do Not Disturb", exact: true }),
  ).toBeDisabled();
  await setRange(page, "35");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mlibrary:v1")!).settings.brightness,
      ),
    )
    .toBe(35);
  await expect(page.locator(".reader-lighting-shade")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0.486)",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "artifacts/v1-reading-comfort-phone.png" });
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Enter fullscreen", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await expect(page.locator("#reading-brightness")).toHaveValue("35");
  await page
    .getByRole("button", { name: "Use device brightness", exact: true })
    .click();
  await expect(page.locator(".reader-lighting-shade")).toHaveCount(0);
  await setRange(page, "60");
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(page.locator(".reader-lighting-shade")).toHaveCount(0);
  await page.reload();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).settings.brightness,
    ),
  ).toBe(60);
});
test("reading time completes a streak while settings time is excluded and achievements survive reload", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-02T12:00:00Z") });
  await seed(page, {
    activity: { "2026-11-30": 60, "2026-12-01": 60, "2026-12-02": 45 },
    preferences: { autoCovers: false },
  });
  await importText(page);
  await page.clock.runFor(15000);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mlibrary:v1")!).achievements
            ?.threeDays,
      ),
    )
    .toBeTruthy();
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  const before = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("mlibrary:v1")!).activity["2026-12-02"],
  );
  await page.clock.runFor(30000);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).activity["2026-12-02"],
    ),
  ).toBe(before);
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reading journey", exact: true })
    .click();
  await expect(page.locator("[data-achievement]")).toHaveCount(12);
  await expect(page.locator('[data-achievement="threeDays"]')).toHaveClass(
    /earned/,
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator(".milestones-title").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "artifacts/v1-reading-achievements.png" });
  await page.reload();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).achievements.threeDays,
    ),
  ).toBeTruthy();
});
test("missing saved covers fill in one batch, persist, and preserve custom or intentionally empty covers", async ({
  page,
}) => {
  const fixed = "https://covers.openlibrary.org/b/id/555-L.jpg?default=false";
  await seed(page, {
    shelf: {
      one: entry(book("one", "The First Quiet Book")),
      two: entry(book("two", "The Second Quiet Book")),
      custom: entry(book("custom", "A Chosen Cover", fixed, "custom")),
      empty: entry(book("empty", "My Plain Cover", null, "custom")),
    },
  });
  const requests: any[] = [];
  await page.route("**/api/cover-backfill", (route) => {
    const data = route.request().postDataJSON();
    requests.push(data);
    return route.fulfill({
      json: {
        matches: data.books.map((b: any, index: number) => ({
          id: b.id,
          cover: `https://covers.openlibrary.org/b/id/${700 + index}-L.jpg?default=false`,
          coverSource: "https://openlibrary.org/works/OL1W",
        })),
      },
    });
  });
  await page.route("https://covers.openlibrary.org/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="#547062"/></svg>',
    }),
  );
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf.one.book.cover,
      ),
    )
    .toContain("700-L.jpg");
  expect(requests).toHaveLength(1);
  expect(requests[0].books.map((b: any) => b.id).sort()).toEqual([
    "one",
    "two",
  ]);
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
  );
  expect(saved.custom.book.cover).toBe(fixed);
  expect(saved.empty.book.cover).toBeNull();
  await page.reload();
  await page
    .getByRole("button", { name: /^My library(?: \d+)?$/ })
    .first()
    .click();
  await expect(
    page.getByLabel("Fill missing covers", { exact: true }),
  ).toBeChecked();
  await expect(page.locator('.book-cover img[src*="700-L.jpg"]')).toBeVisible();
  await page.getByLabel("Fill missing covers", { exact: true }).uncheck();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).preferences.autoCovers,
    ),
  ).toBe(false);
  expect(requests).toHaveLength(1);
});
test("broken cover responses leave a usable placeholder and do not loop requests", async ({
  page,
}) => {
  await seed(page, {
    shelf: { missing: entry(book("missing", "A Missing Cover Edition")) },
  });
  let calls = 0;
  await page.route("**/api/cover-backfill", (route) => {
    calls++;
    return route.fulfill({
      json: {
        matches: [
          {
            id: "missing",
            cover:
              "https://covers.openlibrary.org/b/id/999-L.jpg?default=false",
            coverSource: "https://openlibrary.org/works/OL1W",
          },
        ],
      },
    });
  });
  await page.route("https://covers.openlibrary.org/**", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf.missing
            .coverLookup?.checkedAt,
      ),
    )
    .toBeTruthy();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf.missing.book
          .cover,
    ),
  ).toBeNull();
  await page.reload();
  await page
    .getByRole("button", { name: /^My library(?: \d+)?$/ })
    .first()
    .click();
  await expect(page.locator(".cover-art").first()).toBeVisible();
  expect(calls).toBe(1);
});
