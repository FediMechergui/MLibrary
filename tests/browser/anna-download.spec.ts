import { test, expect } from "@playwright/test";

test("Anna home feed opens free slow servers with an alternate and no unreadable message", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await context.route("https://annas-archive.gd/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Provider verification and queue</h1>",
    }),
  );
  await page.goto("/");
  const shelf = page.getByRole("region", {
    name: "Anna’s Archive · metadata preview",
    exact: true,
  });
  await shelf.locator(".book-open").first().click();
  await page.locator(".book-detail .button.primary").click();
  const download = page.locator(".anna-download");
  await expect(
    download.getByRole("heading", { name: "Free slow download" }),
  ).toBeVisible();
  const primary = download.getByRole("link", {
    name: "Download from slow server 1",
    exact: true,
  });
  const url = await primary.getAttribute("href");
  expect(url).toMatch(
    /^https:\/\/annas-archive\.gd\/slow_download\/[a-f0-9]{32}\/0\/0$/,
  );
  await expect(
    download.getByRole("link", { name: "Try slow server 3" }),
  ).toHaveAttribute("href", url!.replace(/\/0$/, "/2"));
  const popupPromise = page.waitForEvent("popup");
  await primary.click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(url!);
  await popup.close();
  await expect(page.locator(".unavailable-edition")).toHaveCount(0);
  await expect(download.locator("iframe")).toHaveCount(0);
  expect(
    requests.some((url) =>
      /fast_download|\/api\/file\?source=libgen/.test(url),
    ),
  ).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
