import { expect, test, type Locator, type Page } from "@playwright/test";
import JSZip from "jszip";

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

type Locale = "en" | "ar";
const labels = {
  en: { start: "Start reading", next: "Next page", prev: "Previous page" },
  ar: { start: "ابدأ القراءة", next: "الصفحة التالية", prev: "الصفحة السابقة" },
};
const passages = {
  ar: "يتابع المسافر ضفة النهر عبر الوادي الهادئ ويسجل أسماء القرى التي يمر بها. ",
  en: "A traveller follows the river through the valley and records the names of the villages along the way. ",
};

async function open(
  page: Page,
  ui: Locale,
  language: Locale,
  {
    mode = "page",
    layout = "single",
    epub,
  }: {
    mode?: "page" | "scroll" | "flip";
    layout?: "single" | "spread";
    epub?: Buffer;
  } = {},
) {
  await page.addInitScript(
    ({ ui, mode, layout }) => {
      if (window.top !== window) return;
      localStorage.setItem(
        "mlibrary:v1",
        JSON.stringify({
          version: 1,
          language: ui,
          preferences: { autoCovers: false },
          settings: { mode, layout },
        }),
      );
    },
    { ui, mode, layout },
  );
  await page.route("**/api/book-tags?**", (r) =>
    r.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute(
    "dir",
    ui === "ar" ? "rtl" : "ltr",
  );
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: epub ? "River.epub" : "River.txt",
      mimeType: "application/octet-stream",
      buffer: epub ?? Buffer.from(passages[language].repeat(220)),
    });
  const details = page.locator(".book-details-editor");
  await expect(details.locator('select[name="language"]')).toHaveValue(
    language,
  );
  await details.locator('button[type="submit"]').click();
  await page
    .getByRole("button", { name: labels[ui].start, exact: true })
    .click();
  const footer = page.locator(".reader-footer");
  const nav = await checkControls(footer, ui, language);
  await expect(nav.next).toBeEnabled();
  return nav;
}

// Compare the tip and arms in screen coordinates. This catches CSS mirrors
// as well as a wrong icon without depending on the icon library's path data.
async function caretDirection(button: Locator) {
  return button
    .locator("svg path")
    .last()
    .evaluate((el: SVGPathElement) => {
      const transform = el.getScreenCTM()!;
      const length = el.getTotalLength();
      const points = Array.from({ length: 80 }, (_, i) =>
        el.getPointAtLength((i * length) / 80).matrixTransform(transform),
      );
      const mid =
        (Math.min(...points.map((p) => p.y)) +
          Math.max(...points.map((p) => p.y))) /
        2;
      points.sort((a, b) => Math.abs(a.y - mid) - Math.abs(b.y - mid));
      return points[0].x < points.at(-1)!.x ? "left" : "right";
    });
}

async function checkControls(container: Locator, ui: Locale, language: Locale) {
  const rtl = language === "ar";
  await expect(container).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
  const next = container.getByRole("button", {
    name: labels[ui].next,
    exact: true,
  });
  const prev = container.getByRole("button", {
    name: labels[ui].prev,
    exact: true,
  });
  await expect(next).toBeVisible();
  await expect(prev).toBeVisible();
  const left = rtl ? next : prev,
    right = rtl ? prev : next;
  expect((await left.boundingBox())!.x).toBeLessThan(
    (await right.boundingBox())!.x,
  );
  expect(await caretDirection(left)).toBe("left");
  expect(await caretDirection(right)).toBe("right");
  return { next, prev };
}

async function checkProgress(page: Page, rtl: boolean) {
  await expect
    .poll(() =>
      page.locator(".reader-progress-line").evaluate((line, rtl) => {
        const track = line.getBoundingClientRect();
        const fill = line.querySelector("i")!.getBoundingClientRect();
        const edge = rtl ? "right" : "left";
        return (
          fill.width > 0 &&
          fill.width < track.width &&
          Math.abs(fill[edge] - track[edge]) < 1
        );
      }, rtl),
    )
    .toBe(true);
}

test("Arabic text advances left in the English interface, including fullscreen and keyboard", async ({
  page,
}) => {
  const { next, prev } = await open(page, "en", "ar");
  const indicator = page.locator(".page-indicator");
  await expect(prev).toBeDisabled();
  await next.click();
  await expect(indicator).toContainText("Page 2 ");
  await checkProgress(page, true);
  await page.keyboard.press("ArrowLeft");
  await expect(indicator).toContainText("Page 3 ");
  await page.keyboard.press("ArrowRight");
  await expect(indicator).toContainText("Page 2 ");
  await prev.click();
  await expect(indicator).toContainText("Page 1 ");
  await page
    .getByRole("button", { name: "Enter fullscreen", exact: true })
    .click();
  const focus = await checkControls(
    page.locator(".fullscreen-navigation"),
    "en",
    "ar",
  );
  // Let the fullscreen resize settle before measuring the page turn.
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.waitForTimeout(300);
  await focus.next.click();
  await expect(
    page.locator('.text-reader .text-page[data-page="1"]'),
  ).toBeVisible();
  await focus.prev.click();
  await expect(
    page.locator('.text-reader .text-page[data-page="0"]'),
  ).toBeVisible();
});

test("English scroll mode moves forward on the right in the Arabic interface", async ({
  page,
}) => {
  const { next, prev } = await open(page, "ar", "en", { mode: "scroll" });
  const reader = page.locator(".text-reader.mode-scroll");
  await next.click();
  await expect(page.locator(".page-indicator")).toContainText("صفحة 2 ");
  await expect
    .poll(() => reader.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(20);
  await checkProgress(page, false);
  await prev.click();
  await expect(page.locator(".page-indicator")).toContainText("صفحة 1 ");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".page-indicator")).toContainText("صفحة 2 ");
});

test("the first page of an Arabic spread sits on the right and turns advance by two", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const { next, prev } = await open(page, "en", "ar", { layout: "spread" });
  const pages = page.locator(".text-reader .text-spread .text-page");
  await expect(pages).toHaveCount(2);
  await expect(pages.first()).toHaveAttribute("data-page", "0");
  expect((await pages.first().boundingBox())!.x).toBeGreaterThan(
    (await pages.last().boundingBox())!.x,
  );
  await next.click();
  await expect(pages.first()).toHaveAttribute("data-page", "2");
  await expect(pages.last()).toHaveAttribute("data-page", "3");
  await prev.click();
  await expect(pages.first()).toHaveAttribute("data-page", "0");
});

async function riverEpub(spine: boolean) {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">rtl-river</dc:identifier><dc:title>النهر</dc:title><dc:language>ar</dc:language></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine' +
      (spine ? ' page-progression-direction="rtl"' : "") +
      '><itemref idref="one"/></spine></package>',
  );
  zip.file(
    "one.xhtml",
    '<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl"><head><title>النهر</title></head><body><h1>النهر</h1><p>' +
      passages.ar.repeat(200) +
      "</p></body></html>",
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
test("Arabic EPUB navigation returns to its original reading location", async ({
  page,
}) => {
  const { next, prev } = await open(page, "en", "ar", {
    epub: await riverEpub(true),
  });
  const cfi = () =>
    page.evaluate(
      () =>
        Object.values<any>(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        )[0].progress?.cfi,
    );
  await expect.poll(cfi).toBeTruthy();
  const first = await cfi();
  await next.click();
  await expect.poll(cfi).not.toBe(first);
  await prev.click();
  await expect.poll(cfi).toBe(first);
  await expect(
    page.frameLocator(".epub-reader iframe").first().locator("h1"),
  ).toBeInViewport();
});

test("a book can use a saved manual direction and return to its detected order", async ({
  page,
}) => {
  await open(page, "en", "ar");
  const settings = page.getByRole("button", {
    name: "Reading settings",
    exact: true,
  });
  const footer = page.locator(".reader-footer");
  await settings.click();
  const group = page.getByRole("group", { name: "Page direction" });
  await group
    .getByRole("button", { name: "Left to right", exact: true })
    .click();
  await checkControls(footer, "en", "en");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.values<any>(
            JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
          )[0].pageDirection,
      ),
    )
    .toBe("ltr");
  await group.getByRole("button", { name: "Auto", exact: true }).click();
  await checkControls(footer, "en", "ar");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.values<any>(
            JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
          )[0].pageDirection,
      ),
    )
    .toBeUndefined();
});
test("Arabic EPUB scroll without a spine direction moves one screen per arrow, including iframe keyboard events", async ({
  page,
}) => {
  const { next, prev } = await open(page, "en", "ar", {
    mode: "scroll",
    epub: await riverEpub(false),
  });
  const viewport = page.locator(".epub-reader .epub-container");
  const scroll = () => viewport.evaluate((el) => el.scrollTop);
  const h = await viewport.evaluate((el) => el.clientHeight);
  await next.click();
  await expect.poll(scroll).toBeGreaterThan(h * 0.75);
  expect(await scroll()).toBeLessThanOrEqual(h);
  await expect(prev).toBeEnabled();
  await prev.click();
  await expect.poll(scroll).toBeLessThan(2);
  const heading = page
    .frameLocator(".epub-reader iframe")
    .first()
    .locator("h1");
  await heading.click();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(scroll).toBeGreaterThan(h * 0.75);
});
test("RTL seek previews a page while dragging, commits once and responds to left and right keys", async ({
  page,
}) => {
  await open(page, "en", "ar");
  const slider = page.getByRole("slider", { name: "Go to page" });
  const box = (await slider.boundingBox())!;
  const track = (await page.locator(".reader-progress-line").boundingBox())!;
  const visible = () =>
    page.locator(".text-reader .text-page").getAttribute("data-page");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.25, box.y + box.height / 2, {
    steps: 8,
  });
  const target = Number(await slider.getAttribute("aria-valuenow"));
  expect(target).toBeGreaterThan(2);
  expect(await visible()).toBe("0");
  await page.mouse.up();
  await expect.poll(visible).toBe(String(target));
  await slider.press("ArrowLeft");
  await expect.poll(visible).toBe(String(target + 1));
  await slider.press("ArrowRight");
  await expect.poll(visible).toBe(String(target));
  await checkProgress(page, true);
});

test("phone flip mode advances from the left and preserves the Arabic passage when returning", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { next, prev } = await open(page, "en", "ar", { mode: "flip" });
  const indicator = page.locator(".page-indicator");
  const first = await page
    .locator(".text-reader .text-page")
    .first()
    .innerText();
  await next.click();
  await expect(indicator).toContainText("Page 2 ");
  await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
  await prev.click();
  await expect(indicator).toContainText("Page 1 ");
  await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
  await expect(page.locator(".text-reader .text-page").first()).toHaveText(
    first,
  );
  for (const selector of [
    ".reader-footer",
    ".reader-topbar",
    ".reader-actions",
  ]) {
    expect(
      await page
        .locator(selector)
        .evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});
