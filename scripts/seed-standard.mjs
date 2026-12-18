import { readFile, writeFile, rename } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { standardRow } from "../server/standard-catalog.mjs";

const output = "server/data/standardebooks.json.gz";
const rows = new Map();
const headers = {
  "User-Agent": "MLibrary-catalog",
  Accept: "application/vnd.github+json",
};
// Optional Actions token for reading the public index. Never send it to publisher links or redirects.
if (process.env.GITHUB_TOKEN)
  headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
for (let page = 1; ; page++) {
  const response = await fetch(
    "https://api.github.com/orgs/standardebooks/repos?type=public&sort=created&direction=asc&per_page=100&page=" +
      page,
    {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok)
    throw Error("Standard Ebooks repository index returned " + response.status);
  const records = await response.json();
  if (!Array.isArray(records)) throw Error("Invalid edition page");
  for (const repository of records) {
    const row = standardRow(repository);
    if (row) rows.set(row[0], row);
  }
  if (records.length < 100) break;
}
let previous = [];
try {
  previous = JSON.parse(gunzipSync(await readFile(output))).rows;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (rows.size < Math.max(900, previous.length * 0.95))
  throw Error("Incomplete catalogue, retaining previous snapshot");
const next = [...rows.values()].reverse();
if (JSON.stringify(next) !== JSON.stringify(previous)) {
  await writeFile(
    output + ".tmp",
    gzipSync(
      JSON.stringify({ updatedAt: new Date().toISOString(), rows: next }),
    ),
  );
  await rename(output + ".tmp", output);
}
console.log("Standard Ebooks editions indexed", rows.size);
