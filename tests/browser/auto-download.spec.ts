import { test, expect, type Page } from "@playwright/test";
import { mockReadiness, openSavedBook } from "./reader-fixtures";
import { readFile } from "node:fs/promises";

const book = {
  id: "archive:download-fixture",
  title: "A downloadable book",
  authors: ["MLibrary"],
  source: "archive",
  language: "en",
  languages: ["en"],
  cover: null,
  sourceUrl: "https://archive.org/details/download-fixture",
  subjects: [],
  description: "",
  access: "source",
  rights: "Fixture rights",
  formats: ["EPUB"],
};
async function mockDownload(page: Page, format: "epub" | "pdf") {
  await page.route("**/api/content?**", (route) =>
    route.fulfill({
      json: {
        type: "remote",
        format,
        url: `https://archive.org/download/download-fixture/book.${format}`,
        attribution: "Original file attribution",
        sourceUrl: book.sourceUrl,
      },
    }),
  );
}
async function catalogue(page: Page, format: "epub" | "pdf" = "epub") {
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: {
        books: [{ ...book, formats: [format.toUpperCase()] }],
        sources: [],
        errors: [],
        hasMore: false,
        page: 1,
      },
    }),
  );
  await mockDownload(page, format);
  await mockReadiness(page, { [book.id]: format });
  await page.goto("/");
  const search = page.getByRole("textbox", { name: "Search the catalogue" });
  await search.fill("download");
  await search.press("Enter");
  await page.locator('.book-open[aria-label="A downloadable book"]').click();
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
}
async function savedFile(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ present: boolean; size?: number; attribution?: string }>(
        (resolve, reject) => {
          const request = indexedDB.open("keyval-store");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const database = request.result;
            const tx = database.transaction("keyval");
            const read = tx
              .objectStore("keyval")
              .get("book:archive:download-fixture");
            read.onsuccess = () =>
              resolve({
                present: !!read.result,
                size: read.result?.data?.byteLength ?? read.result?.data?.size,
                attribution: read.result?.attribution,
              });
            tx.oncomplete = () => database.close();
          };
        },
      ),
  );
}
async function savedEntry(page: Page) {
  return page.evaluate(
    (id) => JSON.parse(localStorage.getItem("mlibrary:v1") ?? "{}").shelf?.[id],
    book.id,
  );
}

test("denied binary access offers a different edition without saving partial content", async ({
  page,
}) => {
  await page.route("**/api/file?**", (route) =>
    route.fulfill({
      status: 403,
      json: { error: "Publisher approval needed" },
    }),
  );
  await mockDownload(page, "epub");
  await openSavedBook(page, book);
  await expect(page.locator(".unavailable-edition")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Find another edition" }),
  ).toBeVisible();
  expect((await savedFile(page)).present).toBe(false);
  expect(await savedEntry(page)).toMatchObject({
    offline: false,
    status: "want",
  });
});

test("EPUB downloads open automatically, keep attribution, and reopen offline", async ({
  page,
}) => {
  const bytes = await readFile("tests/fixtures/reader.epub");
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/file?**", async (route) => {
    requests++;
    await pending;
    await route.fulfill({
      contentType: "application/octet-stream",
      headers: { "X-Book-Length": String(bytes.length) },
      body: bytes,
    });
  });
  try {
    await catalogue(page);
    await expect(page.getByRole("status")).toContainText(
      "Downloading your book",
    );
    expect(await savedEntry(page)).toBeUndefined();
    release();
    await expect(
      page.frameLocator(".epub-reader iframe").locator("body"),
    ).toContainText("The open library");
    expect(await savedFile(page)).toEqual({
      present: true,
      size: bytes.length,
      attribution: "Original file attribution",
    });
    expect(await savedEntry(page)).toMatchObject({ offline: true });
    expect(page.context().pages()).toHaveLength(1);
    await page.getByRole("button", { name: "Back to library" }).click();
    await page.reload();
    await page.getByRole("button", { name: /^My library/ }).click();
    await page.locator('.book-open[aria-label="A downloadable book"]').click();
    await page.context().setOffline(true);
    await page
      .getByRole("button", { name: "Continue reading", exact: true })
      .click();
    await expect(
      page.frameLocator(".epub-reader iframe").locator("body"),
    ).toContainText("The open library");
    expect(requests).toBe(1);
  } finally {
    release();
    await page.context().setOffline(false);
  }
});

test("a transient file request retries automatically before importing", async ({
  page,
}) => {
  const bytes = await readFile("tests/fixtures/reader.epub");
  let requests = 0;
  await page.route("**/api/file?**", (route) => {
    if (++requests === 1) return route.abort("connectionreset");
    return route.fulfill({
      contentType: "application/octet-stream",
      headers: { "X-Book-Length": String(bytes.length) },
      body: bytes,
    });
  });
  await catalogue(page);
  await expect(
    page.frameLocator(".epub-reader iframe").locator("body"),
  ).toContainText("The open library");
  expect(requests).toBe(2);
  expect(await savedEntry(page)).toMatchObject({ offline: true });
});

test("cancelled downloads do not import a partial file", async ({ page }) => {
  const bytes = await readFile("tests/fixtures/reader.epub");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/file?**", async (route) => {
    await pending;
    await route
      .fulfill({
        contentType: "application/octet-stream",
        headers: { "X-Book-Length": String(bytes.length) },
        body: bytes,
      })
      .catch(() => {});
  });
  try {
    await catalogue(page);
    await expect(page.getByRole("status")).toContainText(
      "Downloading your book",
    );
    const failedRequest = page.waitForEvent("requestfailed", (request) =>
      request.url().includes("/api/file?"),
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await failedRequest;
    release();
    await expect(page.locator(".reader")).toHaveCount(0);
    expect(await savedFile(page)).toEqual({ present: false });
    expect(await savedEntry(page)).toBeUndefined();
  } finally {
    release();
  }
});

test("an interrupted file retries without a partial offline copy or duplicate shelf entry", async ({
  page,
}) => {
  const original = await readFile("tests/fixtures/reader.pdf");
  const xref = original.toString().match(/startxref\s+(\d+)/)![1];
  const pdf = Buffer.concat([
    original,
    Buffer.alloc(1048576, 32),
    Buffer.from(`\nstartxref\n${xref}\n%%EOF`),
  ]);
  let fail = true;
  await page.route("**/api/file?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = Number(query.get("start")),
      end = Math.min(Number(query.get("end")) + 1, pdf.length);
    if (start > 0 && fail)
      return route.fulfill({
        status: 503,
        json: { error: "Download interrupted" },
      });
    return route.fulfill({
      contentType: "application/octet-stream",
      headers: { "X-Book-Length": String(pdf.length) },
      body: pdf.subarray(start, end),
    });
  });
  await catalogue(page, "pdf");
  await expect(page.getByRole("alert")).toContainText("Download interrupted");
  expect(await savedFile(page)).toEqual({ present: false });
  expect(await savedEntry(page)).toBeUndefined();
  fail = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect
    .poll(() => savedFile(page))
    .toEqual({
      present: true,
      size: pdf.length,
      attribution: "Original file attribution",
    });
  await expect(page.locator(".textLayer")).toContainText(
    "MLibrary PDF reading test",
  );
  expect(await savedEntry(page)).toMatchObject({ offline: true });
  expect(
    await page.evaluate(() =>
      Object.keys(JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf),
    ),
  ).toEqual([book.id]);
});

test("storage failure stays retryable and never claims the book is downloaded", async ({
  page,
}) => {
  const bytes = await readFile("tests/fixtures/reader.epub");
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        key === "book:archive:download-fixture" &&
        !(window as unknown as { allowBookStorage?: boolean }).allowBookStorage
      )
        throw new DOMException("Test device is full", "QuotaExceededError");
      return original.call(this, value, key);
    };
  });
  await page.route("**/api/file?**", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      headers: { "X-Book-Length": String(bytes.length) },
      body: bytes,
    }),
  );
  await catalogue(page);
  await expect(page.getByRole("alert")).toContainText(
    "Free some device storage",
  );
  expect(await savedFile(page)).toEqual({ present: false });
  expect(await savedEntry(page)).toBeUndefined();
  await page.evaluate(() => {
    (window as unknown as { allowBookStorage: boolean }).allowBookStorage =
      true;
  });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(
    page.frameLocator(".epub-reader iframe").locator("body"),
  ).toContainText("The open library");
  expect(await savedEntry(page)).toMatchObject({ offline: true });
});
