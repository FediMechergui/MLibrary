import { test, expect } from "@playwright/test";
// @ts-expect-error Original binary test fixture shared with Node checks.
import { mobiFixture } from "../helpers/mobi.mjs";

for (const [name, options] of [
  ["legacy", {}],
  ["PalmDOC compressed", { compressed: true }],
  ["without optional metadata", { exth: false }],
] as const)
  test(`MOBI ${name} imports with chapters, images, Unicode and offline reading`, async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await page.locator("input[type=file]").setInputFiles({
      name: "reading.mobi",
      mimeType: "application/x-mobipocket-ebook",
      buffer: mobiFixture(options),
    });
    await page
      .getByRole("button", { name: "Start reading", exact: true })
      .click();
    const frame = page.frameLocator(".epub-reader iframe").first();
    await expect(frame.locator("body")).toContainText(
      "A reader keeps a small notebook",
    );
    if (name === "legacy") {
      await frame
        .locator("p")
        .first()
        .evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const selection = window.getSelection()!;
          selection.removeAllRanges();
          selection.addRange(range);
          document.dispatchEvent(new Event("selectionchange"));
        });
      await page
        .getByRole("button", { name: "Save quote", exact: true })
        .click();
      const mark = await page.evaluate(
        () =>
          Object.values(
            JSON.parse(localStorage.getItem("mlibrary:v1")!).marks,
          )[0] as any,
      );
      expect(mark.anchor.cfi).toMatch(/^epubcfi\(/);
      expect(mark.book.title).toBe("MOBI reading test");
      expect(mark.book.authors).toEqual(["MLibrary Test Author"]);
      expect(
        await page
          .locator(".epub-reader iframe")
          .first()
          .getAttribute("sandbox"),
      ).not.toContain("allow-scripts");
    }
    await expect
      .poll(() =>
        frame
          .locator("img")
          .evaluate(
            (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
          ),
      )
      .toBe(true);
    await page
      .getByRole("button", { name: "Contents & bookmarks", exact: true })
      .click();
    await expect(page.locator(".chapter-link")).toHaveCount(2);
    await page.locator(".chapter-link").nth(1).click();
    await expect(frame.locator("body")).toContainText("مرحباً بالعالم");
    await expect(frame.locator("body")).toContainText("voilà");
    await page
      .getByRole("button", { name: "Back to library", exact: true })
      .click();
    await page.getByRole("button", { name: /^My library/ }).click();
    await context.setOffline(true);
    await page.locator(".book-open").first().click();
    await page
      .getByRole("button", { name: "Continue reading", exact: true })
      .click();
    await expect(frame.locator("body")).toContainText("مرحباً بالعالم");
    const entry = await page.evaluate(
      () =>
        Object.values(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        )[0] as any,
    );
    expect(entry.book.title).toBe("MOBI reading test");
    expect(entry.book.formats).toEqual(["MOBI"]);
    if (name !== "without optional metadata")
      expect(entry.book.authors).toEqual(["MLibrary Test Author"]);
    expect(entry.offline).toBe(true);
    await context.setOffline(false);
  });

test("MOBI reports DRM protection and rejects a renamed HTML file without adding either book", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.locator("input[type=file]");
  await input.setInputFiles({
    name: "locked.mobi",
    mimeType: "application/x-mobipocket-ebook",
    buffer: mobiFixture({ encrypted: true }),
  });
  await expect(
    page.getByText(
      "This Kindle book is locked with DRM. Import an unlocked copy to read it here.",
    ),
  ).toBeVisible();
  await input.setInputFiles({
    name: "fake.mobi",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("<html>Not a book</html>"),
  });
  await expect(
    page.getByText(
      "Choose a complete EPUB, PDF, MOBI, AZW3 or TXT file under 50 MB.",
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      Object.keys(
        JSON.parse(localStorage.getItem("mlibrary:v1") || "null")?.shelf || {},
      ),
    ),
  ).toHaveLength(0);
});
