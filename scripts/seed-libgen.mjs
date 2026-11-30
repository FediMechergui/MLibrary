import { writeFile, rename } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { searchLibgen } from "../server/libgen.mjs";
const records = new Map();
for (const [q, language] of [
  ["Pride and Prejudice Austen", "en"],
  ["Madame Bovary Flaubert", "fr"],
  ["ألف ليلة وليلة", "ar"],
]) {
  const result = await searchLibgen({ q, language });
  for (const book of result.books) records.set(book.id, book);
}
if (!records.size)
  throw new Error("No LibGen metadata returned; previous sample retained");
const output = "server/data/libgen.json.gz";
await writeFile(
  `${output}.tmp`,
  gzipSync(
    JSON.stringify({
      updatedAt: new Date().toISOString(),
      coverage: "sample",
      records: [...records.values()],
    }),
  ),
);
await rename(`${output}.tmp`, output);
console.log(JSON.stringify({ source: "libgen", sample: records.size }));
