import { test, expect } from "@playwright/test";
import UTIF from "utif";
test("SVG and TIFF covers persist alongside automatic and customized tags", async ({
  page,
}) => {
  await page.route("**/api/book-tags?**", (route) =>
    route.fulfill({
      json: { tags: ["Fiction", "Fantasy"], sources: [], partial: false },
    }),
  );
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Cover test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Original sample text for a test book."),
    });
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.values<any>(
            JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
          )[0].tags,
      ),
    )
    .toEqual(["Fiction", "Fantasy"]);
  await page
    .getByRole("button", { name: "Edit book details", exact: true })
    .click();
  await expect(page.locator(".book-details-editor")).toHaveCount(1);
  const upload = page.getByLabel("Upload a cover", { exact: true });
  await upload.setInputFiles({
    name: "cover.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#456b70"/></svg>',
    ),
  });
  await page
    .getByRole("button", { name: "Use this cover", exact: true })
    .click();
  await expect(page.locator(".chosen-cover")).toHaveAttribute(
    "src",
    /^data:image\/jpeg;base64,/,
  );
  const pixels = new Uint8Array(16 * 16 * 4).fill(220);
  await upload.setInputFiles({
    name: "cover.tiff",
    mimeType: "image/tiff",
    buffer: Buffer.from((UTIF as any).encodeImage(pixels.buffer, 16, 16)),
  });
  await page
    .getByRole("button", { name: "Use this cover", exact: true })
    .click();
  const cover = await page.locator(".chosen-cover").getAttribute("src");
  await upload.setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.locator(".cover-upload [role=alert]")).toBeVisible();
  await expect(page.locator(".chosen-cover")).toHaveAttribute("src", cover!);
  await page
    .getByRole("textbox", { name: "Tags & genres", exact: true })
    .fill("Personal, أدب, Roman");
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  await page.reload();
  const entry = await page.evaluate(
    () =>
      Object.values<any>(
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
      )[0],
  );
  expect(entry.tags).toEqual(["Personal", "أدب", "Roman"]);
  expect(entry.tagsMode).toBe("custom");
  expect(entry.book.cover).toBe(cover);
});
