import { expect, test } from "@playwright/test";
import { mockReadiness } from "./reader-fixtures";

const tags = ["Vampires", "Fantasy"];
const source = {
  name: "Open Library",
  url: "https://openlibrary.org/works/OL123W",
  tags: ["Vampires"],
};
const payload = {
  tags,
  sources: [
    source,
    { ...source, url: "https://openlibrary.org/works/OL99W?token=private" },
  ],
  partial: false,
};

test("automatic tag credits persist on the shelf and become personal after an edit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let requests = 0;
  await page.route("**/api/book-tags?**", (route) => {
    requests++;
    return route.fulfill({ json: payload });
  });
  await page.goto("/");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "Topic attribution.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "A short original fixture to test topic attribution.",
      ),
    });
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  const entry = () =>
    page.evaluate(
      () =>
        Object.values<any>(
          JSON.parse(localStorage.getItem("mlibrary:v1")!).shelf,
        )[0],
    );
  await expect.poll(async () => (await entry()).tagSources).toEqual([source]);
  await page.reload();
  await page.getByRole("button", { name: /^My library/ }).click();
  await page.locator(".book-open").first().click();
  const topics = page.locator(".edition-topics");
  await topics.getByText("Topic sources").click();
  await expect(topics.getByRole("link")).toHaveCount(1);
  await expect(topics.getByRole("link")).toHaveAttribute("href", source.url);
  await expect(
    topics.locator("li").filter({ has: page.getByRole("link") }),
  ).toContainText("Vampires");
  expect(requests).toBe(1);
  await page
    .getByRole("button", { name: "Edit book details", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Tags & genres", exact: true })
    .fill("My personal tag");
  await page.getByRole("button", { name: "Save details", exact: true }).click();
  await expect
    .poll(async () => (await entry()).tags)
    .toEqual(["My personal tag"]);
  expect((await entry()).tagSources).toBeUndefined();
  await expect(
    topics.getByRole("button", { name: "Search for My personal tag" }),
  ).toBeVisible();
});

test("opening an unsaved edition performs no tag lookup and a topic starts a search in the book's language", async ({
  page,
}) => {
  const book = {
    id: "gutenberg:99633",
    source: "gutenberg",
    title: "Fixture Gothic",
    authors: ["Reader"],
    language: "fr",
    languages: ["fr"],
    subjects: [],
    description: "",
    access: "read",
    formats: ["TXT"],
    sourceUrl: "",
    rights: "Test",
    cover: null,
  };
  let requests = 0;
  await page.route("**/api/book-tags?**", (route) => {
    requests++;
    return route.fulfill({
      json: { tags: ["History"], sources: [], partial: false },
    });
  });
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: {
        page: 1,
        books: [book],
        sources: [{ source: "gutenberg", count: 1 }],
        errors: [],
        hasMore: false,
      },
    }),
  );
  await mockReadiness(page, { [book.id]: "text" });
  await page.goto("/");
  const search = page.getByRole("textbox", { name: "Search the catalogue" });
  await search.fill(book.title);
  await search.press("Enter");
  await page.locator("#catalogue .book-open").first().click();
  const find = page.getByRole("button", { name: "Find topics", exact: true });
  await expect(find).toBeVisible();
  expect(requests).toBe(0);
  await find.click();
  const topic = page.getByRole("button", {
    name: "Search for History",
    exact: true,
  });
  await expect(topic).toBeVisible();
  expect(requests).toBe(1);
  const request = page.waitForRequest(
    (req) => new URL(req.url()).searchParams.get("q") === "Histoire",
  );
  await topic.click();
  await request;
  await expect(search).toHaveValue("Histoire");
});
