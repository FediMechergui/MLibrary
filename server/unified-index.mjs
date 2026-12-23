import { existsSync } from "node:fs";
import { gunzipSync, inflateRawSync } from "node:zlib";
import {
  blockSize,
  createTables,
  expression,
  languages,
  normalize,
  schema,
} from "./search-schema.mjs";
import { store } from "./storage.mjs";
import { decodeLiveSnapshot, LIVE_INDEX_KEY } from "./live-index-sync.mjs";

const path = "server/generated/search.sqlite";
let opening;
const groups = ["live", "gutenberg", "openaccess"];
const allowed = { gutenberg: ["gutenberg"], openaccess: ["doab", "oapen"] };

export function decodeDelta(bytes, group, version) {
  const delta = JSON.parse(
    gunzipSync(bytes, { maxOutputLength: 12 * 1024 * 1024 }),
  );
  if (
    delta.version !== version ||
    !Number.isFinite(Date.parse(delta.updatedAt)) ||
    !Array.isArray(delta.entries) ||
    !Array.isArray(delta.removed) ||
    delta.entries.length > 10000 ||
    delta.removed.length > 5000
  )
    throw Error("Incompatible search update");
  const ids = new Set();
  function accept(id) {
    if (
      typeof id !== "string" ||
      ids.has(id) ||
      !allowed[group].some((s) => id.startsWith(s + ":"))
    )
      throw Error("Invalid update identifier");
    ids.add(id);
  }
  for (const id of delta.removed) accept(id);
  for (const { book } of delta.entries) {
    accept(book.id);
    if (
      !allowed[group].includes(book.source) ||
      !book.id.startsWith(book.source + ":") ||
      !book.title ||
      !Array.isArray(book.authors) ||
      !Array.isArray(book.subjects)
    )
      throw Error("Invalid search update");
  }
  return delta;
}

// Each function instance uses a read-only on-disk base plus a small, transactional
// overlay. A deleted or replaced ID never leaks through the old term postings.
export function openIndex(DatabaseSync, filename = path) {
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const meta = JSON.parse(
      db.prepare("SELECT value FROM metadata").get().value,
    );
    if (meta.schema !== schema) throw Error("Unsupported catalogue version");
    db.exec("PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16384");
    const add = createTables(db, true);
    const hide = db.prepare("INSERT OR IGNORE INTO hidden(id) VALUES(?)");
    const payload = db.prepare("SELECT payload FROM blocks WHERE rowid=?");
    let updates = [],
      versions = {},
      counts = meta.counts;
    function replace(deltas) {
      const next = [],
        dates = {};
      db.exec("BEGIN");
      try {
        db.exec(
          "DELETE FROM changes; DELETE FROM hidden; INSERT INTO added(added) VALUES('delete-all')",
        );
        for (const [group, delta] of Object.entries(deltas)) {
          dates[group] = delta.updatedAt;
          for (const id of delta.removed) hide.run(id);
          for (const entry of delta.entries) {
            hide.run(entry.book.id);
            add(next.push(entry.book), entry);
          }
        }
        const updatedCounts = { ...meta.counts };
        for (const { source, n } of db
          .prepare(
            "SELECT source,count(*) AS n FROM editions WHERE id IN (SELECT id FROM hidden) GROUP BY source",
          )
          .all())
          updatedCounts[source] -= n;
        for (const book of next) updatedCounts[book.source]++;
        db.exec("COMMIT");
        updates = next;
        versions = dates;
        counts = updatedCounts;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    const status = () => ({
      engine: "fts5",
      revision: meta.revision,
      builtAt: meta.builtAt,
      counts,
      records: Object.values(counts).reduce((a, n) => a + n, 0),
      updates: versions,
    });
    function search({ q = "", language = "all", page = 1 }, selected) {
      const flags = language === "all" ? 7 : languages[language];
      const text = normalize(q);
      const match = expression(q);
      const stats = new Map(
        selected.map((source) => [
          source,
          { source, count: 0, hasMore: false, snapshot: meta.builtAt },
        ]),
      );
      const books = [];
      const result = () => ({
        books,
        sources: [...stats.values()],
        errors: [],
        index: meta.revision,
        updatedAt: new Date().toISOString(),
        hasMore: [...stats.values()].some((s) => s.hasMore),
      });
      if (!flags || !selected.length || (q && !match)) return result();
      const args = [];
      function candidates(overlay) {
        const terms = overlay ? "added" : "terms";
        const docs = overlay ? "changes" : "editions";
        let sql =
          "SELECT d.rowid AS pos,d.source," +
          (overlay ? 1 : 0) +
          " AS recent,d.priority,d.title FROM " +
          docs +
          " d ";
        if (match) sql += "JOIN " + terms + " ON " + terms + ".rowid=d.rowid ";
        sql +=
          "WHERE d.source IN (" +
          selected.map(() => "?").join(",") +
          ") AND (d.languages & ?)<>0 ";
        args.push(...selected, flags);
        if (match) {
          sql += "AND " + terms + " MATCH ? ";
          args.push(match);
        }
        if (!overlay && Object.keys(versions).length)
          sql += "AND d.id NOT IN (SELECT id FROM hidden) ";
        return sql;
      }
      const rows =
        candidates(false) +
        (updates.length ? " UNION ALL " + candidates(true) : "");
      const sort = text
        ? "(title=?) DESC, (instr(title,?)=1) DESC, (instr(title,?)>0) DESC,"
        : "";
      if (text) args.push(text, text, text);
      // Keep stable page boundaries for each provider. Even out-of-range
      // pages return the exact total without materializing every book.
      const sql =
        "WITH matches AS (" +
        rows +
        "), ranked AS (" +
        "SELECT source,pos,recent,COUNT(*) OVER(PARTITION BY source) AS n," +
        "row_number() OVER(PARTITION BY source ORDER BY " +
        sort +
        " priority,recent DESC,pos) AS ordinal FROM matches) " +
        "SELECT * FROM ranked WHERE ordinal=1 OR ordinal BETWEEN ? AND ? ORDER BY ordinal,source";
      const start = (page - 1) * 24;
      const blocks = new Map();
      for (const { pos, recent, source, n, ordinal } of db
        .prepare(sql)
        .all(...args, start + 1, start + 24)) {
        const info = stats.get(source);
        info.count = n;
        info.hasMore = start + 24 < n;
        if (ordinal <= start) continue;
        if (recent) {
          books.push(updates[pos - 1]);
          continue;
        }
        const block = 1 + Math.floor((pos - 1) / blockSize);
        if (!blocks.has(block))
          blocks.set(
            block,
            JSON.parse(
              inflateRawSync(payload.get(block).payload, {
                maxOutputLength: 8 * 1024 * 1024,
              }),
            ),
          );
        books.push(blocks.get(block)[(pos - 1) % blockSize]);
      }
      return result();
    }
    return { search, status, replace, meta, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}

async function connect() {
  if (!existsSync(path)) return;
  // Netlify may rewrite a dynamic node:sqlite import to the unrelated npm
  // package named sqlite. Ask the Node runtime for the built-in module directly.
  const DatabaseSync = process.getBuiltinModule?.("node:sqlite")?.DatabaseSync;
  if (!DatabaseSync) throw Error("SQLite is unavailable in Node "+process.version);
  return openIndex(DatabaseSync);
}
const current = {};
let refreshing,
  nextRefresh = 0;
async function refresh(index) {
  const storage = store();
  const next = { ...current };
  let changed = false;
  await Promise.all(
    groups.map(async (group) => {
      try {
        const key =
          group === "live"
            ? LIVE_INDEX_KEY
            : "catalog/unified/" + group + ".json.gz";
        const bytes = await storage.get(key, { type: "arrayBuffer" });
        if (!bytes) return;
        const delta =
          group === "live"
            ? decodeLiveSnapshot(bytes)
            : decodeDelta(bytes, group, index.meta.versions[group]);
        if (
          current[group] &&
          Date.parse(current[group].updatedAt) >= Date.parse(delta.updatedAt)
        )
          return;
        next[group] =
          group === "live"
            ? {
                updatedAt: delta.updatedAt,
                entries: delta.books.map((book) => ({ book })),
                removed: [],
              }
            : delta;
        changed = true;
      } catch {
        /* A slow or unavailable store leaves this segment at its last good revision. */
      }
    }),
  );
  if (changed) {
    index.replace(next);
    Object.assign(current, next);
  }
}

export async function unifiedIndex() {
  const index = await (opening ??= connect().catch((err) => {
    console.error("Search index unavailable:", err.message);
    return undefined;
  }));
  if (
    !index ||
    !(
      process.env.NETLIFY ||
      process.env.NETLIFY_BLOBS_CONTEXT ||
      globalThis.netlifyBlobsContext
    )
  )
    return index;
  if (Date.now() >= nextRefresh) {
    nextRefresh = Date.now() + 300000;
    refreshing ??= refresh(index)
      .catch((err) => console.error("Search update unavailable:", err.message))
      .finally(() => {
        refreshing = undefined;
      });
  }
  if (refreshing) {
    let timer;
    // Every cold instance already has the complete deployment snapshot.
    await Promise.race([
      refreshing,
      new Promise((resolve) => {
        timer = setTimeout(resolve, 250);
      }),
    ]);
    clearTimeout(timer);
  }
  return index;
}
