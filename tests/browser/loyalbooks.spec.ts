import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const title = "The Picture of Dorian Gray";
const key = "loyalbooks:the-picture-of-dorian-gray-by-oscar-wilde";
const direct =
  "https://www.loyalbooks.com/download/epub/Picture-of-Dorian-Gray.epub";

for (const native of [true, false]) {
  test(
    native
      ? "Android opens the original Loyal Books EPUB directly"
      : "a cloud refusal opens a matching edition with separate storage",
    async ({ page }) => {
      if (native) {
        const data = (await readFile("tests/fixtures/reader.epub")).toString(
          "base64",
        );
        await page.addInitScript(
          ({ data, direct }) => {
            const w = window as any;
            w.androidBridge = {};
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
              nativePromise: async (
                name: string,
                method: string,
                opts: any,
              ) => {
                if (method === "pending") return { items: [] };
                if (name === "CapacitorHttp" && method === "get") {
                  w.download = opts;
                  return { status: 200, url: direct, data };
                }
              },
            };
          },
          { data, direct },
        );
      }
      let proxyCalls = 0,
        alternative = "";
      await page.route("**/api/trending?**", (route) =>
        route.fulfill({ json: { books: [] } }),
      );
      await page.route("**/api/file?**", (route) => {
        proxyCalls++;
        return route.fulfill({
          status: 403,
          json: { error: "Publisher unavailable" },
        });
      });
      await page.route("**/api/content?**", (route) => {
        const id = new URL(route.request().url()).searchParams.get("id")!;
        if (id === key) return route.continue();
        alternative = id;
        return route.fulfill({
          json: {
            type: "text",
            chapters: [],
            text: "Alternative edition text. ".repeat(100),
            sourceUrl: "https://standardebooks.org/",
            attribution: "Alternate edition",
          },
        });
      });
      await page.goto("/");
      await page
        .getByLabel("All sources", { exact: true })
        .selectOption("loyalbooks");
      await page
        .locator("#catalogue .book-open")
        .and(page.getByRole("button", { name: title, exact: true }))
        .click();
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: /^(Start reading|Open in reader|Download & read)$/,
        })
        .click();
      if (native) {
        await expect(page.locator(".epub-reader iframe").first()).toBeVisible();
        expect(proxyCalls).toBe(0);
        expect(
          await page.evaluate(() => (window as any).download),
        ).toMatchObject({
          url: direct,
          disableRedirects: true,
          responseType: "arraybuffer",
        });
        await expect
          .poll(() =>
            page.evaluate(
              (id) =>
                JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id]
                  ?.offline,
              key,
            ),
          )
          .toBe(true);
      } else {
        await expect(page.locator(".text-page")).toContainText(
          "Alternative edition",
        );
        expect(proxyCalls).toBe(1);
        expect(alternative).toMatch(
          /^(standardebooks|gutenberg|fadedpage|globalgrey):/,
        );
        expect(
          await page.evaluate(
            (id) =>
              JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf[id]
                ?.offline,
            key,
          ),
        ).toBeFalsy();
      }
    },
  );
}
