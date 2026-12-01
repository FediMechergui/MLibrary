import { test, expect } from "@playwright/test";

test("quote previews stay small and visible-only, and repeated customization releases image URLs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const urls = new Set<string>();
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (value) => {
      const url = create(value);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    let synchronousEncodes = 0;
    const encode = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      synchronousEncodes++;
      return encode.apply(this, args);
    };
    (window as any).__quoteProbe = () => ({
      urls: urls.size,
      synchronousEncodes,
    });
    const book = {
      id: "personal:session",
      title: "Original session quotes",
      authors: ["MLibrary test"],
      language: "en",
      languages: ["en"],
      source: "personal",
      sourceUrl: "",
      cover: null,
      subjects: [],
      description: "",
      access: "source",
      rights: "Original test text",
      formats: [],
    };
    const marks = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => {
        const id = `session-quote-${i}`;
        return [
          id,
          {
            id,
            book,
            text: `Original passage ${i}. A reading room can stay quiet while its pages turn.`,
            anchor: { type: "source", page: i },
            color: "honey",
            note: "",
            tags: [],
            quoted: true,
            favorite: false,
            cardStyle: "paper",
            cardDesign: { format: "story", layout: "editorial" },
            createdAt: i + 1,
          },
        ];
      }),
    );
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({ version: 1, language: "en", marks }),
    );
  });
  await page.goto("/");
  for (let cycle = 0; cycle < 4; cycle++) {
    await page.getByRole("button", { name: "My Quotes", exact: true }).click();
    await expect(page.locator(".saved-quote-preview").first()).toBeVisible();
    expect(await page.locator(".saved-quote-preview").count()).toBeLessThan(8);
    await expect
      .poll(() =>
        page
          .locator(".saved-quote-preview")
          .first()
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(320);
    await page
      .getByRole("button", { name: "Customize card", exact: true })
      .first()
      .click();
    const size = page.getByRole("slider", { name: /Text size|Font size/ });
    await size.focus();
    await size.press("Home");
    for (let i = 0; i < 20; i++) await size.press("ArrowRight");
    await expect(page.locator(".quote-preview-area")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await expect
      .poll(() =>
        page
          .locator(".quote-preview")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(540);
    expect(
      await page.evaluate(() => (window as any).__quoteProbe().urls),
    ).toBeLessThan(9);
    await page
      .getByRole("button", { name: "Save design", exact: true })
      .click();
    await page.getByRole("button", { name: "Discover", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__quoteProbe()))
      .toEqual({ urls: 0, synchronousEncodes: 0 });
  }
});

test("repeated page turns release animation loops and listeners after leaving the reader", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const frames = new Set<number>(),
      resize = new Set<EventListenerOrEventListenerObject>();
    const urls = new Set<string>();
    const createUrl = URL.createObjectURL.bind(URL),
      revokeUrl = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (value) => {
      const url = createUrl(value);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revokeUrl(url);
    };
    const request = window.requestAnimationFrame.bind(window),
      cancel = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      const id = request((time) => {
        frames.delete(id);
        callback(time);
      });
      frames.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      frames.delete(id);
      cancel(id);
    };
    const add = window.addEventListener.bind(window),
      remove = window.removeEventListener.bind(window);
    window.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: any,
    ) => {
      if (type === "resize") resize.add(listener);
      add(type, listener, options);
    }) as typeof window.addEventListener;
    window.removeEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: any,
    ) => {
      if (type === "resize") resize.delete(listener);
      remove(type, listener, options);
    }) as typeof window.removeEventListener;
    (window as any).__sessionProbe = () => ({
      frames: frames.size,
      resize: resize.size,
      urls: urls.size,
    });
  });
  await page.goto("/");
  const baseline = await page.evaluate(() => (window as any).__sessionProbe());
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Original session test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "A quiet reading room keeps its place as the pages turn.\n\n".repeat(
          600,
        ),
      ),
    });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  const next = page.getByRole("button", { name: "Next page", exact: true });
  await expect(next).toBeEnabled();
  for (let index = 0; index < 10; index++) {
    await expect(
      page.locator(".text-reader:not([data-page-preview])"),
    ).toHaveAttribute("data-curl-ready", /next/);
    expect(
      await page.evaluate(() => (window as any).__sessionProbe().urls),
    ).toBeLessThanOrEqual(3);
    await next.click();
    await expect(page.locator(".page-indicator")).toContainText(
      `Page ${index + 2} `,
    );
    await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
  }
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__sessionProbe()))
    .toEqual(baseline);
  await expect(
    page.locator("[data-page-preview], .stf__parent, .html2canvas-container"),
  ).toHaveCount(0);
});
