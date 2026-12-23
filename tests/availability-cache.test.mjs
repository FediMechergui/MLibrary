import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import api from "../server/api.mjs";

const proof = { type: "verified", format: "text" };
const unavailable = { type: "source", available: false };
const page = () =>
  Response.json({
    parse: { title: "Sample", text: { "*": "<p>Readable edition.</p>" } },
  });

async function probe(
  id,
  params = {},
  { origin = "https://library.test", signal } = {},
) {
  const query = new URLSearchParams({ id, probe: "1", ...params });
  const response = await api(
    new Request(origin + "/api/content?" + query, { signal }),
  );
  return {
    data: await response.json(),
    browser: response.headers.get("cache-control"),
    cdn: response.headers.get("netlify-cdn-cache-control"),
  };
}

// Each test uses a different publisher host so a mocked time jump never
// affects another test's upstream pacing or edition cache.
test("warm hits share only a verified format and keep the original HTTP freshness window", async (t) => {
  const id = "wikisource:en:51901";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let accessible = true;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    accessible ? page() : new Response(null, { status: 403 }),
  );
  const initial = await probe(id);
  assert.deepEqual(initial, {
    data: proof,
    browser: "public, max-age=600",
    cdn: "public, s-maxage=600",
  });
  now += 60_001;
  assert.deepEqual(await probe(id), {
    data: proof,
    browser: "public, max-age=539",
    cdn: "public, s-maxage=539",
  });
  now += 59_998;
  assert.equal((await probe(id)).browser, "public, max-age=480");
  assert.equal(fetch.mock.callCount(), 1);
  // A failed refresh drops the expired positive immediately. The next user
  // can retry once the publisher recovers.
  now++;
  accessible = false;
  assert.deepEqual(await probe(id), {
    data: unavailable,
    browser: "no-store",
    cdn: "no-store",
  });
  assert.equal(fetch.mock.callCount(), 2);
  now += 200;
  accessible = true;
  assert.deepEqual(await probe(id), initial);
  assert.equal(fetch.mock.callCount(), 3);
});

test("a proof is scoped to the edition, origin, language, chapter, format and enabled providers", async (t) => {
  const id = "wikisource:fr:51902";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const fetch = t.mock.method(globalThis, "fetch", async () => page());
  const prefs = { language: "fr", exclude: "gutenberg,archive" };
  assert.deepEqual((await probe(id, prefs)).data, proof);
  assert.deepEqual(
    (await probe(id, { ...prefs, exclude: "archive,gutenberg,archive" })).data,
    proof,
  );
  assert.deepEqual(
    (await probe(id, prefs, { signal: AbortSignal.abort() })).data,
    unavailable,
  );
  assert.deepEqual(
    (await probe(id, { ...prefs, exclude: "wikisource" })).data,
    unavailable,
  );
  assert.equal(fetch.mock.callCount(), 1);
  for (const [key, options, request] of [
    ["wikisource:fr:51903", prefs],
    [id, prefs, { origin: "https://other.test" }],
    [id, { ...prefs, language: "en" }],
    [id, { ...prefs, chapter: "Sample" }],
    [id, { ...prefs, format: "text" }],
    [id, { ...prefs, exclude: "archive" }],
  ]) {
    now += 200;
    assert.deepEqual((await probe(key, options, request)).data, proof);
  }
  assert.equal(fetch.mock.callCount(), 7);
});

test("a late success after all callers abandon the request cannot prime the cache", async (t) => {
  const id = "wikisource:ar:51904";
  const first = Promise.withResolvers(),
    started = Promise.withResolvers();
  let retry = false;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    if (retry) return new Response(null, { status: 404 });
    started.resolve();
    return first.promise;
  });
  const controller = new AbortController();
  const original = probe(id, {}, { signal: controller.signal });
  await started.promise;
  controller.abort();
  assert.deepEqual((await original).data, unavailable);
  first.resolve(page());
  await nextTurn();
  retry = true;
  assert.deepEqual((await probe(id)).data, unavailable);
  assert.equal(fetch.mock.callCount(), 2);
});

test("the warm proof cache evicts the least recently used edition before it exceeds its bound", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const pdf = readFileSync("tests/fixtures/reader.pdf");
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(pdf),
  );
  // A fixed local fixture plus independent deployment origins creates many
  // valid scopes without loading hundreds of books or calling a live source.
  const request = (number) => {
    now += 200;
    return probe(
      "storybooks:ar-0001",
      {},
      { origin: `https://site${number}.test` },
    );
  };
  for (let i = 0; i < 512; i++)
    assert.equal((await request(i)).data.format, "pdf");
  await request(0);
  assert.equal(fetch.mock.callCount(), 512);
  await request(512);
  await request(0);
  assert.equal(fetch.mock.callCount(), 513);
  await request(1);
  assert.equal(fetch.mock.callCount(), 514);
});
