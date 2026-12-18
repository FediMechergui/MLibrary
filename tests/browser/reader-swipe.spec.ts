import { expect, test, type Locator, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  serviceWorkers: "block",
});

async function openReader(
  page: Page,
  format: "pdf" | "txt",
  mode: "page" | "scroll",
  language: "ar" | "en" = "ar",
) {
  await page.addInitScript((mode) => {
    if (window.top !== window) return;
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({
        version: 1,
        language: "en",
        settings: { mode, layout: "single" },
        preferences: { autoCovers: false },
      }),
    );
  }, mode);
  await page.route("**/api/discovery-preview**", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/trending**", (route) =>
    route.fulfill({ json: { books: [] } }),
  );
  await page.route("**/api/book-tags?**", (route) =>
    route.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.goto("/");
  let buffer: Buffer;
  if (format === "pdf") {
    const doc = await PDFDocument.create();
    doc.setLanguage(language);
    for (let i = 1; i <= 4; i++)
      doc.addPage([400, 600]).drawText(String(i), { x: 180, y: 500, size: 24 });
    buffer = Buffer.from(await doc.save());
  } else {
    buffer = Buffer.from(
      "في صباح هادئ حمل المسافر دفتره ومشى على ضفة النهر حتى وصل إلى القرية البعيدة.\n".repeat(
        180,
      ),
    );
  }
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Journey." + format,
      mimeType: format === "pdf" ? "application/pdf" : "text/plain",
      buffer,
    });
  const details = page.locator(".book-details-editor");
  await expect(details.locator('select[name="language"]')).toHaveValue(
    language,
  );
  await details.locator('button[type="submit"]').click();
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  const reader = page.locator(
    (format === "pdf" ? ".pdf-reader" : ".text-reader") + ".mode-" + mode,
  );
  await expect(reader).toHaveAttribute(
    "dir",
    language === "ar" ? "rtl" : "ltr",
  );
  await expect(
    page.getByRole("button", { name: "Next page", exact: true }),
  ).toBeEnabled();
  if (format === "pdf")
    await expect(
      reader.locator('[data-pdf-page="0"] .textLayer'),
    ).toContainText("1");
  return { reader, indicator: page.locator(".page-indicator") };
}

// Dispatching directly avoids platform-specific fling distances. A vertical
// trace has enough horizontal movement to catch accidental diagonal turns.
async function swipe(reader: Locator, gesture: "right" | "left" | "vertical") {
  await reader.evaluate(async (target, gesture) => {
    const rect = target.getBoundingClientRect();
    const x = rect.left + (gesture === "left" ? rect.width - 48 : 48),
      y = rect.top + rect.height * 0.65;
    const dx = gesture === "vertical" ? 95 : gesture === "right" ? 225 : -225;
    const dy = gesture === "vertical" ? -200 : -4;
    for (const [type, t] of [
      ["touchstart", 0],
      ["touchmove", 0.5],
      ["touchend", 1],
    ] as const) {
      const point = new Touch({
        identifier: 19,
        target,
        clientX: x + t * dx,
        clientY: y + t * dy,
      });
      const touches = type === "touchend" ? [] : [point];
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [point],
        }),
      );
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  }, gesture);
}

for (const format of ["txt", "pdf"] as const) {
  for (const mode of ["page", "scroll"] as const) {
    test(
      "Arabic " +
        format.toUpperCase() +
        " in " +
        mode +
        " mode advances rightwards and ignores vertical swipes",
      async ({ page }) => {
        const { reader, indicator } = await openReader(page, format, mode);
        await expect(indicator).toContainText("Page 1 ");
        await swipe(reader, "right");
        await expect(indicator).toContainText("Page 2 ");
        const second = reader.locator(
          format === "pdf" ? '[data-pdf-page="1"]' : '[data-page="1"]',
        );
        await expect(second).toBeInViewport();
        if (mode === "scroll")
          await expect
            .poll(() => reader.evaluate((el) => el.scrollTop))
            .toBeGreaterThan(50);
        await swipe(reader, "vertical");
        await expect(indicator).toContainText("Page 2 ");
        await swipe(reader, "left");
        await expect(indicator).toContainText("Page 1 ");
      },
    );
  }
}

test("zoomed PDF swipes leave the page in place and fitting restores leftward English navigation", async ({
  page,
}) => {
  await page.clock.install();
  const { reader, indicator } = await openReader(page, "pdf", "page", "en");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(reader).toHaveClass(/is-zoomed/);
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("125%");
  // Exercise the pan guard after the brief selection guard has expired.
  await page.clock.fastForward(250);
  await swipe(reader, "left");
  await expect(indicator).toContainText("Page 1 ");
  await page.getByRole("button", { name: "Fit to view", exact: true }).click();
  await expect(reader).not.toHaveClass(/is-zoomed/);
  await expect
    .poll(() => reader.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  await page.clock.fastForward(250);
  await swipe(reader, "left");
  await expect(indicator).toContainText("Page 2 ");
  await swipe(reader, "right");
  await expect(indicator).toContainText("Page 1 ");
});
