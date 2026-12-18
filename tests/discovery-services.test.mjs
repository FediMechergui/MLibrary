import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const bundled = await build({
  entryPoints: ["src/lib/reader-collection.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { combinePassages, markFragments } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);
test("multi-page quotes retain distinct chapter/page anchors and deduplicate repeats", () => {
  const a = {
      text: "First",
      anchor: { type: "text", chapter: "one", page: 0, start: 0, end: 5 },
    },
    b = {
      text: "Second",
      anchor: { type: "text", chapter: "two", page: 0, start: 0, end: 6 },
    };
  const combined = combinePassages([a, b, a]);
  assert.equal(combined.fragments.length, 2);
  assert.match(combined.text, /First\n\n\[…\]\n\nSecond/);
  const marks = markFragments([{ ...combined, id: "mark-1", color: "sage" }]);
  assert.equal(marks[1].anchor.chapter, "two");
  assert.equal(marks[1].id, "mark-1");
  assert.throws(
    () => combinePassages([{ ...a, text: "x".repeat(20001) }]),
    /limit/,
  );
});
