import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { mockReadiness } from "./reader-fixtures";

const title = "The Picture of Dorian Gray";
const key = "loyalbooks:the-picture-of-dorian-gray-by-oscar-wilde";
const direct =
  "https://www.loyalbooks.com/download/epub/Picture-of-Dorian-Gray.epub";
const alternate = "standardebooks:oscar-wilde/the-picture-of-dorian-gray";
const publisher =
  "https://standardebooks.org/ebooks/" + alternate.split(":")[1];

test.use({ serviceWorkers: "block" });

for (const [mode, name] of [
  [
    "android",
    "Android verifies a prefix before downloading the original Loyal Books EPUB",
  ],
  [
    "web",
    "a denied web probe promotes only the independently verified Standard Ebooks copy",
  ],
  [
    "html",
    "Android rejects a publisher HTML response before offering a verified alternate copy",
  ],
] as const) {
  test(name, async ({ page, request }) => {
    const bytes = await readFile("tests/fixtures/reader.epub");
    const original = mode === "android";
    const sample =
      mode === "html"
        ? Buffer.from("<html><body>Publisher unavailable</body></html>")
        : bytes.subarray(0, 128);
    const result = await (
      await request.get(
        "/api/search?source=loyalbooks&lane=indexed&language=en&q=" +
          encodeURIComponent(title),
      )
    ).json();
    expect(result.books.map((b: { id: string }) => b.id)).toEqual([key]);
    if (mode !== "web") {
      await page.addInitScript(
        ({ data, prefix }) => {
          const w = window as any;
          w.androidBridge = {};
          w.downloads = [];
          w.Capacitor = {
            convertFileSrc: (value: string) => value,
            PluginHeaders: [
              ...["BookImport", "App"].map((name) => ({
                name,
                methods: [
                  { name: "pending", rtype: "promise" },
                  { name: "removeListener", rtype: "promise" },
                  { name: "addListener", rtype: "callback" },
                ],
              })),
              {
                name: "CapacitorHttp",
                methods: [{ name: "get", rtype: "promise" }],
              },
            ],
            nativeCallback: () => "1",
            nativePromise: async (name: string, method: string, opts: any) => {
              if (method === "pending") return { items: [] };
              if (name === "CapacitorHttp" && method === "get") {
                w.downloads.push(opts);
                return opts.headers?.Range
                  ? { status: 206, url: opts.url, data: prefix }
                  : { status: 200, url: opts.url, data };
              }
            },
          };
        },
        { data: bytes.toString("base64"), prefix: sample.toString("base64") },
      );
    }
    const checks: string[] = [],
      manifests: string[] = [],
      files: string[] = [];
    page.on("request", (req) => {
      const { pathname, searchParams } = new URL(req.url());
      if (pathname === "/api/content" && searchParams.get("probe") === "1")
        checks.push(searchParams.get("id")!);
    });
    // Use one real Loyal Books result. Keep indexed matching on the actual
    // server so the replacement has to match the title, author and language.
    await page.route("**/api/search?**", (route) => {
      const params = new URL(route.request().url()).searchParams;
      return params.get("source") === "loyalbooks"
        ? route.fulfill({ json: result })
        : route.continue();
    });
    await page.route("**/api/trending?**", (route) =>
      route.fulfill({ json: { books: [] } }),
    );
    await page.route("**/api/discovery-preview**", (route) =>
      route.fulfill({ json: {} }),
    );
    await page.route("**/api/file?**", (route) => {
      const params = new URL(route.request().url()).searchParams;
      const id = params.get("source") + ":" + params.get("id");
      files.push(id);
      expect(id).toBe(alternate);
      return route.fulfill({
        body: bytes,
        headers: { "X-Book-Length": String(bytes.length) },
      });
    });
    await page.route("**/api/content?**", (route) => {
      const id = new URL(route.request().url()).searchParams.get("id")!;
      manifests.push(id);
      if (id === key)
        return route.fulfill({
          json: {
            type: "remote",
            format: "epub",
            url: direct,
            sourceUrl: result.books[0].sourceUrl,
            attribution: "Loyal Books",
            file: {
              source: "loyalbooks",
              id: key.split(":")[1],
              format: "epub",
            },
          },
        });
      expect(id).toBe(alternate);
      return route.fulfill({
        json: {
          type: "remote",
          format: "epub",
          url:
            publisher +
            "/downloads/oscar-wilde_the-picture-of-dorian-gray.epub",
          sourceUrl: publisher,
          attribution: "Alternate edition",
        },
      });
    });
    await mockReadiness(page, { [alternate]: "epub" });
    await page.goto("/");
    await page
      .getByLabel("All sources", { exact: true })
      .selectOption("loyalbooks");
    await page
      .locator("#catalogue .book-open")
      .and(page.getByRole("button", { name: title, exact: true }))
      .click();
    const detail = page.getByRole("dialog");
    await expect(detail).toContainText(
      original ? "Loyal Books" : "Standard Ebooks",
    );
    expect(files).toEqual([]);
    if (mode === "web") {
      expect(checks).toContain(key);
      expect(manifests).toEqual([]);
    } else {
      expect(checks).not.toContain(key);
      expect(manifests).toEqual([key]);
      expect(await page.evaluate(() => (window as any).downloads)).toEqual([
        expect.objectContaining({
          url: direct,
          disableRedirects: true,
          responseType: "arraybuffer",
          headers: expect.objectContaining({ Range: "bytes=0-127" }),
        }),
      ]);
    }
    if (!original) expect(checks).toContain(alternate);
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: "Start reading",
        exact: true,
      })
      .click();
    await expect(
      page.frameLocator(".epub-reader iframe").first().locator("body"),
    ).toContainText("The open library");
    expect(files).toEqual(original ? [] : [alternate]);
    if (mode !== "web") {
      const downloads = await page.evaluate(() => (window as any).downloads);
      expect(downloads).toHaveLength(original ? 2 : 1);
      if (original) {
        expect(downloads[1]).toMatchObject({
          url: direct,
          disableRedirects: true,
          responseType: "arraybuffer",
        });
        expect(downloads[1].headers?.Range).toBeUndefined();
      }
    }
    const opened = original ? key : alternate;
    const shelf = await page.evaluate(
      () => JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
    );
    expect(Object.keys(shelf)).toEqual([opened]);
    expect(shelf[opened]).toMatchObject({
      offline: true,
      book: { id: opened },
    });
  });
}
