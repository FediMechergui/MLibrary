import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Give each WebView an independent module scope and share only its native disk.
const bundle = await build({
  entryPoints: ["src/lib/device-library.ts"],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  external: ["@capacitor/core"],
});
const load = new Function(
  "module",
  "require",
  "window",
  "localStorage",
  "indexedDB",
  bundle.outputFiles[0].text,
);
const state = () => ({
  version: 1,
  language: "en",
  shelf: {
    one: {
      book: { id: "one" },
      offline: true,
      bookmarks: [],
      progress: { position: 4 },
    },
    two: { book: { id: "two" }, offline: true, bookmarks: [] },
  },
  marks: { first: { id: "first", text: "A saved quotation" } },
});
function disk(initial) {
  let revision = initial ? 1 : 0,
    data = initial;
  return {
    batches: [],
    async read() {
      return { revision, json: JSON.stringify(data) };
    },
    async write(batch) {
      this.batches.push(batch);
      await this.beforeCommit?.();
      if (batch.revision !== revision) throw Error("Stale writer");
      const next = JSON.parse(batch.state);
      for (const section of ["shelf", "marks"])
        next[section] = { ...data?.[section] };
      for (const { section, id, value } of batch.changes) {
        if (value === undefined) delete next[section][id];
        else next[section][id] = JSON.parse(value);
      }
      data = next;
      revision++;
    },
  };
}
function webview(db, { legacy, quota = false, indexedDB } = {}) {
  const module = {},
    errors = [],
    mirrors = [];
  load(
    module,
    (name) => {
      assert.equal(name, "@capacitor/core");
      return {
        Capacitor: {
          getPlatform: () => "android",
          isPluginAvailable: () => true,
        },
        registerPlugin: (name) => {
          assert.equal(name, "LibraryState");
          return db;
        },
      };
    },
    { dispatchEvent: (event) => errors.push(event.type) },
    {
      getItem: () => legacy ?? null,
      setItem: (key, value) => {
        if (quota) throw new DOMException("Full", "QuotaExceededError");
        mirrors.push(JSON.parse(value));
      },
    },
    indexedDB,
  );
  return { ...module.exports, errors, mirrors };
}

test("the initial Android migration saves newer checkpoints and quotes despite a full WebView quota", async () => {
  const db = disk();
  const original = state();
  const checkpoint = {
    id: "one",
    at: 42,
    progress: { position: 159, updatedAt: 42 },
    bookmarks: [{ id: "page", position: 159 }],
  };
  function request(result) {
    const req = { result };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  const indexedDB = {
    open: () =>
      request({
        transaction: () => ({
          objectStore: () => ({ getAll: () => request([checkpoint]) }),
        }),
      }),
  };
  const app = webview(db, {
    legacy: JSON.stringify(original),
    quota: true,
    indexedDB,
  });
  await app.openLibrary();
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].revision, 0);
  const restored = app.savedLibrary();
  assert.deepEqual(restored.shelf.one.progress, checkpoint.progress);
  assert.deepEqual(restored.shelf.one.bookmarks, checkpoint.bookmarks);
  assert.deepEqual(restored.marks, original.marks);
  const next = { ...restored, language: "ar" };
  app.persistLibrary(next);
  assert.equal(await app.librarySaved(), true);
  assert.deepEqual(app.errors, []);
  assert.deepEqual(app.mirrors, []);

  const restarted = webview(db, { legacy: JSON.stringify(original) });
  await restarted.openLibrary();
  assert.deepEqual(restarted.savedLibrary(), next);
  assert.deepEqual(restarted.mirrors, [next]);
  assert.equal(db.batches.length, 2);
});

test("rapid edits coalesce behind a pending save and the confirmation waits for the final deletion", async () => {
  const db = disk(state());
  const app = webview(db);
  await app.openLibrary();
  const before = app.savedLibrary();
  const first = Promise.withResolvers(),
    second = Promise.withResolvers(),
    started = Promise.withResolvers();
  db.beforeCommit = () => {
    if (db.batches.length === 1) return first.promise;
    started.resolve();
    return second.promise;
  };
  const moved = {
    ...before,
    shelf: {
      ...before.shelf,
      one: { ...before.shelf.one, progress: { position: 159 } },
    },
  };
  app.persistLibrary(moved);
  let confirmed = false;
  const confirmation = app.librarySaved().then((ok) => (confirmed = ok));
  const annotated = {
    ...moved,
    marks: { ...moved.marks, note: { text: "New" } },
  };
  app.persistLibrary(annotated);
  const last = { ...annotated, marks: { note: annotated.marks.note } };
  app.persistLibrary(last);
  assert.equal(db.batches.length, 1);
  assert.equal(app.savedLibrary(), before);
  first.resolve();
  await started.promise;
  assert.equal(confirmed, false);
  assert.equal(app.savedLibrary(), moved);
  second.resolve();
  assert.equal(await confirmation, true);
  assert.deepEqual(
    db.batches.map((b) => b.revision),
    [1, 2],
  );
  assert.deepEqual(
    db.batches.map((b) => b.changes),
    [
      [{ section: "shelf", id: "one", value: JSON.stringify(moved.shelf.one) }],
      [
        { section: "marks", id: "first" },
        {
          section: "marks",
          id: "note",
          value: JSON.stringify(last.marks.note),
        },
      ],
    ],
  );
  const restarted = webview(db);
  await restarted.openLibrary();
  assert.deepEqual(restarted.savedLibrary(), last);
});

test("a failed transaction leaves the prior snapshot intact and the next save retries all unsaved changes", async () => {
  const db = disk(state());
  const app = webview(db);
  await app.openLibrary();
  const before = app.savedLibrary();
  const edited = {
    ...before,
    shelf: { one: before.shelf.one },
    marks: { quote: { text: "Keep this" } },
  };
  db.beforeCommit = () => {
    throw Error("Disk full");
  };
  app.persistLibrary(edited);
  assert.equal(await app.librarySaved(), false);
  assert.deepEqual(app.errors, ["mlibrary-storage-error"]);
  assert.equal(app.savedLibrary(), before);
  assert.deepEqual(app.mirrors, [before]);
  db.beforeCommit = undefined;
  const next = { ...edited, language: "fr" };
  app.persistLibrary(next);
  assert.equal(await app.librarySaved(), true);
  assert.deepEqual(
    db.batches.map((b) => b.revision),
    [1, 1],
  );
  const restarted = webview(db);
  await restarted.openLibrary();
  assert.deepEqual(restarted.savedLibrary(), next);
});

test("a stale WebView cannot overwrite the newer native revision or mirror", async () => {
  const db = disk(state());
  const stale = webview(db),
    current = webview(db);
  await Promise.all([stale.openLibrary(), current.openLibrary()]);
  const next = { ...current.savedLibrary(), marks: {} };
  current.persistLibrary(next);
  assert.equal(await current.librarySaved(), true);
  stale.persistLibrary({ ...stale.savedLibrary(), language: "fr" });
  assert.equal(await stale.librarySaved(), false);
  assert.equal(stale.mirrors.length, 1);
  const restarted = webview(db);
  await restarted.openLibrary();
  assert.deepEqual(restarted.savedLibrary(), next);
});

test("unreadable native records never fall back to a stale WebView copy or write defaults", async () => {
  for (const read of [
    async () => {
      throw Error("Cannot read library");
    },
    async () => ({ revision: 12 }),
    async () => ({ revision: 12, json: "{" }),
    async () => ({}),
    async () => ({ revision: 12, json: '{"version":1,"shelf":[],"marks":{}}' }),
    async () => ({ revision: 12, json: '{"version":1,"shelf":{},"marks":[]}' }),
    async () => ({ revision: 12, json: '{"version":1}' }),
    async () => ({ revision: 12, json: '{"version":2,"shelf":{}}' }),
  ]) {
    const db = disk();
    db.read = read;
    const app = webview(db, { legacy: JSON.stringify(state()) });
    await assert.rejects(app.openLibrary());
    assert.deepEqual(db.batches, []);
    assert.deepEqual(app.mirrors, []);
    assert.equal(app.savedLibrary(), undefined);
  }
});

test("malformed legacy JSON cannot become a blank first Android snapshot", async () => {
  const db = disk();
  const app = webview(db, { legacy: '{"version":1,' });
  await assert.rejects(app.openLibrary());
  assert.deepEqual(db.batches, []);
  assert.deepEqual(app.mirrors, []);
});

test("a failed first migration can retry from the original shelf after restart", async () => {
  const db = disk();
  const legacy = JSON.stringify(state());
  const app = webview(db, { legacy });
  db.beforeCommit = () => {
    throw Error("Disk full");
  };
  await assert.rejects(app.openLibrary(), /Disk full/);
  assert.equal(app.savedLibrary(), undefined);
  assert.deepEqual(app.mirrors, []);
  db.beforeCommit = undefined;
  await webview(db, { legacy }).openLibrary();
  assert.deepEqual(
    db.batches.map((b) => b.revision),
    [0, 0],
  );
  const restarted = webview(db);
  await restarted.openLibrary();
  assert.deepEqual(restarted.savedLibrary(), state());
});
