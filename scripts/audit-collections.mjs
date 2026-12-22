import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";
import handler from "../server/api.mjs";
import { collectionIndex } from "../server/collections.mjs";
import { collectionSources } from "../shared/collections.mjs";

// Opt-in network smoke test. Exercise the exact search, content and file endpoints
// used on Android. A deployment base can be supplied to test a remote build.
const examples = {
  aco: "nyu_aco000123",
  bibebook: "prevost_abbe_-_manon_lescaut",
  commons: "145368767",
  storybooks: "ar-0087",
  worldbank: /Economics of Water Scarcity/i,
  beq: "pdf-Gaspe-Canadiens",
  bnr: "1505",
  openstax: "psychology-2e",
  thoth: /A Climate Agenda/i,
  wellcome: "b21417167",
  hindawi: "86869064",
  opentextbooks: "7",
  sherlock: "advs",
  loyalbooks: "the-picture-of-dorian-gray-by-oscar-wilde",
  exclassics: "landb-landbintro",
  efele: "000394",
  elg: "392",
  openedition: "oep-1645",
  wsexport: "ar-162759",
};

const remote = process.env.AUDIT_BASE;
const save = process.env.AUDIT_SAVE === "1";
const block = 1048576;
async function api(endpoint, params) {
  const url = new URL(
    "/api/" + endpoint + "?" + new URLSearchParams(params),
    remote || "https://mlibrary.test",
  );
  const result = remote
    ? await fetch(url, { signal: AbortSignal.timeout(45000) })
    : await handler(new Request(url));
  if (!result.ok)
    throw Error(
      endpoint +
        " " +
        result.status +
        " " +
        (await result.text()).slice(0, 140),
    );
  return result; // caller checks range length and file signature
}

async function verify(source) {
  const example = examples[source];
  const { entries, byId } = collectionIndex(source);
  const sample =
    typeof example === "string"
      ? byId.get(example)
      : entries.find((e) => example.test(e.row.title))?.row;
  assert(sample, "Missing sample for " + source);
  const q = sample.title.slice(0, 155);
  const { books } = await (
    await api("search", {
      source,
      q,
      language: sample.language,
      page: 1,
      lane: "indexed",
    })
  ).json();
  const book = books
    .flatMap((b) => [b, ...(b.alternatives || [])])
    .find((b) => b.id === source + ":" + sample.key);
  assert(book, "Missing search result");
  const info = await (
    await api("content", {
      id: book.id,
      format: "auto",
      language: book.language,
    })
  ).json();
  assert.equal(info.type, "remote");
  assert.equal(info.file.source, source);
  assert.equal(info.file.id, sample.key);
  async function part(start, end) {
    const response = await api("file", { ...info.file, start, end });
    const size = Number(response.headers.get("X-Book-Length"));
    const bytes = Buffer.from(await response.arrayBuffer());
    assert(size > 0 && bytes.length === Math.min(end + 1, size) - start);
    return { bytes, size };
  }
  const { bytes, size } = await part(0, block - 1);
  assert.equal(
    bytes.toString("latin1", 0, info.format === "pdf" ? 5 : 4),
    info.format === "pdf" ? "%PDF-" : "PK\x03\x04",
  );
  const chunks = [bytes];
  if (save) {
    for (let i = block; i < size; i += block) {
      const chunk = await part(i, Math.min(i + block, size) - 1);
      assert.equal(chunk.size, size);
      chunks.push(chunk.bytes);
    }
    await mkdir("artifacts/collections", { recursive: true });
    const file = Buffer.concat(chunks);
    assert.equal(file.length, size);
    await writeFile(
      "artifacts/collections/" + source + "." + info.format,
      file,
    );
    await writeFile(
      "artifacts/collections/" + source + ".json",
      JSON.stringify({ book, info }),
    );
  } else if (bytes.length < size) {
    assert.equal((await part(size - 96, size - 1)).size, size);
  }
  console.log(
    "OK",
    source,
    info.format,
    size,
    save ? "complete" : "sampled",
    book.id,
  );
}

const selected = process.argv.slice(2);
const queue = selected.length ? selected : [...collectionSources];
async function worker() {
  while (queue.length) {
    const source = queue.shift();
    try {
      await verify(source);
    } catch (error) {
      console.error("FAILED", source, error.message);
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
