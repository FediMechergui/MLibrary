import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";

const text = Array.from(
  { length: 650 },
  (_, i) =>
    `Passage ${String(i).padStart(4, "0")}. The traveller follows the river through the quiet valley, keeping a journal of each village and the people who live there.\n\n`,
).join("");
const savedOffset = text.indexOf("Passage 0480.");

async function entry(page: Page) {
  return page.evaluate(
    () =>
      Object.values(
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
      )[0] as any,
  );
}
async function reopen(page: Page) {
  await page
    .getByRole("button", { name: /^My library/ })
    .first()
    .click();
  await page.locator(".book-open").first().click();
  await page
    .getByRole("button", { name: "Continue reading", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Bookmark this page", exact: true }),
  ).toBeEnabled();
}
async function open(page: Page, name: string, buffer: Buffer, mode = "page") {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/book-tags?**", (r) =>
    r.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.goto("/");
  await page.evaluate((mode) => {
    const state = JSON.parse(
      localStorage.getItem("mlibrary:v1") ||
        '{"version":1,"shelf":{},"activity":{}}',
    );
    state.settings = { ...state.settings, mode };
    state.preferences = { ...state.preferences, autoCovers: false };
    localStorage.setItem("mlibrary:v1", JSON.stringify(state));
  }, mode);
  await page.reload();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Bookmark this page", exact: true }),
  ).toBeEnabled();
}
async function closePanel(page: Page) {
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
}
async function assertTextAnchor(page: Page, offset: number) {
  await expect
    .poll(async () => (await entry(page)).progress.offset)
    .toBe(offset);
  await expect
    .poll(() =>
      page
        .locator(".text-reader:not([data-page-preview]) [data-reading-text]")
        .evaluateAll(
          (nodes, offset) =>
            nodes.some((node) => {
              const start = Number(node.getAttribute("data-offset"));
              return (
                start <= offset && start + node.textContent!.length > offset
              );
            }),
          offset,
        ),
    )
    .toBe(true);
}

for (const mode of ["page", "flip", "scroll"]) {
  test(`${mode}: a deep text position survives reopening, fullscreen and typography changes`, async ({
    page,
  }) => {
    await open(page, "A stable passage.txt", Buffer.from(text), mode);
    await page.getByRole("button", { name: "Back to library" }).click();
    await page.evaluate((offset) => {
      const state = JSON.parse(localStorage.getItem("mlibrary:v1")!);
      const book: any = Object.values(state.shelf)[0];
      book.progress = {
        position: 158,
        offset,
        total: 210,
        percent: 75,
        updatedAt: Date.now(),
      };
      book.bookmarks = [
        {
          id: "existing-bookmark",
          kind: "page",
          position: 158,
          offset,
          label: "My saved passage",
          createdAt: 1234567890,
        },
      ];
      localStorage.setItem("mlibrary:v1", JSON.stringify(state));
    }, savedOffset);
    await page.reload();
    await reopen(page);
    await assertTextAnchor(page, savedOffset);
    const originalPage = await page.locator(".page-indicator").textContent();
    for (let cycle = 0; cycle < 2; cycle++) {
      await page
        .getByRole("button", { name: "Enter fullscreen", exact: true })
        .click();
      await page.waitForTimeout(600);
      await assertTextAnchor(page, savedOffset);
      await page
        .getByRole("button", { name: "Exit fullscreen", exact: true })
        .click();
      await page.waitForTimeout(600);
      await assertTextAnchor(page, savedOffset);
      await expect(page.locator(".page-indicator")).toHaveText(originalPage!);
    }
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    await page.locator("#font-size").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.locator("#line-spacing").focus();
    await page.keyboard.press("ArrowRight");
    await closePanel(page);
    await assertTextAnchor(page, savedOffset);
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect
      .poll(async () => (await entry(page)).progress.offset)
      .toBeGreaterThan(savedOffset);
    await page
      .getByRole("button", { name: "Contents & bookmarks", exact: true })
      .click();
    await page
      .locator(".bookmark-row")
      .getByRole("button", { name: /My saved passage/ })
      .click();
    await assertTextAnchor(page, savedOffset);
    await page.getByRole("button", { name: "Back to library" }).click();
    await page.reload();
    await reopen(page);
    await assertTextAnchor(page, savedOffset);
    expect((await entry(page)).bookmarks).toHaveLength(1);
    expect((await entry(page)).bookmarks[0].id).toBe("existing-bookmark");
  });
}

test("backgrounding flushes the latest page immediately and preserves a just-added bookmark", async ({
  page,
}) => {
  await open(page, "Background save.txt", Buffer.from(text));
  await expect.poll(async () => (await entry(page)).progress?.position).toBe(0);
  // Hold only the progress buffer, proving the native background event saves
  // synchronously instead of relying on a timer/React render after suspension.
  await page.evaluate(() => {
    const timeout = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: any[]) =>
      timeout(
        fn,
        delay === 350 ? 60000 : delay,
        ...args,
      )) as typeof window.setTimeout;
  });
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await page
    .getByRole("button", { name: "Bookmark this page", exact: true })
    .click();
  const saved = await page.evaluate(() => {
    (window as any).__mlibraryReaderActive = false;
    window.dispatchEvent(new CustomEvent("mlibrary-reader-focus"));
    return Object.values(
      JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
    )[0] as any;
  });
  expect(saved.progress.position).toBe(1);
  expect(saved.bookmarks).toHaveLength(1);
  expect(saved.bookmarks[0].offset).toBe(saved.progress.offset);
  await page.reload();
  await reopen(page);
  await assertTextAnchor(page, saved.progress.offset);
});

async function assertEpubAnchor(page: Page, cfi: string) {
  await expect.poll(async () => (await entry(page)).progress.cfi).toBe(cfi);
  if (!(await page.evaluate(() => !!(window as any).ePub?.CFI)))
    await page.addScriptTag({ path: "node_modules/epubjs/dist/epub.min.js" });
  await expect
    .poll(() =>
      page.evaluate((cfi) => {
        const root = document.querySelector(
          ".epub-reader:not([data-page-preview])",
        )!;
        const bounds = root.getBoundingClientRect();
        return [...root.querySelectorAll("iframe")].some((frame) => {
          try {
            const range = new (window as any).ePub.CFI(cfi).toRange(
              frame.contentDocument,
            );
            const outer = frame.getBoundingClientRect();
            return [...range.getClientRects()].some(
              (rect) =>
                rect.bottom + outer.top > bounds.top &&
                rect.top + outer.top < bounds.bottom &&
                rect.right + outer.left >= bounds.left - 1 &&
                rect.left + outer.left < bounds.right,
            );
          } catch {
            return false;
          }
        });
      }, cfi),
    )
    .toBe(true);
}

test("a stale Android storage snapshot recovers the latest page and bookmarks without undoing a deletion", async ({
  page,
}) => {
  await open(page, "Durable reading.txt", Buffer.from(text));
  await expect.poll(async () => (await entry(page)).progress?.position).toBe(0);
  const stale = await page.evaluate(() => localStorage.getItem("mlibrary:v1")!);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect.poll(async () => (await entry(page)).progress.position).toBe(1);
  await page
    .getByRole("button", { name: "Bookmark this page", exact: true })
    .click();
  const latest = await entry(page);
  await page.getByRole("button", { name: "Back to library" }).click();
  const simulateStaleSnapshot = async (snapshot: string) => {
    // Wait behind the pending durable writes, then simulate the older
    // localStorage file observed after a real Android force-stop.
    await page.evaluate(async (snapshot) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("mlibrary-reading");
        request.onerror = reject;
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("positions");
          tx.objectStore("positions").getAll();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = reject;
        };
      });
      localStorage.setItem("mlibrary:v1", snapshot);
    }, snapshot);
    await page.reload();
    await reopen(page);
  };
  await simulateStaleSnapshot(stale);
  await assertTextAnchor(page, latest.progress.offset);
  expect((await entry(page)).bookmarks).toEqual(latest.bookmarks);
  const beforeDelete = await page.evaluate(
    () => localStorage.getItem("mlibrary:v1")!,
  );
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await page
    .locator(".bookmark-row")
    .getByRole("button", { name: "Remove from library", exact: true })
    .click();
  await closePanel(page);
  await page.getByRole("button", { name: "Back to library" }).click();
  await simulateStaleSnapshot(beforeDelete);
  expect((await entry(page)).bookmarks).toEqual([]);
});

async function longEpub() {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">stable-epub</dc:identifier><dc:title>A longer journey</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>',
  );
  zip.file(
    "nav.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${Array.from({ length: 60 }, (_, i) => `<li><a href="one.xhtml#p${i}">Section ${i}</a></li>`).join("")}</ol></nav></body></html>`,
  );
  zip.file(
    "one.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>A longer journey</title></head><body>${Array.from({ length: 60 }, (_, i) => `<h2 id="p${i}">Section ${i}</h2><p>${`The traveller reaches village ${i} and writes about the river, the trees and the quiet streets. `.repeat(12)}</p>`).join("")}</body></html>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

test("EPUB page bookmarks are easy to find and keep the same passage through reflow and reopening", async ({
  page,
}) => {
  await open(page, "A longer journey.epub", await longEpub());
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await page.getByRole("button", { name: "Section 48", exact: true }).click();
  await expect
    .poll(async () => (await entry(page)).progress.position)
    .toBeGreaterThan(40);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark this page", exact: true })
    .click();
  const bookmark = (await entry(page)).bookmarks[0];
  const cfi = bookmark.cfi;
  expect(cfi).toBeTruthy();
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await expect(page.locator(".bookmark-row").first()).toBeInViewport();
  await closePanel(page);
  for (let cycle = 0; cycle < 2; cycle++) {
    await page
      .getByRole("button", { name: "Enter fullscreen", exact: true })
      .click();
    await page.waitForTimeout(700);
    await assertEpubAnchor(page, cfi);
    await page
      .getByRole("button", { name: "Exit fullscreen", exact: true })
      .click();
    await page.waitForTimeout(700);
    await assertEpubAnchor(page, cfi);
  }
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page.locator("#font-size").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.locator("#line-spacing").focus();
  await page.keyboard.press("ArrowRight");
  await closePanel(page);
  await assertEpubAnchor(page, cfi);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect.poll(async () => (await entry(page)).progress.cfi).not.toBe(cfi);
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await page.locator(".bookmark-row").first().locator("button").first().click();
  await assertEpubAnchor(page, cfi);
  await page.getByRole("button", { name: "Back to library" }).click();
  await page.reload();
  await reopen(page);
  await assertEpubAnchor(page, cfi);
  expect((await entry(page)).bookmarks).toEqual([bookmark]);
});

test("PDF bookmarks and the last page survive fullscreen and a full reload", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 4; i++)
    pdf.addPage().drawText(`A saved PDF page ${i + 1}`);
  await open(page, "Stable PDF.pdf", Buffer.from(await pdf.save()));
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await page
    .getByRole("button", { name: "Bookmark this page", exact: true })
    .click();
  const bookmark = (await entry(page)).bookmarks[0];
  await page
    .getByRole("button", { name: "Enter fullscreen", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".page-indicator")).toContainText("Page 3");
  await page
    .getByRole("button", { name: "Contents & bookmarks", exact: true })
    .click();
  await page.locator(".bookmark-row button").first().click();
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  await page.getByRole("button", { name: "Back to library" }).click();
  await page.reload();
  await reopen(page);
  await expect(page.locator(".page-indicator")).toContainText("Page 2");
  expect((await entry(page)).bookmarks).toEqual([bookmark]);
});
