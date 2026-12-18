import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { readReferenceIndex, resolveLegacyQuery } from "../server/annas.mjs";

const id = "8336332bf5877e3adbfb60ac70720cd5";
const script = fileURLToPath(
  new URL("../scripts/import-anna-metadata.mjs", import.meta.url),
);

test("old bookmarks resolve locally to the title only", () => {
  for (const query of [
    id,
    "annas:" + id,
    id.toUpperCase(),
    "https://fr.annas-archive.gl/md5/" + id + "/?session=private#foo",
    "https://annas-archive.gd/md5/" + id,
  ])
    assert.equal(resolveLegacyQuery(query), "Against intellectual monopoly");
  for (const query of [
    "  Haruki Murakami  ",
    "Émile Zola",
    "الأيام",
    "1984",
    "",
  ])
    assert.equal(resolveLegacyQuery(query), query);
  const titles = Object.values(readReferenceIndex());
  assert.ok(titles.length > 0);
  for (const title of titles) {
    assert.equal(typeof title, "string");
    assert.doesNotMatch(title, /https?:|[0-9a-f]{32}|annas-archive\./i);
  }
});

test("unknown and malformed identifiers cannot leak into external catalogue searches", () => {
  for (const query of [
    "0".repeat(32),
    id.slice(1),
    id + "0",
    "annas:missing",
    "annas:" + id + "?token=foo",
    "https://annas-archive.gl.evil.test/md5/" + id,
    "https://user:private@annas-archive.gd/md5/" + id,
    "https://annas-archive.pk:8443/md5/" + id,
    "https://annas-archive.gl/md5/" + id + "/../x",
    "https://annas-archive.gd/slow_download/" + id + "/0/2",
    "https://annas-archive.org/md5/invalid",
    "http://annas-archive.gd/md5/" + id,
  ])
    assert.equal(resolveLegacyQuery(query), null, query);
});

async function sandbox(t) {
  const cwd = await mkdtemp(join(tmpdir(), "mlibrary-references-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const dir = join(cwd, "server/data");
  await mkdir(dir, { recursive: true });
  const output = join(dir, "annas.json.gz");
  const run = async (name, bytes, ...args) => {
    await writeFile(join(cwd, name), bytes);
    return spawnSync(process.execPath, [script, name, ...args], {
      cwd,
      encoding: "utf8",
      timeout: 15_000,
    });
  };
  return { dir, output, run };
}

test("compressed JSONL keeps one clean title per consistent identifier and discards other fields", async (t) => {
  const { run, output } = await sandbox(t);
  const other = "a".repeat(32);
  const rows = [
    {
      _id: "md5:" + id,
      _source: {
        md5: id.toUpperCase(),
        file_unified_data: {
          title_best: "<em>Émile</em>  &amp;  Émilie",
          cover_url_best: "https://example.org/private",
          description: "private",
          md5: id,
        },
      },
    },
    { id, title: "Émile & Émilie" },
    { _id: other, _source: { md5: id, title: "Contradiction" } },
    {
      _id: other,
      _source: { file_unified_data: { md5: id, title_best: "Mismatch" } },
    },
    { md5: other, title: "https://example.org/private" },
    { md5: other, title: "Book " + id },
    {
      md5: other,
      title: "الأيام",
      sourceUrl: "https://example.org/raw",
      token: "secret",
    },
    { id: "broken", title: "Invalid ID" },
  ];
  const result = await run(
    "rows.jsonl.gz",
    gzipSync(rows.map((row) => JSON.stringify(row)).join("\r\n")),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    imported: 2,
    rejected: 5,
    duplicates: 1,
    indexed: 2,
  });
  assert.deepEqual(JSON.parse(gunzipSync(await readFile(output))), {
    [id]: "Émile & Émilie",
    [other]: "الأيام",
  });
});

test("a failed or oversized JSONL stream leaves the existing index intact", async (t) => {
  const { dir, output, run } = await sandbox(t);
  const initial = await run(
    "seed.json",
    JSON.stringify({ md5: id, title: "An existing title" }),
  );
  assert.equal(initial.status, 0, initial.stderr);
  const original = await readFile(output);
  const next = JSON.stringify({ md5: "b".repeat(32), title: "A new title" });
  for (const bytes of [
    gzipSync(next + "\n{"),
    gzipSync(next).subarray(0, -4),
    gzipSync(" ".repeat(4 * 1024 * 1024 + 1)),
  ]) {
    const result = await run("input.jsonl.gz", bytes);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(await readFile(output), original);
    assert.deepEqual(await readdir(dir), ["annas.json.gz"]);
  }
  const limited = await run(
    "batch.jsonl.gz",
    gzipSync(
      next +
        "\n" +
        JSON.stringify({ md5: "c".repeat(32), title: "Past limit" }),
    ),
    "--limit=1",
  );
  assert.equal(limited.status, 0, limited.stderr);
  assert.deepEqual(JSON.parse(gunzipSync(await readFile(output))), {
    [id]: "An existing title",
    ["b".repeat(32)]: "A new title",
  });
});
