import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });

const record = (id: string, title: string) => ({
  id,
  title,
  source: id.split(":")[0],
  authors: ["M. Reader"],
  language: "en",
  languages: ["en"],
  subjects: [],
  formats: ["TXT"],
  access: "read",
  cover: null,
  sourceUrl: "",
  description: "",
  rights: "Public domain",
});
const usable = record("gutenberg:90511", "Morning Light");
const borrow = {
  ...record("openlibrary:OL159W", "Borrow only"),
  access: "borrow",
};
const advertised = record("archive:empty", "Empty text");
const challenge = record("archive:challenge", "Download challenge");
const offline = record("archive:gone", "Server unavailable");
const redirect = record("openlibrary:OL1592W", usable.title);
const source = { type: "source", available: false };
const text = {
  type: "text",
  text: "Bright morning light filled the room. ".repeat(80),
  attribution: usable.rights,
  chapters: [],
  sourceUrl: usable.sourceUrl,
};
const books = [borrow, advertised, challenge, offline, redirect];
async function catalogue(
  page: Page,
  records: ReturnType<typeof record>[],
  starters: ReturnType<typeof record>[] = [],
) {
  await page.route("**/data/featured.json", (route) =>
    route.fulfill({ json: { books: starters } }),
  );
  await page.route("**/api/trending**", (route) =>
    route.fulfill({ json: { books: [borrow] } }),
  );
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({
      json: { archive: { books: [advertised, challenge], count: 2 } },
    }),
  );
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: {
        page: 1,
        books: records,
        hasMore: false,
        errors: [],
        sources: [{ source: "archive", count: 9999 }],
      },
    }),
  );
}
async function search(page: Page) {
  const box = page.getByRole("textbox", { name: "Search the catalogue" });
  await box.fill("morning");
  await box.press("Enter");
}
test("a catalogue claim, a hosted reader, a failed check and an HTML file never make a card", async ({
  page,
}) => {
  const opened: string[] = [];
  const checked = new Set<string>();
  await catalogue(page, books, [advertised, challenge]);
  await page.route("**/api/content?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const id = query.get("id")!;
    if (query.has("probe")) checked.add(id);
    else opened.push(id);
    if (id === usable.id) return route.fulfill({ json: text });
    if (id === borrow.id)
      return route.fulfill({
        json: {
          ...source,
          available: true,
          url: "https://archive.org/details/borrow",
        },
      });
    if (id === offline.id)
      return route.fulfill({ status: 503, json: { error: "gone" } });
    if (id === advertised.id)
      return route.fulfill({ json: { ...text, text: "  " } });
    if (id === redirect.id)
      return route.fulfill({ json: { ...source, alternative: usable } });
    if (id === challenge.id)
      return route.fulfill({
        json: {
          type: "remote",
          url: "https://archive.org/download/challenge/book.pdf",
          format: "pdf",
        },
      });
    return route.fulfill({ json: source });
  });
  let ranges = 0;
  await page.route("**/api/file?**", (route) => {
    ranges++;
    const size =
      Number(new URL(route.request().url()).searchParams.get("end")) + 1;
    return route.fulfill({
      body: "<!DOCTYPE html>Sign in".padEnd(size),
      headers: { "X-Book-Length": "10000" },
    });
  });
  await page.goto("/");
  await expect.poll(() => checked.size).toBeGreaterThanOrEqual(3);
  await expect(page.locator("#catalogue")).toContainText(
    "No readable editions found",
  );
  await expect(page.locator(".book-open")).toHaveCount(0);
  await search(page);
  const card = page.locator("#catalogue .book-open");
  await expect(card).toHaveAttribute("aria-label", usable.title);
  await expect(page.locator(".search-progress")).toHaveCount(0);
  expect(ranges).toBeGreaterThan(0);
  expect([...checked].sort()).toEqual(
    [...books, usable].map((x) => x.id).sort(),
  );
  await expect(page.locator("#catalogue")).not.toContainText("9,999");
  await expect(page.locator(".edition-caption")).toContainText(
    "Project Gutenberg",
  );
  await card.click();
  await expect(
    page.getByText("Find another edition", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(page.locator(".reader-workspace")).toContainText(
    "Bright morning",
  );
  expect(opened).toEqual([usable.id]);
});
test("a failed real load withdraws the card without adding it to Reading", async ({
  page,
}) => {
  await catalogue(page, [usable]);
  await page.route("**/api/content?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("id") !== usable.id) return route.fulfill({ json: source });
    return q.has("probe")
      ? route.fulfill({ json: { type: "verified", format: "text" } })
      : route.fulfill({ status: 404, json: { error: "File was removed" } });
  });
  await page.goto("/");
  await search(page);
  await page.locator("#catalogue .book-open").click();
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("File was removed");
  await expect(
    page.getByText("Find another edition", { exact: true }),
  ).toHaveCount(0);
  await page.locator(".reader-topbar button").first().click();
  await expect(page.locator("#catalogue")).toContainText(
    "No readable editions found",
  );
  await expect(page.locator(".book-open")).toHaveCount(0);
  expect(
    await page.evaluate(
      (id) =>
        JSON.parse(localStorage.getItem("mlibrary:v1") || "{}").shelf?.[id],
      usable.id,
    ),
  ).toBeUndefined();
});
test("an unverified primary is discarded and only the working sibling is selectable", async ({
  page,
}) => {
  const main = record("archive:morning", usable.title);
  await catalogue(page, [{ ...main, alternatives: [usable] } as typeof main]);
  await page.route("**/api/content?**", (route) => {
    const p = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json:
        p.get("id") === usable.id
          ? { type: "verified", format: "text" }
          : source,
    });
  });
  await page.goto("/");
  await search(page);
  await expect(page.locator("#catalogue .edition-caption")).toContainText(
    "Project Gutenberg",
  );
  await expect(page.locator(".edition-total")).toHaveCount(0);
  await page.locator("#catalogue .book-open").click();
  await expect(
    page.getByRole("combobox", { name: /Available editions/ }),
  ).toHaveCount(0);
});
