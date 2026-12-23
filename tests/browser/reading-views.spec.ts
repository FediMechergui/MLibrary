import { test, expect, type Page } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";
import { PDFDocument, StandardFonts } from "pdf-lib";
import JSZip from "jszip";
async function open(page: Page, name: string, buffer: Buffer) {
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Bookmark this page", exact: true }),
  ).toBeEnabled();
}
async function view(page: Page, mode: string) {
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: mode, exact: true })
    .click();
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
}
async function select(page: Page, selector: string, start = 0, length = 25) {
  await page
    .locator(selector)
    .first()
    .evaluate(
      (el, { start, length }) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node: Node | null,
          offset = 0;
        while ((node = walker.nextNode())) {
          const size = node.textContent?.length || 0;
          if (offset + size > start + length) {
            const range = document.createRange();
            range.setStart(node, start - offset);
            range.setEnd(node, start - offset + length);
            const selection = getSelection()!;
            selection.removeAllRanges();
            selection.addRange(range);
            document.dispatchEvent(new Event("selectionchange"));
            break;
          }
          offset += size;
        }
      },
      { start, length },
    );
  await expect(page.locator(".mark-editor")).toBeVisible();
}
const saved = (page: Page) =>
  page.evaluate(
    () =>
      Object.values(
        JSON.parse(localStorage.getItem("mlibrary:v1")!).marks,
      ) as any[],
  );
test("collect passages on different text pages, save one quote, reopen both highlights", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(
    page,
    "Collected.txt",
    Buffer.from(
      "Words worth remembering while reading across many pages. ".repeat(500),
    ),
  );
  await view(page, "Pages");
  await select(page, ".text-page [data-reading-text]");
  await page.getByRole("button", { name: "Add passage & continue" }).click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await select(page, ".text-page [data-reading-text]", 5, 28);
  await page.getByRole("button", { name: "Save quote", exact: true }).click();
  await expect.poll(async () => (await saved(page)).length).toBe(1);
  const mark = (await saved(page))[0];
  expect(mark.fragments).toHaveLength(2);
  expect(mark.fragments[0].anchor.page).not.toBe(mark.fragments[1].anchor.page);
  await expect(page.locator(".text-page mark").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Previous page", exact: true })
    .click();
  await expect(page.locator(".text-page mark").first()).toBeVisible();
  await page.locator(".text-page mark").first().click();
  await expect(page.locator(".mark-editor blockquote")).toContainText("[…]");
});
test("text spreads preserve reading offset and become a single page on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(
    page,
    "Spread.txt",
    Buffer.from("A thoughtful page of writing. ".repeat(900)),
  );
  await view(page, "Two pages");
  await expect(page.locator(".text-spread .text-page")).toHaveCount(2);
  await page.screenshot({ path: "artifacts/v1-8-text-spread.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".text-reader .text-page")).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
async function pdf() {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 4; i++) {
    const p = doc.addPage([400, 550]);
    p.drawText(`Passage on page ${i + 1}, selected across a reading spread.`, {
      x: 25,
      y: 480,
      size: 12,
      font,
    });
  }
  return Buffer.from(await doc.save());
}

test("PDF zoom rerenders sharp pages and aligned highlights with fit reset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "Zoom.pdf", await pdf());
  await view(page, "Pages");
  await select(page, ".textLayer");
  await page.getByRole("button", { name: "Save quote", exact: true }).click();
  const canvas = page.locator(".pdf-page canvas").first();
  const original = (await canvas.boundingBox())!.width;
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("150%");
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeGreaterThan(original * 1.45);
  await expect(page.locator(".textLayer mark")).toHaveCount(1);
  const aligned = await page
    .locator(".pdf-page")
    .first()
    .evaluate((el) => {
      const c = el.querySelector("canvas")!.getBoundingClientRect(),
        t = el.querySelector(".textLayer")!.getBoundingClientRect();
      return (
        Math.abs(c.width - t.width) < 1 && Math.abs(c.height - t.height) < 1
      );
    });
  expect(aligned).toBe(true);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("150%");
  await page.getByRole("button", { name: "Fit to view", exact: true }).click();
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeCloseTo(original, 0);
  await view(page, "Scroll");
  await page.locator('[data-pdf-page="2"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-pdf-page="2"] canvas')).toBeVisible();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("125%");
  await expect(page.locator('[data-pdf-page="2"] canvas')).toBeVisible();
});

test("phone PDF pinch zooms content without browser zoom or accidental page turns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "Pinch.pdf", await pdf());
  await view(page, "Pages");
  const canvas = page.locator(".pdf-page canvas").first();
  await expect(canvas).toBeVisible();
  const before = (await canvas.boundingBox())!.width;
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    x1: number,
    x2: number,
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd"
          ? []
          : [
              { x: x1, y: 320, id: 1 },
              { x: x2, y: 320, id: 2 },
            ],
    });
  await touch("touchStart", 140, 240);
  await touch("touchMove", 110, 270);
  await touch("touchEnd", 110, 270);
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("160%");
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeGreaterThan(before * 1.55);
  await expect(page.locator(".page-indicator")).toContainText("Page 1");
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator(".mark-editor")).toHaveCount(0);
  await page.screenshot({ path: "artifacts/v1-8-pdf-zoom-mobile.png" });
  await page.getByRole("button", { name: "Fit to view", exact: true }).click();
  await expect(page.locator(".pdf-zoom-toolbar output")).toHaveText("100%");
  await cdp.detach();
});
test("PDF spread supports one selection spanning pages and paints both anchors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "Passages.pdf", await pdf());
  await view(page, "Two pages");
  await expect(page.locator(".pdf-spread .textLayer span")).toHaveCount(2);
  await page.evaluate(() => {
    const layers = document.querySelectorAll(".pdf-spread .textLayer");
    const a = layers[0].querySelector("span")!.firstChild!,
      b = layers[1].querySelector("span")!.firstChild!;
    const r = document.createRange();
    r.setStart(a, 8);
    r.setEnd(b, 18);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await expect(page.locator(".mark-editor")).toBeVisible();
  await page.getByRole("button", { name: "Save quote", exact: true }).click();
  await expect
    .poll(async () => (await saved(page))[0]?.fragments?.length)
    .toBe(2);
  await expect(page.locator(".textLayer mark")).toHaveCount(2);
  await page.screenshot({ path: "artifacts/v1-8-pdf-highlight.png" });
  await view(page, "Scroll");
  await expect(
    page.locator(".pdf-reader.mode-scroll [data-pdf-page]"),
  ).toHaveCount(4);
  await page.locator('[data-pdf-page="3"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-pdf-page="3"] canvas')).toBeVisible();
});

test("OCR passages from two pages retain separate scan regions in one quote", async ({
  page,
}) => {
  let recognized = 0;
  await page.route("**/api/ocr", (route) =>
    route.fulfill({
      json:
        route.request().method() === "GET"
          ? { online: true }
          : { text: `Scanned passage number ${++recognized}.` },
    }),
  );
  await open(page, "Collected scans.pdf", await pdf());
  await view(page, "Pages");
  for (let n = 0; n < 2; n++) {
    await page
      .getByRole("button", { name: "Quote from scan", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Recognition", exact: true })
      .selectOption("online");
    await page
      .getByRole("button", { name: "Extract text", exact: true })
      .click();
    await expect(page.locator(".ocr-result textarea")).toContainText(
      `Scanned passage number ${n + 1}`,
    );
    await page
      .getByRole("button", { name: "Quote all text", exact: true })
      .click();
    if (n === 0) {
      await page
        .getByRole("button", { name: "Add passage & continue" })
        .click();
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
    } else
      await page
        .getByRole("button", { name: "Save quote", exact: true })
        .click();
  }
  const mark = (await saved(page))[0];
  expect(mark.fragments).toHaveLength(2);
  expect(mark.fragments.map((f: any) => f.anchor.page)).toEqual([0, 1]);
  expect(
    mark.fragments.every((f: any) => f.anchor.ocr && f.anchor.region),
  ).toBe(true);
});

test("Gutenberg preview is searchable locally and cover choices are discoverable", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.setViewportSize({ width: 390, height: 844 });
  await mockReadiness(page, { "gutenberg:74": "text" });
  await page.goto("/");
  const shelf = page.getByRole("region", {
    name: "Project Gutenberg",
    exact: true,
  });
  await expect(shelf.locator(".book-card").first()).toBeVisible();
  await page.screenshot({
    path: "artifacts/discovery-mobile.png",
    fullPage: true,
  });
  await shelf.getByRole("button", { name: /Browse catalogue/ }).click();
  await expect(page.locator("#catalogue .book-card").first()).toBeVisible();
  await page.locator("#catalogue .book-open").first().click();
  await page.getByRole("button", { name: "Change cover", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Find alternate covers", exact: true }),
  ).toBeVisible();
  expect(
    requests.some((url) => url.includes("/api/discovery-preview?language=en")),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
async function epub() {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">view-test</dc:identifier><dc:title>View test</dc:title><dc:language>en</dc:language></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>',
  );
  zip.file(
    "one.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Reading</title></head><body>${Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i + 1}. ${"Words to read and collect. ".repeat(15)}</p>`).join("")}</body></html>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

test("EPUB collects passages from separate chapters and restores both highlights", async ({
  page,
}) => {
  const zip = await JSZip.loadAsync(await epub());
  const opf = await zip.file("book.opf")!.async("string");
  zip.file(
    "book.opf",
    opf
      .replace(
        "</manifest>",
        '<item id="two" href="two.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest>',
      )
      .replace("</spine>", '<itemref idref="two"/></spine>'),
  );
  zip.file(
    "two.xhtml",
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Second</title></head><body><p>A second chapter offers another passage worth remembering.</p></body></html>',
  );
  zip.file(
    "nav.xhtml",
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">First chapter</a></li><li><a href="two.xhtml">Second chapter</a></li></ol></nav></body></html>',
  );
  await open(
    page,
    "Chapter collection.epub",
    await zip.generateAsync({ type: "nodebuffer" }),
  );
  await view(page, "Pages");
  const choose = async () => {
    await page
      .locator(".epub-reader iframe")
      .evaluate((frame: HTMLIFrameElement) => {
        const doc = frame.contentDocument!,
          node = doc.querySelector("p")!.firstChild!,
          range = doc.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 24);
        const selection = frame.contentWindow!.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        doc.dispatchEvent(new Event("selectionchange"));
      });
    await expect(page.locator(".mark-editor")).toBeVisible();
  };
  const chapter = async (name: string) => {
    await page
      .getByRole("button", { name: "Contents & bookmarks", exact: true })
      .click();
    await page.locator(".chapter-link").filter({ hasText: name }).click();
    await expect(page.locator(".epub-reader iframe")).toBeVisible();
  };
  await choose();
  await page.getByRole("button", { name: "Add passage & continue" }).click();
  await chapter("Second chapter");
  await expect(
    page.frameLocator(".epub-reader iframe").locator("p"),
  ).toContainText("A second chapter");
  await choose();
  await page.getByRole("button", { name: "Save quote", exact: true }).click();
  const mark = (await saved(page))[0];
  expect(mark.fragments).toHaveLength(2);
  expect(mark.fragments[0].anchor.cfi).not.toBe(mark.fragments[1].anchor.cfi);
  await expect(page.locator(".epub-reader .reading-highlight")).toHaveCount(1);
  await chapter("First chapter");
  await expect(page.locator(".epub-reader .reading-highlight")).toHaveCount(1);
});
test("EPUB switches between a real spread and scroll while keeping selectable content", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "Views.epub", await epub());
  await expect(page.locator(".epub-reader iframe")).toBeVisible();
  await view(page, "Two pages");
  await expect
    .poll(() =>
      page
        .locator(".epub-reader iframe")
        .evaluate((iframe: HTMLIFrameElement) =>
          parseFloat(
            iframe.contentWindow!.getComputedStyle(iframe.contentDocument!.body)
              .columnWidth,
          ),
        ),
    )
    .toBeLessThan(650);
  await view(page, "Scroll");
  await expect(page.locator(".epub-reader iframe")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".epub-reader iframe")
        .evaluate(
          (iframe: HTMLIFrameElement) =>
            getComputedStyle(iframe.contentDocument!.body).columnWidth,
        ),
    )
    .toBe("auto");
});
