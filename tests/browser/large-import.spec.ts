import { test, expect } from "@playwright/test";
import { writeFile, readFile } from "node:fs/promises";
import { createHash, randomFillSync } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
// @ts-expect-error Shared original fixture.
import { mobiFixture } from "../helpers/mobi.mjs";

for (const format of ["pdf", "epub", "mobi"] as const)
  test(`${format.toUpperCase()} larger than 50 MiB imports, opens and reopens offline`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(180000);
    const padding = Buffer.alloc(51 * 1024 * 1024, 65);
    // MOBI conversion compresses its EPUB output; keep this resource large
    // after conversion as well as before importing it.
    if (format === "mobi") randomFillSync(padding);
    let bytes: Buffer;
    if (format === "pdf") {
      const pdf = await PDFDocument.create();
      pdf.setTitle("Large PDF import");
      pdf.setAuthor("MLibrary test author");
      pdf.setKeywords(["original", "test"]);
      pdf.addPage().drawText("A large PDF opens inside the reader.");
      pdf.context.register(pdf.context.stream(padding));
      bytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
    } else if (format === "epub") {
      const zip = await JSZip.loadAsync(
        await readFile("tests/fixtures/reader.epub"),
      );
      zip.file("original-padding.bin", padding, { compression: "STORE" });
      bytes = await zip.generateAsync({
        type: "nodebuffer",
        compression: "STORE",
      });
    } else bytes = Buffer.concat([mobiFixture(), padding]);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const path = testInfo.outputPath(`large.${format}`);
    await writeFile(path, bytes);
    expect(bytes.length).toBeGreaterThan(50 * 1024 * 1024);
    await page.goto("/");
    if (format === "pdf")
      await page.evaluate(() => {
        const original = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = function () {
          if (this.size > 2 * 1024 * 1024)
            throw new Error("PDF import attempted a whole-file allocation");
          return original.call(this);
        };
      });
    await page.locator("input[type=file]").first().setInputFiles(path);
    const title = page.locator(".book-details-editor input[name=title]");
    await expect(title).not.toHaveValue("", { timeout: 120000 });
    if (format === "pdf") await expect(title).toHaveValue("Large PDF import");
    const stored = await page.evaluate(async (id) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("keyval-store");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise<{ size: number; blob: boolean }>(
          (resolve, reject) => {
            const read = db
              .transaction("keyval")
              .objectStore("keyval")
              .get(`book:local:${id}`);
            read.onsuccess = () =>
              resolve({
                size: read.result.data.size ?? read.result.data.byteLength,
                blob: read.result.data instanceof Blob,
              });
            read.onerror = () => reject(read.error);
          },
        );
      } finally {
        db.close();
      }
    }, hash);
    expect(stored.size).toBeGreaterThan(50 * 1024 * 1024);
    if (format === "pdf") expect(stored.blob).toBe(true);
    await page
      .getByRole("button", { name: "Start reading", exact: true })
      .click();
    const visible =
      format === "pdf"
        ? page.locator(".pdf-page canvas").first()
        : page.locator(".epub-reader iframe").first();
    await expect(visible).toBeVisible({ timeout: 60000 });
    await page
      .getByRole("button", { name: "Back to library", exact: true })
      .click();
    await page.getByRole("button", { name: /^My library/ }).click();
    await context.setOffline(true);
    await page.locator(".book-open").first().click();
    await page
      .getByRole("button", { name: "Continue reading", exact: true })
      .click();
    await expect(visible).toBeVisible({ timeout: 60000 });
  });
