import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundled = await build({
  entryPoints: ["src/lib/source-view.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  plugins: [
    {
      name: "vite-asset-urls",
      setup(build) {
        build.onResolve({ filter: /\?url$/ }, (args) => ({
          path: args.path,
          namespace: "asset-url",
        }));
        build.onLoad({ filter: /.*/, namespace: "asset-url" }, () => ({
          contents: 'export default "test-asset";',
          loader: "js",
        }));
      },
    },
  ],
});
const { trustedSourceUrl } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);
test("retired publisher links in old shelves cannot open a browser or downloader", () => {
  for (const host of [
    "annas-archive.gl",
    "fr.annas-archive.gd",
    "annas-archive.pk",
    "libgen.la",
    "libgen.gl",
    "library.memoryoftheworld.org",
    "open-slum.org",
  ]) {
    assert.equal(
      trustedSourceUrl(`https://${host}/slow_download/example/0/0`),
      null,
    );
  }
});
test("source browsing permits publisher HTTPS links and the OpenITI attribution path only", () => {
  for (const url of [
    "https://www.qdl.qa/en",
    "https://www.safahat.org/books/123/",
    "https://github.com/OpenITI/RELEASE/blob/abc/test",
    "https://openiti.org/",
    "https://standardebooks.org/ebooks",
  ])
    assert.equal(trustedSourceUrl(url), url);
  for (const url of [
    "https://github.com/someone-else/RELEASE/blob/abc/test",
    "https://www.qdl.qa.evil.test/en",
    "http://openlibrary.org/works/OL123W",
    "https://name:pass@openlibrary.org/works/OL123W",
    "https://openlibrary.org:8443/",
  ])
    assert.equal(trustedSourceUrl(url), null);
});
