import { test, expect } from "@playwright/test";

test("prepared page turns start without taking or encoding screenshots after the tap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    let captures = 0,
      encodes = 0;
    const blob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      encodes++;
      return blob.apply(this, args);
    };
    const records: any[] = [];
    let active: any;
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(".html2canvas-container")) captures++;
          if (active && node.matches(".page-turn-overlay")) {
            active.started = performance.now();
            active.foregroundCaptures = captures - active.captures;
            active.foregroundEncodes = encodes - active.encodes;
          }
        }
    }).observe(document, { childList: true, subtree: true });
    document.addEventListener(
      "click",
      (event) => {
        if (
          (event.target as Element).closest('button[aria-label="Next page"]')
        ) {
          active = { tap: performance.now(), captures, encodes };
          records.push(active);
        }
      },
      true,
    );
    (window as any).__turnMeasurements = () => {
      const r = records.at(-1);
      return {
        prepareMs: Math.round((r.started || performance.now()) - r.tap),
        hasCurl: !!r.started,
        captures: r.foregroundCaptures,
        encodes: r.foregroundEncodes,
      };
    };
  });
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Page turn timing.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "A quiet reading room keeps its place as the pages turn. ".repeat(900),
      ),
    });
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  const reader = page.locator(".text-reader:not([data-page-preview])");
  const measurements: any[] = [];
  for (let pageNumber = 2; pageNumber <= 4; pageNumber++) {
    await expect(reader).toHaveAttribute("data-curl-ready", /next/);
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(page.locator(".page-indicator")).toContainText(
      `Page ${pageNumber} `,
    );
    await expect(page.locator(".page-turn-overlay")).toHaveCount(0);
    measurements.push(
      await page.evaluate(() => (window as any).__turnMeasurements()),
    );
  }
  console.log(JSON.stringify({ throttledPageTurns: measurements }));
  for (const measurement of measurements) {
    expect(measurement.hasCurl).toBe(true);
    expect(measurement.captures).toBe(0);
    expect(measurement.encodes).toBe(0);
  }
});

test("cold turns and swipes do not wait for unavailable screenshot preparation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let resume!: () => void;
  const blocked = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/html2canvas.esm-*.js", async (route) => {
    await blocked;
    await route.continue().catch(() => {});
  });
  try {
    await page.goto("/");
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles({
        name: "Fast cold turns.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(
          "Original text for testing immediate navigation. ".repeat(700),
        ),
      });
    await page
      .getByRole("button", { name: "Start reading", exact: true })
      .click();
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(page.locator(".page-indicator")).toContainText("Page 2 ", {
      timeout: 1500,
    });
    const root = page.locator(".text-reader:not([data-page-preview])");
    const box = (await root.boundingBox())!;
    const x = box.x + box.width - 8,
      y = box.y + box.height * 0.7;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 12, y);
    await page.mouse.up();
    await expect(page.locator(".page-indicator")).toContainText("Page 2 ");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, y);
    await page.mouse.up();
    await expect(page.locator(".page-indicator")).toContainText("Page 3 ", {
      timeout: 1500,
    });
  } finally {
    resume();
    await page.unrouteAll({ behavior: "wait" });
  }
});
