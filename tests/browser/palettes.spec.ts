import { test, expect } from "@playwright/test";

test("palette changes persist, work offline and keep reading position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const toggle = page.locator(".header-actions").getByRole("switch");
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-palette",
    "burgundy",
  );
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(248, 245, 242)",
  );
  await expect(page.locator(".mobile-brand-mark")).toHaveAttribute(
    "src",
    "/icon-burgundy.svg",
  );
  await page.reload();
  await expect(toggle).toBeChecked();
  await page.context().setOffline(true);
  await toggle.focus();
  await toggle.press("Space");
  await expect(toggle).not.toBeChecked();
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(246, 245, 239)",
  );
  await page.context().setOffline(false);
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Palette reading.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Original reading passage for a quiet afternoon. ".repeat(700),
      ),
    });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2 ");
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page
    .locator(".reader-panel .palette-setting")
    .getByRole("switch")
    .click();
  await expect(page.locator(".reader")).toHaveCSS(
    "background-color",
    "rgb(255, 250, 245)",
  );
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2 ");
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page.reload();
  await expect(toggle).toBeChecked();
});

for (const [width, height, language] of [
  [320, 740, "en"],
  [360, 800, "fr"],
  [390, 844, "ar"],
  [430, 932, "en"],
  [844, 390, "fr"],
] as const) {
  test(`both palettes fit ${width}px ${language} navigation and content`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.locator(".language-select select").selectOption(language);
    for (const palette of ["forest", "burgundy"]) {
      if (palette === "burgundy")
        await page.locator(".header-actions").getByRole("switch").click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-palette",
        palette,
      );
      for (let tab = 0; tab < 5; tab++) {
        await page.locator(".sidebar .nav-item").nth(tab).click();
        await page.evaluate(() => scrollTo(0, 0));
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        const title = (await page.locator(".breadcrumb").boundingBox())!;
        const actions = (await page.locator(".header-actions").boundingBox())!;
        expect(
          language === "ar"
            ? actions.x + actions.width <= title.x + 1
            : title.x + title.width <= actions.x + 1,
        ).toBe(true);
        for (const target of await page
          .locator(
            ".header-actions button, .header-actions select, .sidebar .nav-item",
          )
          .all()) {
          const box = (await target.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.x).toBeGreaterThanOrEqual(-1);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        }
      }
      await page.locator(".sidebar .nav-item").first().click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: `artifacts/v1-palette-${palette}-${language}-${width}.png`,
      });
    }
  });
}
