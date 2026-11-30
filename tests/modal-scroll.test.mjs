import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const compiled = await build({
  entryPoints: ["src/lib/modal-scroll.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { lockModalScroll } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);
test("overlapping dialogs restore scrolling after either cleanup order, with idempotent release", () => {
  globalThis.document = { body: { style: { overflow: "auto" } } };
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const releases = [lockModalScroll(), lockModalScroll()];
    assert.equal(document.body.style.overflow, "hidden");
    releases[order[0]]();
    releases[order[0]]();
    assert.equal(document.body.style.overflow, "hidden");
    releases[order[1]]();
    assert.equal(document.body.style.overflow, "auto");
  }
  delete globalThis.document;
});
