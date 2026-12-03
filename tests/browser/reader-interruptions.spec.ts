import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";

async function fixture(format: string) {
  if (format === "pdf") {
    const pdf = await PDFDocument.create();
    for (let i = 1; i <= 3; i++)
      pdf
        .addPage()
        .drawText(`An uninterrupted reading session. Page ${i}.`, {
          x: 40,
          y: 600,
          size: 16,
        });
    return {
      name: "Uninterrupted.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    };
  }
  const zip = await JSZip.loadAsync(
    await readFile("tests/fixtures/reader.epub"),
  );
  for (const file of Object.values(zip.files))
    if (/\.x?html$/.test(file.name))
      zip.file(
        file.name,
        (await file.async("string")).replace(
          "</body>",
          `<p>${"The quiet library holds a thousand journeys. ".repeat(600)}</p></body>`,
        ),
      );
  return {
    name: "Uninterrupted.epub",
    mimeType: "application/epub+zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  };
}

async function open(page: Page, format = "txt", mode = "flip") {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((mode) => {
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({
        version: 1,
        language: "en",
        shelf: {},
        marks: {},
        activity: {},
        settings: { mode },
        preferences: { autoCovers: false },
      }),
    );
  }, mode);
  await page.route("**/api/book-tags?**", (r) =>
    r.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles(
      format === "txt"
        ? {
            name: "An uninterrupted reading session.txt",
            mimeType: "text/plain",
            buffer: Buffer.from(
              "The quiet library holds a thousand journeys. ".repeat(800),
            ),
          }
        : await fixture(format),
    );
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Next page", exact: true }),
  ).toBeEnabled();
  await page.waitForTimeout(800); // Let the initial viewport/font measurement finish.
}
async function focus(page: Page, active: boolean) {
  await page.evaluate((active) => {
    (window as any).__mlibraryReaderActive = active;
    window.dispatchEvent(new CustomEvent("mlibrary-reader-focus"));
  }, active);
}

for (const format of ["txt", "epub", "pdf"])
  test(`${format}: a notification reply cancels a fold and preserves position through keyboard resizing`, async ({
    page,
  }) => {
    await open(page, format);
    const indicator = page.locator(".page-indicator");
    const original = await indicator.textContent();
    const edge = page.locator('.page-curl-edge[data-direction="next"]').first();
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
    await page.mouse.down();
    await page.mouse.move(45, box.y + box.height * 0.7, { steps: 4 });
    await focus(page, false);
    await page.setViewportSize({ width: 390, height: 440 });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(indicator).toHaveText(original!);
    await page.setViewportSize({ width: 390, height: 844 });
    await focus(page, true);
    await page.waitForTimeout(500);
    await expect(indicator).toHaveText(original!);
    await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(indicator).not.toHaveText(original!);
  });

test("page mode rejects cancelled swipes and IME composition keys, then accepts a fresh gesture", async ({
  page,
}) => {
  await open(page, "txt", "page");
  const reader = page.locator(".text-reader:not([data-page-preview])");
  const indicator = page.locator(".page-indicator"),
    original = await indicator.textContent();
  const touch = (type: string, x: number) =>
    reader.evaluate(
      (el, { type, x }) => {
        const point = new Touch({
          identifier: 4,
          target: el,
          clientX: x,
          clientY: 350,
        });
        el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            touches: type === "touchstart" ? [point] : [],
            changedTouches: [point],
          }),
        );
      },
      { type, x },
    );
  await touch("touchstart", 320);
  await focus(page, false);
  await focus(page, true);
  await touch("touchend", 25);
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", isComposing: true }),
    ),
  );
  await expect(indicator).toHaveText(original!);
  await touch("touchstart", 320);
  await touch("touchcancel", 25);
  await touch("touchend", 25);
  await expect(indicator).toHaveText(original!);
  await touch("touchstart", 320);
  await touch("touchend", 25);
  await expect(indicator).not.toHaveText(original!);
});

test("screen awake defaults on for existing settings, releases on focus loss/exit, and remembers opting out", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const locks: any[] = [];
    (window as any).__locks = locks;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          const lock = {
            released: false,
            addEventListener: () => {},
            release: async () => {
              lock.released = true;
            },
          };
          locks.push(lock);
          return lock;
        },
      },
    });
  });
  await open(page, "txt", "page");
  const held = () =>
    page.evaluate(
      () => (window as any).__locks.filter((l: any) => !l.released).length,
    );
  await expect.poll(held).toBe(1);
  await focus(page, false);
  await expect.poll(held).toBe(0);
  await focus(page, true);
  await expect.poll(held).toBe(1);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  const toggle = page.getByRole("switch", {
    name: "Keep screen awake",
    exact: true,
  });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect.poll(held).toBe(0);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("mlibrary:v1")!).settings.keepAwake,
    ),
  ).toBe(false);
  await toggle.click();
  await expect.poll(held).toBe(1);
  await page
    .locator(".reader-panel")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect.poll(held).toBe(0);
});
