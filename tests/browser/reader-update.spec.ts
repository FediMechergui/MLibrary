import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";

async function openFile(page: Page, name: string, buffer: Buffer) {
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
async function chaptersEpub(language = "en") {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">chapters-test</dc:identifier><dc:title>A chapter journey</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>',
  );
  zip.file(
    "nav.xhtml",
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">First chapter</a></li><li><a href="two.xhtml">Second chapter</a></li></ol></nav></body></html>',
  );
  for (const [name, title] of [
    ["one", "First chapter"],
    ["two", "Second chapter"],
  ])
    zip.file(
      `${name}.xhtml`,
      `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1><p>${("Readable words from " + title + ". ").repeat(150)}</p></body></html>`,
    );
  if (language === "ar") {
    zip.file(
      "book.opf",
      (await zip.file("book.opf")!.async("string"))
        .replace(
          "<dc:language>en</dc:language>",
          "<dc:language>ar</dc:language>",
        )
        .replace("<spine>", '<spine page-progression-direction="rtl">'),
    );
    zip.file(
      "one.xhtml",
      `<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl"><head><title>الفصل الأول</title></head><body><h1>الفصل الأول</h1><p>${"هذه صفحة من كتاب عربي لاختبار القراءة وتقليب الصفحات. ".repeat(400)}</p></body></html>`,
    );
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

test("EPUB palette changes match the reader without reopening the book", async ({
  page,
}) => {
  await openFile(page, "Palette chapters.epub", await chaptersEpub());
  const text = page.frameLocator(".epub-reader iframe").first().locator("body");
  await expect(text).toHaveCSS("background-color", "rgb(255, 254, 248)");
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page
    .locator(".reader-panel .palette-setting")
    .getByRole("switch")
    .click();
  await expect(text).toHaveCSS("background-color", "rgb(255, 250, 245)");
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Night", exact: true })
    .click();
  await expect(text).toHaveCSS("background-color", "rgb(37, 33, 38)");
  await page
    .locator(".reader-panel .palette-setting")
    .getByRole("switch")
    .click();
  await expect(text).toHaveCSS("background-color", "rgb(32, 41, 35)");
  await expect(text).toContainText("First chapter");
});
test("fullscreen expands reading and restores controls without losing position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFile(
    page,
    "Fullscreen.txt",
    Buffer.from("Reading across the whole screen. ".repeat(800)),
  );
  await page
    .getByRole("button", { name: "Enter fullscreen", exact: true })
    .click();
  await expect(page.locator(".reader")).toHaveClass(/reader-focused/);
  await expect(page.locator(".reader-topbar")).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Exit fullscreen" }),
  ).toBeHidden();
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Exit fullscreen" }).click();
  await expect(page.locator(".reader-topbar")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

async function dragFold(
  page: Page,
  selector: string,
  forward: boolean,
  rtl = false,
) {
  await expect(page.locator(selector)).toHaveAttribute(
    "data-curl-ready",
    new RegExp(forward ? "next" : "prev"),
  );
  const box = (await page.locator(selector).boundingBox())!;
  const fromRight = forward !== rtl,
    x = fromRight ? box.x + box.width - 8 : box.x + 8,
    y = box.y + box.height * 0.7;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(
    page.locator('.page-turn-overlay[data-phase="dragging"]'),
  ).toBeVisible();
  await page.mouse.move(box.x + box.width * (fromRight ? 0.12 : 0.88), y - 35, {
    steps: 15,
  });
  if (selector.includes("epub")) {
    // The fold must carry page text, not merely a moving shadow on blank paper.
    await expect
      .poll(() =>
        page
          .locator(".page-turn-overlay canvas")
          .evaluate((canvas: HTMLCanvasElement) => {
            const { width, height } = canvas;
            const pixels = canvas
              .getContext("2d")!
              .getImageData(0, 0, width, height).data;
            let ink = 0;
            // A backward fold can move all text out of the top third. Inspect
            // the full interior; the dark-ink threshold excludes fold shadows.
            for (let y = 25; y < height - 25; y++)
              for (let x = 25; x < width - 25; x++) {
                const i = (y * width + x) * 4;
                if (
                  pixels[i + 3] > 200 &&
                  pixels[i] < 100 &&
                  pixels[i + 1] < 100 &&
                  pixels[i + 2] < 100
                )
                  ink++;
              }
            return ink;
          }),
      )
      .toBeGreaterThan(100);
  }
  if (forward)
    await page.screenshot({
      path: `artifacts/v1-prepared-fold-${selector.includes("epub") ? "epub" : "pdf"}-${rtl ? "rtl" : "ltr"}.png`,
    });
  await page.mouse.up();
  await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
}
for (const language of ["en", "ar"])
  test(`EPUB ${language} folds navigate forward and backward without losing selectable text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFile(page, `Fold-${language}.epub`, await chaptersEpub(language));
    const position = () =>
      page.evaluate(
        () =>
          Object.values(
            JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
          ).map((e: any) => e.progress?.cfi)[0],
      );
    await expect.poll(position).toBeTruthy();
    const original = await position();
    await dragFold(page, ".epub-reader", true, language === "ar");
    await expect.poll(position).not.toBe(original);
    await dragFold(page, ".epub-reader", false, language === "ar");
    await expect.poll(position).toBe(original);
    await expect(
      page.frameLocator(".epub-reader iframe").locator("h1"),
    ).toBeInViewport();
  });
test("PDF folds keep page numbers stable until release and can turn back", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++)
    pdf.addPage().drawText(`A selectable PDF page ${i + 1}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await openFile(page, "Fold.pdf", Buffer.from(await pdf.save()));
  await dragFold(page, ".pdf-reader:not([data-page-preview])", true);
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await dragFold(page, ".pdf-reader:not([data-page-preview])", false);
  await expect(page.locator(".page-indicator")).toContainText("Page 1");
});
test("EPUB chapters can be searched, bookmarked and revisited after reopening", async ({
  page,
}) => {
  await openFile(page, "Chapters.epub", await chaptersEpub());
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await expect(page.locator(".chapter-browser .chapter-row")).toHaveCount(2);
  await page
    .getByRole("button", {
      name: "Bookmark chapter: Second chapter",
      exact: true,
    })
    .click();
  await page.getByRole("searchbox", { name: "Find a chapter" }).fill("Second");
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await page.locator(".chapter-link").click();
  await expect(
    page
      .frameLocator(".epub-reader:not([data-page-preview]) iframe")
      .locator("h1"),
  ).toHaveText("Second chapter");
  await page.getByRole("button", { name: "Back to library" }).click();
  await page
    .getByRole("button", { name: /^My library/ })
    .first()
    .click();
  await page.locator(".book-open").first().click();
  await page
    .getByRole("button", { name: "Continue reading", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Remove chapter bookmark: Second chapter",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .locator(".bookmark-row")
    .getByRole("button", { name: /Second chapter/ })
    .click();
  await expect(
    page.frameLocator(".epub-reader iframe").locator("h1"),
  ).toHaveText("Second chapter");
});
test("a dragged fold follows the pointer, cancels cleanly, and commits on release", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFile(
    page,
    "Folding.txt",
    Buffer.from("Selectable words on a real reading page. ".repeat(1200)),
  );
  const root = page.locator(".text-reader:not([data-page-preview])"),
    box = (await root.boundingBox())!;
  const x = box.x + box.width - 8,
    y = box.y + box.height * 0.75;
  await expect(root).toHaveAttribute("data-curl-ready", /next/);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(
    page.locator('.page-turn-overlay[data-phase="dragging"]'),
  ).toBeVisible();
  // The initial snapshot can coexist with the page-flip canvas for one frame.
  // Compare the actual folding surface, never the transient snapshot.
  const fold = page.locator(".page-turn-overlay canvas.stf__canvas");
  await expect(fold).toBeVisible();
  const before = await fold.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.mouse.move(x - box.width * 0.4, y - 40, { steps: 12 });
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await fold.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(
    before,
  );
  await page.screenshot({ path: "artifacts/v1-prepared-fold-text.png" });
  await expect(page.locator(".page-indicator")).toContainText("Page 1");
  await page.mouse.move(x - 2, y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
  await expect(page.locator(".page-indicator")).toContainText("Page 1");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(
    page.locator('.page-turn-overlay[data-phase="dragging"]'),
  ).toBeVisible();
  await page.mouse.move(box.x + box.width * 0.15, y - 25, { steps: 15 });
  await page.mouse.up();
  await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await expect(root.locator("[data-reading-text]")).toContainText(
    "Selectable words",
  );
});
test("PDF outlines provide chapter bookmarks and exact page jumps", async ({
  page,
}) => {
  const pdf = await PDFDocument.create(),
    pages = [pdf.addPage(), pdf.addPage()];
  pages.forEach((p, i) => p.drawText(`Chapter ${i + 1}`));
  const outline = pdf.context.obj({ Type: PDFName.of("Outlines"), Count: 2 }),
    ref = pdf.context.register(outline);
  const first = pdf.context.obj({
      Title: PDFString.of("Opening"),
      Parent: ref,
      Dest: [pages[0].ref, PDFName.of("Fit")],
    }),
    last = pdf.context.obj({
      Title: PDFString.of("Conclusion"),
      Parent: ref,
      Dest: [pages[1].ref, PDFName.of("Fit")],
    });
  const a = pdf.context.register(first),
    b = pdf.context.register(last);
  first.set(PDFName.of("Next"), b);
  last.set(PDFName.of("Prev"), a);
  outline.set(PDFName.of("First"), a);
  outline.set(PDFName.of("Last"), b);
  pdf.catalog.set(PDFName.of("Outlines"), ref);
  await openFile(page, "Outlined.pdf", Buffer.from(await pdf.save()));
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Bookmark chapter: Conclusion", exact: true })
    .click();
  await page.locator(".chapter-link").filter({ hasText: "Conclusion" }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
});
test("cover choices are saved with the book and original covers can be restored", async ({
  page,
}) => {
  await page.route("**/api/covers?**", (r) =>
    r.fulfill({
      json: {
        options: [
          {
            id: "17",
            title: "Cover test",
            url: "https://covers.openlibrary.org/b/id/17-L.jpg?default=false",
            thumbnail:
              "https://covers.openlibrary.org/b/id/17-M.jpg?default=false",
            provider: "Open Library",
            sourceUrl: "https://openlibrary.org/works/OL17W",
          },
        ],
      },
    }),
  );
  await page.route("https://covers.openlibrary.org/**", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="#79505b"/></svg>',
    }),
  );
  await openFile(
    page,
    "Cover test.txt",
    Buffer.from("A cover changes the shelf, never the book file. ".repeat(100)),
  );
  await page
    .getByRole("button", { name: "Edit book details", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find alternate covers", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Choose a cover: Cover test (17)",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.values(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        ).map((e: any) => e.book.cover),
      ),
    )
    .toEqual(["https://covers.openlibrary.org/b/id/17-L.jpg?default=false"]);
  await page
    .getByRole("button", { name: "Edit book details", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Original cover", exact: true })
    .click();
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.values(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        ).map((e: any) => e.book.cover),
      ),
    )
    .toEqual([null]);
});
