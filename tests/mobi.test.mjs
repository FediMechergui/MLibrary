import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mobiFixture } from "./helpers/mobi.mjs";

const compiled = await build({
  entryPoints: ["src/lib/mobi-header.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { mobiVersion, withOptionalMetadata } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);
const buffer = (value) =>
  value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);

test("MOBI validates the Palm directory, declared length and protection before parsing", () => {
  assert.equal(mobiVersion(buffer(mobiFixture())), 6);
  assert.throws(
    () => mobiVersion(buffer(mobiFixture({ encrypted: true }))),
    /MOBI_DRM/,
  );
  const invalid = mobiFixture();
  invalid.writeUInt32BE(invalid.length + 1, 86);
  assert.throws(() => mobiVersion(buffer(invalid)), /records/);
  const huge = mobiFixture();
  huge.writeUInt32BE(200 * 1024 * 1024, huge.readUInt32BE(78) + 4);
  assert.throws(() => mobiVersion(buffer(huge)), /text length/);
  assert.throws(
    () => mobiVersion(buffer(Buffer.from("<html>Not a MOBI</html>"))),
    /Invalid/,
  );
});

test("MOBI optional metadata normalization preserves every text and image byte", () => {
  const original = mobiFixture({ exth: false });
  const normalized = Buffer.from(withOptionalMetadata(buffer(original)));
  assert.equal(mobiVersion(buffer(normalized)), 6);
  assert.equal(normalized.length, original.length + 12);
  assert.deepEqual(
    normalized.subarray(normalized.readUInt32BE(86)),
    original.subarray(original.readUInt32BE(86)),
  );
});

test("hybrid MOBI checks the embedded KF8 header and its DRM flag", () => {
  const base = mobiFixture();
  const first = base.readUInt32BE(78);
  const third = base.readUInt32BE(94);
  const extra = first + 16 + base.readUInt32BE(first + 20);
  // Reuse the original fixture's last record for a KF8 header and trailing text.
  const hybrid = Buffer.concat([base.subarray(0, third), base.subarray(first)]);
  // A fourth record follows the KF8 header. Rebuild the Palm directory with room.
  const shifted = Buffer.concat([
    hybrid.subarray(0, first),
    Buffer.alloc(8),
    hybrid.subarray(first),
  ]);
  shifted.writeUInt16BE(4, 76);
  for (let i = 0; i < 3; i++)
    shifted.writeUInt32BE(base.readUInt32BE(78 + i * 8) + 8, 78 + i * 8);
  const kf8 = third + 8;
  shifted.writeUInt32BE(kf8 + base.readUInt32BE(86) - first, 102);
  shifted.writeUInt32BE(121, extra + 8 + 12);
  shifted.writeUInt32BE(2, extra + 8 + 20);
  shifted.writeUInt32BE(8, kf8 + 36);
  // The synthetic header deliberately lacks mandatory KF8 fields.
  assert.throws(() => mobiVersion(buffer(shifted)), /KF8 header/);
  shifted.writeUInt16BE(2, kf8 + 12);
  assert.throws(() => mobiVersion(buffer(shifted)), /MOBI_DRM/);
});

for (const length of [116, 136, 208, 228])
  for (const exth of [false, true])
    test(`legacy ${length}-byte header with EXTH=${exth} preserves title and records`, () => {
      const original = mobiFixture({ headerLength: length, exth });
      assert.equal(mobiVersion(buffer(original)), 6);
      const normalized = Buffer.from(withOptionalMetadata(buffer(original)));
      assert.equal(mobiVersion(buffer(normalized)), 6);
      const first = normalized.readUInt32BE(78);
      assert.equal(normalized.readUInt32BE(first + 20), 232);
      assert.equal(normalized.readUInt32BE(first + 244), 0xffffffff);
      const title = first + normalized.readUInt32BE(first + 84);
      assert.equal(
        normalized
          .subarray(title, title + normalized.readUInt32BE(first + 88))
          .toString(),
        "MOBI reading test",
      );
      assert.deepEqual(
        normalized.subarray(normalized.readUInt32BE(86)),
        original.subarray(original.readUInt32BE(86)),
      );
    });

test("empty terminal resource record is valid but a backwards offset is not", () => {
  const data = mobiFixture();
  data.writeUInt32BE(data.length, 94);
  assert.equal(mobiVersion(buffer(data)), 6);
  data.writeUInt32BE(data.readUInt32BE(78) - 1, 94);
  assert.throws(() => mobiVersion(buffer(data)), /records/);
});
