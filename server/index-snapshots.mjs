import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { collectionSources } from "../shared/collections.mjs";
import { standardRecord } from "../shared/edition-lookup.mjs";
import { collectionBook } from "./collections.mjs";
import { gutenbergBooks } from "./gutenberg.mjs";
import { openAccessBooks } from "./openaccess-catalog.mjs";
import { openitiBook } from "./openiti.mjs";

export { gutenbergBooks, openAccessBooks };

const decompress = promisify(gunzip);
async function bundled(name) {
  const bytes = await readFile(`server/data/${name}.json.gz`);
  return JSON.parse(await decompress(bytes));
}

// Build from the shipped metadata only, even on Netlify. Read one collection
// at a time and reuse the exact public cards emitted by the source adapters.
export async function* snapshotBooks() {
  for (const { files, ...book } of (await bundled("community")).records) {
    yield { book };
  }
  for (const source of collectionSources) {
    for (const row of (await bundled(source + ".collection")).rows) {
      yield { book: collectionBook(source, row) };
    }
  }
  for (const [path, title, author] of (await bundled("standardebooks")).rows) {
    yield { book: standardRecord({ path, title, author }) };
  }
  {
    const { records, revision } = await bundled("openiti");
    for (const record of records) {
      yield {
        book: openitiBook(record, revision),
        extra: [record.titleLatin, record.authorLatin]
          .filter(Boolean)
          .join(" "),
      };
    }
  }
  for (const { book } of (await bundled("gallica")).records) yield { book };
  yield* gutenbergBooks(await bundled("gutenberg"));
  yield* openAccessBooks(await bundled("openaccess"));
}
