import { collectionKey, collectionSources } from "../shared/collections.mjs";
import { allowedFile } from "../server/collection-files.mjs";
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";

const groups = {
  french: ["bibebook", "beq", "bnr", "efele", "elg"],
  academic: ["worldbank", "openstax", "thoth", "opentextbooks", "openedition"],
  world: ["aco", "commons", "storybooks", "wellcome", "hindawi", "wsexport"],
  classics: ["sherlock", "loyalbooks", "exclassics"],
};

function webUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && !url.port && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

async function save(source, records) {
  const rows = new Map();
  for (const row of records) {
    if (
      !collectionKey(source, row.key) ||
      !row.title?.trim() ||
      !Array.isArray(row.authors) ||
      !["en", "ar", "fr"].includes(row.language) ||
      !webUrl(row.sourceUrl) ||
      !Object.keys(row.files || {}).length ||
      Object.entries(row.files).some(
        ([k, v]) =>
          !["epub", "pdf"].includes(k) || !webUrl(v) || !allowedFile(source, v),
      )
    )
      throw Error("Invalid record: " + JSON.stringify(row).slice(0, 400));
    const previous = rows.get(row.key);
    if (
      previous &&
      (previous.title !== row.title || previous.language !== row.language)
    )
      throw Error("Conflicting key: " + row.key);
    rows.set(row.key, row);
  }
  if (!rows.size) throw Error("No records returned");
  const path = "server/data/" + source + ".collection.json.gz";
  const sorted = [...rows.values()].sort((a, b) =>
    a.key.localeCompare(b.key, "en"),
  );
  try {
    const data = JSON.parse(gunzipSync(await readFile(path)));
    if (JSON.stringify(data.rows) === JSON.stringify(sorted)) return rows.size;
    if (rows.size < data.rows.length * 0.8)
      throw Error("Incomplete refresh, retaining previous catalogue");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temp = path + "." + process.pid + ".tmp";
  try {
    await writeFile(
      temp,
      gzipSync(
        JSON.stringify({ updatedAt: new Date().toISOString(), rows: sorted }),
        { level: 9 },
      ),
    );
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
  return rows.size;
}

const selected = process.argv.slice(2);
const providers = collectionSources;
if (selected.some((name) => !providers.includes(name)))
  throw Error("Unknown provider");
for (const [group, ids] of Object.entries(groups)) {
  const targets = ids.filter((id) => !selected.length || selected.includes(id));
  if (!targets.length) continue;
  const { harvesters } = await import("./collections-" + group + ".mjs");
  for (const source of targets) {
    try {
      const count = await save(source, await harvesters[source]());
      console.log(source, count, "indexed editions");
    } catch (error) {
      console.error(source, error.message);
      process.exitCode = 1;
    }
  }
}
