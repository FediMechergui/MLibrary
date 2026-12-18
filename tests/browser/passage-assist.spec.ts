import { test, expect, type Page, type Locator } from "@playwright/test";

const passage =
  "The window caught the morning light. A quiet room can hold a thousand journeys.";
test("a single selected word can be explained without adding a surrounding sentence", async ({
  page,
}) => {
  let submitted: any;
  await page.route("**/api/passage-assist", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({
      json: { text: "Window (noun): an opening in a wall that admits light." },
    });
  });
  const text = await openBook(page);
  await text.evaluate((el) => {
    const doc = el.ownerDocument,
      node = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = doc.createRange();
    range.setStart(node, 4);
    range.setEnd(node, 10);
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);
    doc.dispatchEvent(new Event("selectionchange"));
  });
  await page
    .getByRole("button", { name: "Explain meaning", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "AI explanation" }),
  ).toContainText("Window (noun)");
  expect(submitted.text).toBe("window");
  expect(submitted.action).toBe("explain");
  await expect(page.locator(".mark-editor blockquote")).toHaveText("window");
});
async function openBook(page: Page, format = "txt") {
  await page.route("**/api/book-tags?**", (route) =>
    route.fulfill({ json: { tags: [], sources: [], partial: false } }),
  );
  await page.goto("/");
  const file = page.locator("input[type=file]").first();
  if (format === "txt")
    await file.setInputFiles({
      name: "Original reading passage.txt",
      mimeType: "text/plain",
      buffer: Buffer.from((passage + "\n\n").repeat(150)),
    });
  else await file.setInputFiles(`tests/fixtures/reader.${format}`);
  await page
    .getByRole("button", { name: "Start reading", exact: true })
    .click();
  const text =
    format === "epub"
      ? page.frameLocator(".epub-reader iframe").locator("p").first()
      : page
          .locator(format === "pdf" ? ".textLayer span" : "[data-reading-text]")
          .first();
  await expect(text).toBeVisible();
  return text;
}
async function select(text: Locator, held = false) {
  await text.evaluate((el, held) => {
    const doc = el.ownerDocument,
      win = doc.defaultView!;
    if (held)
      el.dispatchEvent(
        new win.PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 77,
          pointerType: "touch",
        }),
      );
    const node = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = doc.createRange();
    range.setStart(node, 0);
    range.setEnd(node, Math.min(50, node.textContent!.length));
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);
    doc.dispatchEvent(new Event("selectionchange"));
  }, held);
}

for (const format of ["txt", "pdf", "epub"])
  test(`${format.toUpperCase()} selection waits while held and settles three seconds after release`, async ({
    page,
  }) => {
    const text = await openBook(page, format);
    await page.clock.install({ time: new Date("2026-12-02T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-02T12:00:01Z"));
    await select(text, true);
    await page.clock.runFor(5000);
    await expect(page.locator(".mark-editor")).toHaveCount(0);
    await text.evaluate((el) =>
      el.dispatchEvent(
        new el.ownerDocument.defaultView!.PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 77,
          pointerType: "touch",
        }),
      ),
    );
    await page.clock.runFor(2999);
    await expect(page.locator(".mark-editor")).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(page.locator(".mark-editor")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Translate", exact: true }),
    ).toBeVisible();
  });

test("changing or clearing a selection cancels stale tools; exiting the reader clears its timer", async ({
  page,
}) => {
  const text = await openBook(page);
  await page.clock.install({ time: new Date("2026-12-02T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-02T12:00:01Z"));
  await select(text);
  await page.clock.runFor(2000);
  await page.evaluate(() => {
    window.getSelection()!.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
  });
  await page.clock.runFor(4000);
  await expect(page.locator(".mark-editor")).toHaveCount(0);
  await select(text);
  await page.clock.runFor(2000);
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page.clock.runFor(4000);
  await expect(page.locator(".mark-editor")).toHaveCount(0);
});

test("Android selection takeover does not start the delay before native finger release", async ({
  page,
}) => {
  const text = await openBook(page);
  await page.clock.install({ time: new Date("2026-12-02T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-02T12:00:01Z"));
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("mlibrary-reader-contact", { detail: true }),
    ),
  );
  await select(text, true);
  await text.evaluate((el) =>
    el.dispatchEvent(
      new PointerEvent("pointercancel", {
        bubbles: true,
        pointerId: 77,
        pointerType: "touch",
      }),
    ),
  );
  await page.clock.runFor(7000);
  await expect(page.locator(".mark-editor")).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("mlibrary-reader-contact", { detail: false }),
    ),
  );
  await page.clock.runFor(2999);
  await expect(page.locator(".mark-editor")).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(page.locator(".mark-editor")).toBeVisible();
});

test("translate and explain are opt-in, preserve the quote, and save an answer only when requested", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const sent: any[] = [];
  await page.route("**/api/passage-assist", (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    return route.fulfill({
      json: {
        action: body.action,
        language: body.language,
        text:
          body.action === "translate"
            ? "La fenêtre captait la lumière du matin."
            : "يشير المقطع إلى هدوء الصباح واستخدام الضوء للتعبير عن الأمل.",
      },
    });
  });
  const text = await openBook(page);
  await select(text);
  const editor = page.locator(".mark-editor");
  await expect(editor).toBeVisible();
  const original = await editor.locator("blockquote").innerText();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
  expect(sent).toHaveLength(0);
  await page.getByLabel("Answer language", { exact: true }).selectOption("fr");
  await page.getByRole("button", { name: "Translate", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "AI translation" }),
  ).toContainText("La fenêtre");
  expect(sent[0]).toMatchObject({
    text: original,
    action: "translate",
    language: "fr",
    title: "Original reading passage",
  });
  await expect(editor.locator("blockquote")).toHaveText(original);
  await expect(page.getByLabel("Your note", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Add to note", exact: true }).click();
  await expect(page.getByLabel("Your note", { exact: true })).toHaveValue(
    /AI translation \(fr\)/,
  );
  await page.getByLabel("Answer language", { exact: true }).selectOption("ar");
  await page
    .getByRole("button", { name: "Explain meaning", exact: true })
    .click();
  const answer = page.getByRole("region", { name: "AI explanation" });
  await expect(answer.locator("p")).toHaveAttribute("dir", "rtl");
  await expect(answer).toContainText("هدوء الصباح");
  await expect(editor.locator("blockquote")).toHaveText(original);
  await page.screenshot({ path: "artifacts/v1-passage-assistance-mobile.png" });
  expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Save quote", exact: true }).click();
  const mark = await page.evaluate(
    () =>
      Object.values<any>(
        JSON.parse(localStorage.getItem("mlibrary:v1")!).marks,
      )[0],
  );
  expect(mark.text).toBe(original);
  expect(mark.note).toContain("La fenêtre");
  expect(mark.note).not.toContain("هدوء");
});

test("failed or cancelled AI requests leave highlighting usable and never replace the selection", async ({
  page,
}) => {
  let requests = 0,
    finish: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/passage-assist", async (route) => {
    if (++requests === 1)
      return route.fulfill({ status: 429, json: { code: "quota_reached" } });
    await gate;
    await route.fulfill({ json: { text: "A late answer" } }).catch(() => {});
  });
  const text = await openBook(page);
  await select(text);
  await page.getByRole("button", { name: "Translate", exact: true }).click();
  await expect(page.locator(".passage-assistant [role=alert]")).toContainText(
    "allowance",
  );
  await page
    .getByRole("button", { name: "Explain meaning", exact: true })
    .click();
  await expect(page.locator(".passage-progress")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  finish();
  await expect(page.locator(".passage-answer")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Save highlight", exact: true })
    .click();
  await expect(page.locator(".text-page mark")).toBeVisible();
});

test("specific automatic tags refresh old shelves while custom tags stay unchanged", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const book = (id: string) => ({
      id,
      title: id,
      authors: ["Original Author"],
      language: "en",
      languages: ["en"],
      source: "local",
      sourceUrl: "",
      cover: null,
      subjects: ["Fiction"],
      description: "",
      access: "read",
      rights: "Original fixture",
      formats: ["TXT"],
    });
    localStorage.setItem(
      "mlibrary:v1",
      JSON.stringify({
        version: 1,
        language: "en",
        shelf: {
          auto: {
            book: book("auto"),
            addedAt: 1,
            status: "want",
            offline: false,
            bookmarks: [],
            tags: ["Fiction"],
            tagsMode: "auto",
          },
          custom: {
            book: book("custom"),
            addedAt: 2,
            status: "want",
            offline: false,
            bookmarks: [],
            tags: ["My own category"],
            tagsMode: "custom",
          },
        },
        preferences: { autoCovers: false },
      }),
    );
  });
  const queries: string[] = [];
  await page.route("**/api/book-tags?**", (route) => {
    queries.push(route.request().url());
    return route.fulfill({
      json: {
        tags: ["Vampires", "Dark romance", "Fiction"],
        sources: [],
        partial: false,
      },
    });
  });
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf.auto.tags,
      ),
    )
    .toEqual(["Vampires", "Dark romance", "Romance", "Fiction"]);
  expect(queries).toHaveLength(1);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf.custom.tags,
    ),
  ).toEqual(["My own category"]);
});

test("genre browser supports searchable personal choices on a narrow phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Original theme book.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(passage),
    });
  await page.getByRole("button", { name: /Browse genres & themes/ }).click();
  await page.getByLabel("Search genres, themes or tropes").fill("dark");
  const genrePicker = page.getByRole("dialog").locator(".tag-picker");
  await genrePicker
    .getByRole("button", { name: "Dark romance", exact: true })
    .click();
  await page.getByLabel("Search genres, themes or tropes").fill("revolution");
  await genrePicker
    .getByRole("button", { name: "Revolution", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Tags & genres", exact: true }),
  ).toHaveValue("Dark romance, Revolution");
  expect(
    await page
      .locator(".tag-picker")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  const entry = await page.evaluate(
    () =>
      Object.values<any>(
        JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
      )[0],
  );
  expect(entry.tags).toEqual(["Dark romance", "Revolution"]);
  expect(entry.tagsMode).toBe("custom");
});
