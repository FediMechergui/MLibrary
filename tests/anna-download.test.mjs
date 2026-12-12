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
const { annaSlowLinks } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);
const id = "8336332bf5877e3adbfb60ac70720cd5";

test("Anna book and existing slow links use only HTTPS free servers and retain the book identifier", () => {
  for (const path of [`/md5/${id}`, `/slow_download/${id}/1/8/`]) {
    const links = annaSlowLinks(
      `https://fr.annas-archive.gl${path}?token=private`,
    );
    assert.deepEqual(links, {
      primary: `https://fr.annas-archive.gl/slow_download/${id}/0/0`,
      alternate: `https://fr.annas-archive.gl/slow_download/${id}/0/2`,
      book: `https://fr.annas-archive.gl/md5/${id}`,
    });
  }
});
test("Anna actions reject unrelated hosts, credentials, malformed IDs and fast APIs", () => {
  for (const url of [
    `https://annas-archive.gd.evil.test/md5/${id}`,
    `http://annas-archive.gd/md5/${id}`,
    `https://user:password@annas-archive.gd/md5/${id}`,
    `https://annas-archive.gd:8443/md5/${id}`,
    "https://annas-archive.gd/md5/../../private",
    "https://annas-archive.gd/dyn/api/fast_download.json",
    "https://annas-archive.gd/search?q=book",
  ])
    assert.equal(annaSlowLinks(url), null, url);
});
