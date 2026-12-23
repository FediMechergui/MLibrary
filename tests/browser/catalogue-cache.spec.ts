import { expect, test, type Page } from "@playwright/test";
import type { Book } from "../../src/types";
import { mockReadiness } from "./reader-fixtures";

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });

const book = (id: string, title: string): Book => ({
  id,
  title,
  source: id.split(":")[0],
  authors: ["Jane Field"],
  language: "en",
  languages: ["en"],
  subjects: [],
  description: "",
  cover: null,
  access: "read",
  formats: ["TXT"],
  sourceUrl: "",
  rights: "Public domain",
});
const river = book("archive:river", "River Walks");
const valley = book("gutenberg:97021", "Valley Walks");
const missing = book("archive:removed", "A Lost Edition");
const coast = book("archive:coast", "The Coast Path");
const hills = book("openlibrary:OL19302W", "Hiking the Hills");

function results(books: Book[]) {
  return {
    json: {
      books,
      page: 1,
      hasMore: false,
      errors: [],
      sources: [],
      updatedAt: new Date().toISOString(),
    },
  };
}

async function catalogue(
  page: Page,
  books: Book[],
  preview: Book[] = [],
  trending: Book[] = [],
) {
  await page.route("**/data/featured.json", (route) =>
    route.fulfill({ json: { books: [] } }),
  );
  await page.route("**/api/cover-backfill**", (route) =>
    route.fulfill({ json: { matches: [] } }),
  );
  await page.route("**/api/book-tags?**", (route) =>
    route.fulfill({ json: { tags: [], sources: [] } }),
  );
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({
      json: { archive: { books: preview, count: preview.length } },
    }),
  );
  await page.route("**/api/trending**", (route) =>
    route.fulfill({
      json: { books: trending, updatedAt: null, sourceUrl: "" },
    }),
  );
  await page.route("**/api/search?**", (route) => {
    const lane = new URL(route.request().url()).searchParams.get("lane");
    return route.fulfill(
      results(
        books.filter(
          (b) =>
            !lane || (b.source === "archive" ? "live" : "indexed") === lane,
        ),
      ),
    );
  });
  await mockReadiness(
    page,
    Object.fromEntries(
      [...books, ...preview, ...trending]
        .filter((b) => b.id !== missing.id)
        .map((b) => [b.id, "text"]),
    ),
  );
}

async function search(page: Page, query = "walks") {
  const box = page.getByRole("textbox", { name: "Search the catalogue" });
  await box.fill(query);
  await box.press("Enter");
}

const card = (page: Page, b: Book) =>
  page
    .locator(".book-open")
    .and(page.getByRole("button", { name: b.title, exact: true }));

test("a reload restores verified previews, trends and both search lanes before any refresh finishes", async ({
  page,
}) => {
  await catalogue(page, [river, valley, missing], [coast], [hills]);
  const discover = async () => {
    await expect(card(page, coast)).toBeVisible();
    await expect(card(page, hills)).toBeVisible();
    await search(page);
    await expect(card(page, river)).toBeVisible();
    await expect(card(page, valley)).toBeVisible();
    await expect(card(page, missing)).toHaveCount(0);
  };
  await page.goto("/");
  await discover();
  await expect(page.locator(".search-progress")).toHaveCount(0);

  // A background refresh is welcome, but the cards must not depend on it.
  const refresh = Promise.withResolvers<void>();
  await page.route(
    /\/api\/(search|content|discovery-preview|trending)\?/,
    async (route) => {
      await refresh.promise;
      await route.fallback();
    },
  );
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await discover();
  } finally {
    refresh.resolve();
  }
});

test("a stale verified result stays visible during revalidation and disappears if the file is gone", async ({
  page,
}) => {
  await page.clock.install();
  await catalogue(page, [river]);
  await page.goto("/");
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(page.locator(".search-progress")).toHaveCount(0);
  await search(page, "");
  await expect(page.locator("#catalogue")).toContainText(
    "No readable editions found",
  );
  await page.clock.fastForward(20 * 60_000);

  const refresh = Promise.withResolvers<void>();
  let checking = false;
  await page.route("**/api/search?**", async (route) => {
    await refresh.promise;
    await route.fallback();
  });
  await page.route("**/api/content?**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (!q.has("probe") || q.get("id") !== river.id) return route.fallback();
    checking = true;
    await refresh.promise;
    await route.fulfill({ json: { type: "source", available: false } });
  });
  try {
    await search(page);
    await expect.poll(() => checking).toBe(true);
    await expect(card(page, river)).toBeVisible();
    refresh.resolve();
    await expect(page.locator("#catalogue")).toContainText(
      "No readable editions found",
    );
    await expect(card(page, river)).toHaveCount(0);
  } finally {
    refresh.resolve();
  }
});

test("previews and verified searches still load when the browser denies IndexedDB access", async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("Storage access denied", "SecurityError");
    };
  });
  await catalogue(page, [river, valley, missing], [coast]);
  await page.goto("/");
  await expect(card(page, coast)).toBeVisible();
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  await expect(page.locator(".search-progress")).toHaveCount(0);
  await expect(card(page, missing)).toHaveCount(0);
});

test("losing connectivity hides verified remote books but keeps bundled and downloaded copies readable", async ({
  page,
  context,
}) => {
  const bundled = book("gutenberg:1342", "Pride and Prejudice");
  await catalogue(page, [river, valley, bundled]);
  await page.route("**/api/content?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.has("probe") || q.get("id") !== river.id) return route.fallback();
    return route.fulfill({
      json: {
        type: "text",
        text: "The river runs through the village. ".repeat(80),
        chapters: [],
        sourceUrl: "",
        attribution: river.rights,
      },
    });
  });
  await page.goto("/");
  await search(page);
  await card(page, river).click();
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(page.locator(".text-page")).toContainText("The river runs");
  await page.getByRole("button", { name: "Back to library" }).click();
  await expect(page.locator("#catalogue .book-open")).toHaveCount(3);
  await context.setOffline(true);
  try {
    await expect(page.getByText(/You’re offline/)).toBeVisible();
    await expect(card(page, valley)).toHaveCount(0);
    await expect(card(page, bundled)).toBeVisible();
    await expect(card(page, river)).toBeVisible();
    await page.route("**/api/content?**", (route) => route.abort());
    await card(page, river).click();
    await page
      .getByRole("button", { name: /^(Start|Continue) reading$/ })
      .click();
    await expect(page.locator(".text-page")).toContainText("The river runs");
  } finally {
    await context.setOffline(false);
  }
});

test("verification keeps draining the search queue while My library is open", async ({
  page,
}) => {
  const books = Array.from({ length: 8 }, (_, i) =>
    book("archive:trail-" + i, "Walking Trail " + i),
  );
  await catalogue(page, books);
  const checks = new Set<string>();
  const firstBatch = Promise.withResolvers<void>();
  await page.route("**/api/content?**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.has("probe")) checks.add(q.get("id")!);
    await firstBatch.promise;
    await route.fallback();
  });
  try {
    await page.goto("/");
    await search(page);
    await expect.poll(() => checks.size).toBeGreaterThan(0);
    await page.getByRole("button", { name: /^My library/ }).click();
    await expect(
      page.getByRole("button", { name: "Import a book", exact: true }),
    ).toBeVisible();
    expect(checks.size).toBeLessThan(books.length);
    firstBatch.resolve();
    await expect.poll(() => checks.size).toBe(books.length);
    await page.getByRole("button", { name: "Discover", exact: true }).click();
    await expect(page.locator("#catalogue .book-open")).toHaveCount(
      books.length,
    );
  } finally {
    firstBatch.resolve();
  }
});

test("a late response from the replaced query cannot displace the new results", async ({
  page,
}) => {
  await catalogue(page, [river, valley]);
  const late = Promise.withResolvers<void>();
  await page.route("**/api/search?**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("lane") === "indexed") return route.fulfill(results([]));
    const previous = q.get("q") === "river";
    if (previous) await late.promise;
    await route.fulfill(results([previous ? river : valley]));
  });
  try {
    await page.goto("/");
    const previous = page.waitForRequest((req) => {
      const url = new URL(req.url());
      return (
        url.pathname === "/api/search" &&
        url.searchParams.get("q") === "river" &&
        url.searchParams.get("lane") !== "indexed"
      );
    });
    await search(page, "river");
    const request = await previous;
    await search(page, "valley");
    await expect(card(page, valley)).toBeVisible();
    late.resolve();
    // A superseded request can also be cancelled before receiving headers.
    await (await request.response())?.finished();
    await expect(page.locator("#catalogue .book-open")).toHaveAttribute(
      "aria-label",
      valley.title,
    );
  } finally {
    late.resolve();
  }
});

test("excluding a source applies to a previously cached search and preview", async ({
  page,
}) => {
  await catalogue(page, [river, valley], [coast], [hills]);
  await page.route("**/api/sources", (route) =>
    route.fulfill({
      json: {
        sources: [
          {
            id: "archive",
            name: "Internet Archive",
            languages: ["en"],
            url: "https://archive.org/",
            kind: "integrated",
            description: "",
            rights: "",
          },
        ],
      },
    }),
  );
  await page.route("**/api/sync-status", (route) =>
    route.fulfill({ json: { status: "ready", records: 2 } }),
  );
  await page.goto("/");
  await expect(card(page, coast)).toBeVisible();
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  await page.getByRole("button", { name: "Our sources", exact: true }).click();
  await page.getByLabel("Include in all-source search").uncheck();
  await page.getByRole("button", { name: "Discover", exact: true }).click();
  await expect(card(page, river)).toHaveCount(0);
  await expect(card(page, valley)).toBeVisible();
  await expect(page.locator(".search-progress")).toHaveCount(0);
  await expect(page.locator("#catalogue .book-open")).toHaveCount(1);
  await search(page, "");
  await expect(card(page, hills)).toBeVisible();
  await expect(card(page, coast)).toHaveCount(0);
});

test("a new search can show a verified title before either provider replies", async ({
  page,
}) => {
  await catalogue(page, [coast], [coast]);
  await page.goto("/");
  await expect(card(page, coast)).toBeVisible();
  const hold = Promise.withResolvers<void>();
  await page.route("**/api/search?**", async (route) => {
    await hold.promise;
    await route.fallback();
  });
  try {
    await search(page, "coast");
    await expect(page.locator("#catalogue .book-open")).toHaveAttribute(
      "aria-label",
      coast.title,
    );
    await expect(page.locator(".search-progress")).toBeVisible();
  } finally {
    hold.resolve();
  }
  await expect(page.locator(".search-progress")).toHaveCount(0);
  await expect(page.locator("#catalogue .book-open")).toHaveCount(1);
});

test("repeating a search after reopening needs no new search or file checks until expiry", async ({
  page,
}) => {
  await catalogue(page, [river, valley]);
  const calls: string[] = [];
  await page.route(/\/api\/(search|content)\?/, async (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    await new Promise((resolve) =>
      setTimeout(resolve, path === "/api/search" ? 400 : 300),
    );
    await route.fallback();
  });
  async function timeToCard() {
    await page.evaluate(() => {
      document.addEventListener(
        "submit",
        () => {
          performance.mark("search-start");
          const watch = new MutationObserver(() => {
            if (!document.querySelector("#catalogue .book-open")) return;
            performance.mark("first-card");
            watch.disconnect();
          });
          watch.observe(document.body, { childList: true, subtree: true });
        },
        { capture: true, once: true },
      );
    });
    await search(page);
    await expect(card(page, river)).toBeVisible();
    await expect(card(page, valley)).toBeVisible();
    await expect(page.locator(".search-progress")).toHaveCount(0);
    return page.evaluate(() =>
      Math.round(
        performance.measure("to-card", "search-start", "first-card").duration,
      ),
    );
  }
  await page.goto("/");
  const cold = await timeToCard();
  expect(calls.filter((path) => path === "/api/search")).toHaveLength(2);
  expect(calls.filter((path) => path === "/api/content")).toHaveLength(2);
  calls.length = 0;
  await page.reload();
  const warm = await timeToCard();
  expect(calls).toHaveLength(0);
  console.log(
    "Simulated 400 ms search + 300 ms verification, submit to first card (ms)",
    { cold, warm },
  );
});

test("clearing the catalogue cache makes a repeat search check its sources again", async ({
  page,
}) => {
  await catalogue(page, [river, valley]);
  await page.route("**/api/sources", (route) =>
    route.fulfill({ json: { sources: [] } }),
  );
  await page.route("**/api/sync-status", (route) =>
    route.fulfill({ json: { status: "ready", records: 2 } }),
  );
  await page.goto("/");
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  await page.getByRole("button", { name: "Our sources", exact: true }).click();
  await page.getByRole("button", { name: "Clear catalogue cache" }).click();
  await expect(page.getByText(/Catalogue cache cleared/)).toBeVisible();
  const checked = new Set<string>();
  await page.route("**/api/content?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.has("probe")) checked.add(q.get("id")!);
    return route.fallback();
  });
  const fetched = page.waitForRequest("**/api/search?**");
  await page.getByRole("button", { name: "Discover", exact: true }).click();
  await fetched;
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  expect(checked).toEqual(new Set([river.id, valley.id]));
});

for (const saveData of [false, true]) {
  test(
    "idle checks for Load more respect Data Saver " + saveData,
    async ({ page }) => {
      await page.addInitScript(
        (flag) =>
          Object.defineProperty(navigator, "connection", {
            value: { saveData: flag },
            configurable: true,
          }),
        saveData,
      );
      const books = Array.from({ length: 31 }, (_, i) =>
        book("archive:trail-" + i, "Hiking trail " + i),
      );
      await catalogue(page, books);
      const checks: string[] = [];
      await page.route("**/api/content?**", (route) => {
        const params = new URL(route.request().url()).searchParams;
        if (params.has("probe")) checks.push(params.get("id")!);
        return route.fallback();
      });
      await page.clock.install();
      await page.goto("/");
      await search(page, "hiking");
      await expect(page.locator("#catalogue .book-open")).toHaveCount(24);
      await expect(page.locator(".search-progress")).toHaveCount(0);
      await page.clock.fastForward(2500);
      const expected = saveData ? 24 : 28;
      await expect.poll(() => checks.length).toBe(expected);
      await expect(page.locator("#catalogue .book-open")).toHaveCount(24);
      await page.locator("#catalogue .load-more button").click();
      await expect(page.locator("#catalogue .book-open")).toHaveCount(31);
      expect(checks).toHaveLength(31);
      expect(new Set(checks).size).toBe(31);
    },
  );
}

test("Android-style slow disk reads reuse fresh results without starting a second search", async ({
  page,
}) => {
  await catalogue(page, [river, valley], [coast], [hills]);
  await page.goto("/");
  await expect(card(page, coast)).toBeVisible();
  await expect(card(page, hills)).toBeVisible();
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  await expect(page.locator(".search-progress")).toHaveCount(0);
  await page.addInitScript(() => {
    const read = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = read.call(this, key);
      if (this.name === "pages") {
        request.addEventListener(
          "success",
          (event) => {
            event.stopImmediatePropagation();
            window.setTimeout(
              () => request.onsuccess?.call(request, event),
              130,
            );
          },
          { once: true },
        );
      }
      return request;
    };
  });
  const calls: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (
      [
        "/api/search",
        "/api/content",
        "/api/discovery-preview",
        "/api/trending",
      ].includes(path)
    )
      calls.push(path);
  });
  await page.reload();
  await expect(card(page, coast)).toBeVisible();
  await expect(card(page, hills)).toBeVisible();
  await search(page);
  await expect(card(page, river)).toBeVisible();
  await expect(card(page, valley)).toBeVisible();
  await expect(page.locator(".search-progress")).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("a single live library shows its indexed matches before provider lookup finishes", async ({
  page,
}) => {
  await catalogue(page, [river, coast]);
  const hold = Promise.withResolvers<void>();
  const seen = new Set<string>();
  await page.route("**/api/search?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("source") !== "archive") return route.fulfill(results([]));
    const lane = params.get("lane") || "";
    seen.add(lane);
    if (lane === "live") {
      await hold.promise;
      return route.fulfill(results([river, coast]));
    }
    return route.fulfill(results([river]));
  });
  await page.goto("/");
  try {
    await page
      .getByLabel("All sources", { exact: true })
      .selectOption("archive");
    await expect(card(page, river)).toBeVisible();
    await expect(page.locator(".search-progress")).toBeVisible();
    await expect(card(page, coast)).toHaveCount(0);
  } finally {
    hold.resolve();
  }
  await expect(card(page, coast)).toBeVisible();
  expect(seen).toEqual(new Set(["indexed", "live"]));
  await expect(page.locator("#catalogue .book-open")).toHaveCount(2);
});
