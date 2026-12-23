// Opt-in build-time metadata sync. Only public publisher records leave the build
// machine. A user's search text and pasted references never go to this service.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";

const { rows } = JSON.parse(
  gunzipSync(readFileSync("server/data/standardebooks.json.gz")),
);
const filename = "shared/edition-references.json";
const aliases = JSON.parse(readFileSync(filename, "utf8"));
const classics = [
  "pride-and-prejudice",
  "alices-adventures-in-wonderland",
  "dracula",
  "frankenstein",
  "moby-dick",
  "little-women",
  "the-picture-of-dorian-gray",
  "emma",
  "sense-and-sensibility",
  "persuasion",
  "wuthering-heights",
  "great-expectations",
  "a-tale-of-two-cities",
  "the-time-machine",
  "the-war-of-the-worlds",
  "the-call-of-the-wild",
  "the-adventures-of-sherlock-holmes",
  "the-wonderful-wizard-of-oz",
  "the-jungle-book",
  "the-secret-garden",
  "the-adventures-of-tom-sawyer",
  "treasure-island",
  "the-scarlet-letter",
  "the-great-gatsby",
  "the-age-of-innocence",
  "the-yellow-wallpaper",
];
const wanted = new Set(
  process.argv.length > 2 ? process.argv.slice(2) : classics,
);
const norm = (value) =>
  String(value || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const owner = new Map(
  aliases.flatMap(([path, , , ids]) => ids.map((id) => [id, path])),
);
let success = 0;
for (const [path, title, author] of rows) {
  if (!wanted.has(path) && !wanted.has(path.split("/")[1])) continue;
  const params = new URLSearchParams({
    title,
    author: author.split(" ").at(-1),
    publisher: "Standard Ebooks",
    limit: "40",
  });
  await delay(1100);
  try {
    const response = await fetch(
      "https://anna.fruitice.fr/v1/search/text?" + params,
      {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      },
    );
    if (response.status === 429) {
      console.warn("Rate limited, stopping.");
      break;
    }
    if (
      !response.ok ||
      !response.headers.get("content-type")?.includes("application/json")
    )
      throw Error("Metadata unavailable " + response.status);
    let body = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      body += decoder.decode(chunk, { stream: true });
      if (body.length > 1500000) throw Error("Metadata response too large");
    }
    const { results } = JSON.parse(body + decoder.decode());
    const ids = new Set(aliases.find((row) => row[0] === path)?.[3]);
    for (const r of results) {
      const id = /^md5:([a-f0-9]{32})$/.exec(r.id)?.[1];
      if (
        !id ||
        r.publisher !== "Standard Ebooks" ||
        norm(r.title) !== norm(title) ||
        ![
          norm(r.author),
          norm(String(r.author).split(",").reverse().join(" ")),
        ].includes(norm(author)) ||
        (r.languages?.length && !r.languages.includes("en"))
      )
        continue;
      if (owner.has(id) && owner.get(id) !== path)
        throw Error("Conflicting edition");
      ids.add(id);
      owner.set(id, path);
    }
    if (ids.size) {
      const at = aliases.findIndex((row) => row[0] === path);
      aliases[at < 0 ? aliases.length : at] = [
        path,
        title,
        author,
        [...ids].sort(),
      ];
      success++;
    }
    console.log(path, ids.size);
  } catch (error) {
    console.warn(path, error.message);
  }
}
if (!success) throw Error("No matching public publisher records");
aliases.sort(([a], [b]) => a.localeCompare(b, "en"));
writeFileSync(filename, JSON.stringify(aliases, null, 2) + "\n");
console.log(aliases.length, "publisher editions,", owner.size, "references");
