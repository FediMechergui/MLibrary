import { test, expect } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

const archived = {
  id: "annas:8336332bf5877e3adbfb60ac70720cd5",
  source: "annas",
  title: "A map of the shore",
  authors: ["Original fixture"],
  language: "und",
  languages: [],
  sourceUrl: "https://annas-archive.gd/md5/8336332bf5877e3adbfb60ac70720cd5",
  cover: "https://annas-archive.gd/cover.jpg",
  access: "source",
  formats: ["TXT"],
  subjects: [],
  description: "",
  rights: "Use the previous download queue.",
};
const current = {
  ...archived,
  id: "gutenberg:90002",
  access: "read",
  source: "gutenberg",
  title: "A new map of the shore",
  sourceUrl: "https://www.gutenberg.org/ebooks/90002",
  cover: null,
  language: "en",
  languages: ["en"],
  rights: "Test edition",
};
const legacyState = {
  version: 1,
  sources: {
    annas: { enabled: false, fallback: "libgen" },
    memory: { enabled: false },
    gallica: { enabled: false },
  },
  shelf: {
    [archived.id]: {
      book: archived,
      offline: false,
      addedAt: 1,
      status: "want",
      bookmarks: [{ id: "old-bookmark", position: 0, createdAt: 1 }],
    },
  },
};

test("old source settings and cached results do not revive retired providers", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    (s) => localStorage.setItem("mlibrary:v1", JSON.stringify(s)),
    legacyState,
  );
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({
      json: {
        annas: { books: [archived], count: 1 },
        gallica: {
          books: [
            {
              ...current,
              id: "gallica:1",
              source: "gallica",
              title: "Disabled",
            },
          ],
          count: 1,
        },
        gutenberg: { books: [current, current], count: 2 },
      },
    }),
  );
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: {
        books: [archived, { ...current, alternatives: [archived] }],
        sources: [
          { source: "annas", count: 1 },
          { source: "gutenberg", count: 1 },
        ],
        errors: [],
        page: 1,
        hasMore: false,
      },
    }),
  );
  await mockReadiness(page, { [current.id]: "text" });
  await page.goto("/");
  await expect(page.locator(".discovery-preview")).toHaveCount(1);
  await expect(page.locator(".discovery-preview .book-card")).toHaveCount(1);
  await page.getByRole("button", { name: /^My library/ }).click();
  await page.locator(".book-open").click();
  await expect(page.locator(".book-detail")).not.toContainText(
    "previous download queue",
  );
  await expect(
    page.getByRole("button", { name: "Original edition" }),
  ).toHaveCount(0);
  await page.locator(".book-detail .button.primary").click();
  await expect(page.locator(".unavailable-edition")).toContainText(
    "no longer connected",
  );
  await expect(
    page.getByRole("button", { name: "Open source reader" }),
  ).toHaveCount(0);
  const search = page.waitForRequest("**/api/search?**");
  await page.getByRole("button", { name: "Find another edition" }).click();
  const query = new URL((await search).url()).searchParams;
  expect(query.get("q")).toBe(archived.title);
  expect(query.get("source")).toBe("all");
  expect(query.get("language")).toBe("all");
  expect(query.get("exclude")).toBe("gallica");
  await expect(page.locator("#catalogue .book-open")).toHaveCount(1);
  await expect(page.locator("#catalogue")).toContainText(current.title);
  await expect(page.locator("#catalogue")).not.toContainText("Anna’s Archive");
  expect(
    requests.some((url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === "/api/content" && searchParams.get("probe") === "1")
        return /^(annas|memory|libgen|gallica):/.test(
          searchParams.get("id") || "",
        );
      return /annas-archive|libgen\.|\/api\/(content|file|source-monitor)\b/.test(
        url,
      );
    }),
  ).toBe(false);
  expect(
    await page.evaluate(
      (id) =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id].bookmarks[0]
          .id,
      archived.id,
    ),
  ).toBe("old-bookmark");
});

test("a previously downloaded edition still opens from device storage offline", async ({
  page,
}) => {
  await page.addInitScript(
    (s) => localStorage.setItem("mlibrary:v1", JSON.stringify(s)),
    legacyState,
  );
  await mockReadiness(page);
  await page.goto("/");
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onupgradeneeded = () =>
        request.result.createObjectStore("keyval");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("keyval", "readwrite");
      tx.objectStore("keyval").put(
        {
          type: "text",
          text: "An original offline passage. ".repeat(100),
          chapters: [],
          sourceUrl: "",
          attribution: "Test fixture",
        },
        "book:" + id,
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, archived.id);
  await page.getByRole("button", { name: /^My library/ }).click();
  // First mount loads the lazy web reader, which is bundled on Android.
  await page.locator(".book-open").click();
  await page.locator(".book-detail .button.primary").click();
  await expect(page.locator(".text-page")).toContainText(
    "An original offline passage.",
  );
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page.locator(".book-open").click();
  await page.context().setOffline(true);
  await page.locator(".book-detail .button.primary").click();
  await expect(page.locator(".text-page")).toContainText(
    "An original offline passage.",
  );
  expect(
    await page.evaluate(
      (id) =>
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id].offline,
      archived.id,
    ),
  ).toBe(true);
});
