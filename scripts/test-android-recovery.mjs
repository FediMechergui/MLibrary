// Use a disposable emulator with no previous MLibrary installation. This test
// deliberately erases the *test WebView's* localStorage and IndexedDB.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import JSZip from "jszip";

const [flag, serial, previous, candidate] = process.argv.slice(2);
assert(
  flag === "--isolated" &&
    /^emulator-\d+$/.test(serial) &&
    previous &&
    candidate,
  "Usage: node scripts/test-android-recovery.mjs --isolated emulator-5554 old.apk new.apk",
);
await Promise.all([access(previous), access(candidate)]);
const app = "app.mlibrary.reader";
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const adb =
  process.env.ADB ||
  (sdk
    ? resolve(
        sdk,
        "platform-tools",
        process.platform === "win32" ? "adb.exe" : "adb",
      )
    : "adb");
const command = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], {
    encoding: "utf8",
    timeout: 120000,
  }).trim();
const shell = (...args) => command("shell", ...args);
assert.equal(
  shell("getprop", "ro.kernel.qemu") || shell("getprop", "ro.boot.qemu"),
  "1",
  "Only run on an Android emulator",
);
assert.equal(
  shell("pm", "list", "packages", "-u", app),
  "",
  "Use a fresh test emulator without an existing MLibrary installation",
);

let browser, port;
async function start() {
  shell("am", "start", "-W", "-n", app + "/.MainActivity");
  const pid = shell("pidof", app);
  assert.match(pid, /^\d+$/);
  port = command(
    "forward",
    "tcp:0",
    "localabstract:webview_devtools_remote_" + pid,
  );
  assert.match(port, /^\d+$/);
  for (let i = 0; i < 60; i++) {
    try {
      browser = await chromium.connectOverCDP(
        `ws://127.0.0.1:${port}/devtools/browser`,
        {
          timeout: 10000,
          noDefaults: true,
          isWebView: true,
        },
      );
      break;
    } catch (error) {
      if (i === 59) throw error;
      await sleep(300);
    }
  }
  const context = browser.contexts()[0];
  context.setDefaultTimeout(90000);
  const page = context.pages()[0] || (await context.waitForEvent("page"));
  await page.waitForURL("https://localhost/**");
  await page.locator("nav[aria-label=Main]").waitFor({ state: "attached" });
  return page;
}
async function stop() {
  // Kill the process before shutting down the debugger so we never rely on
  // a graceful navigation, pause, or unload handler in the new version.
  shell("am", "force-stop", app);
  await browser?.close().catch(() => {});
  browser = undefined;
  if (port) command("forward", "--remove", "tcp:" + port);
  port = undefined;
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const text =
  "We followed the river from the mountains to the sea. À demain. إلى اللقاء.\n\n".repeat(
    400,
  );
// Exercise multiple native append calls and multiple SQLite parts per row.
const epub = await JSZip.loadAsync(
  await readFile(new URL("../tests/fixtures/reader.epub", import.meta.url)),
);
epub.file("recovery-padding.bin", Buffer.alloc(410 * 1024), {
  compression: "STORE",
});
const files = [
  {
    type: "text",
    bytes: Buffer.from(text),
    position: { position: 1, offset: 760 },
  },
  {
    type: "epub",
    bytes: await epub.generateAsync({ type: "nodebuffer" }),
    position: { position: 0, cfi: "epubcfi(/6/2!/4/4/1:0)" },
  },
  {
    type: "pdf",
    bytes: await readFile(
      new URL("../tests/fixtures/reader.pdf", import.meta.url),
    ),
    position: { position: 0 },
  },
].map((file) => ({ ...file, id: "local:" + hash(file.bytes) }));
assert.equal(
  files[1].bytes.subarray(0, 2).toString(),
  "PK",
  "Invalid EPUB fixture",
);
assert.equal(
  files[2].bytes.subarray(0, 5).toString(),
  "%PDF-",
  "Invalid PDF fixture",
);
const textId = files[0].id;
const quoteId = randomUUID();
const savedAt = Date.now();
const baseline = {
  version: 1,
  language: "en",
  shelf: {},
  marks: {},
  activity: {},
  dailyGoal: 20,
  settings: { mode: "page", focus: false },
  sources: {},
  preferences: {
    genres: [],
    purposes: [],
    languages: ["en", "fr", "ar"],
    autoCovers: false,
  },
};
for (const { id, type, position } of files) {
  const format = type === "text" ? "TXT" : type.toUpperCase();
  baseline.shelf[id] = {
    book: {
      id,
      title: "Recovery " + format,
      authors: ["Test Author"],
      language: "en",
      languages: ["en"],
      source: "local",
      sourceUrl: "",
      cover: null,
      subjects: [],
      description: type === "epub" ? "Été في المكتبة ".repeat(7000) : "",
      access: "read",
      rights: "Test fixture",
      formats: [format],
    },
    addedAt: savedAt,
    status: "reading",
    offline: true,
    tagsMode: "custom",
    tags: ["travel"],
    progress: { ...position, total: 40, percent: 5, updatedAt: savedAt },
    bookmarks: [
      {
        ...position,
        id: randomUUID(),
        kind: "page",
        label: "Before upgrade",
        createdAt: savedAt,
      },
    ],
  };
}
const passage = text.indexOf("We followed", 7500);
assert(passage > 760);
baseline.marks[quoteId] = {
  id: quoteId,
  book: baseline.shelf[textId].book,
  text: text.slice(passage, passage + 21),
  anchor: { type: "text", start: passage, end: passage + 21, page: 12 },
  color: "honey",
  note: "Remember this passage",
  tags: ["river"],
  quoted: true,
  favorite: false,
  cardStyle: "paper",
  createdAt: savedAt,
};

async function seed(page) {
  await page.evaluate(
    async ({ library, items }) => {
      if (
        Object.keys(
          JSON.parse(localStorage.getItem("mlibrary:v1") || "{}").shelf || {},
        ).length
      )
        throw Error("Unexpected pre-existing shelf");
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onupgradeneeded = () =>
          request.result.createObjectStore("keyval");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("keyval", "readwrite", {
            durability: "strict",
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
          for (const { id, type, base64 } of items) {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const value =
              type === "text"
                ? {
                    type,
                    text: new TextDecoder().decode(bytes),
                    chapters: [],
                    attribution: "",
                    sourceUrl: "",
                  }
                : {
                    type,
                    data:
                      type === "pdf"
                        ? new Blob([bytes], { type: "application/pdf" })
                        : bytes.buffer,
                  };
            tx.objectStore("keyval").put(value, "book:" + id);
          }
        };
      });
      localStorage.setItem("mlibrary:v1", JSON.stringify(library));
    },
    {
      library: baseline,
      items: files.map(({ id, type, bytes }) => ({
        id,
        type,
        base64: bytes.toString("base64"),
      })),
    },
  );
  await page.reload();
  await page.locator("nav[aria-label=Main]").waitFor({ state: "attached" });
  // Give the legacy app a normal background transition before the APK upgrade.
  shell("input", "keyevent", "KEYCODE_HOME");
  await sleep(1500);
}

const state = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("mlibrary:v1")));
// Await each async bridge response before deciding whether to poll again.
async function waitForNative(page, condition, args) {
  const deadline = Date.now() + 90000;
  while (!(await page.evaluate(condition, args))) {
    if (Date.now() >= deadline)
      throw Error("Timed out waiting for native storage");
    await sleep(250);
  }
}
async function verify(page, expected) {
  await waitForNative(
    page,
    async (ids) => {
      const saved = await window.Capacitor.Plugins.OfflineBooks.list();
      return ids.every((id) => saved.ids.includes(id));
    },
    files.map((f) => f.id),
  );
  const native = await page.evaluate(async () =>
    JSON.parse((await window.Capacitor.Plugins.LibraryState.read()).json),
  );
  for (const library of [await state(page), native]) {
    assert.deepEqual(
      library.marks,
      expected.marks,
      "Quote, favorite, note and highlight",
    );
    for (const { id, type } of files) {
      const entry = library.shelf[id];
      assert.equal(entry.book.description, expected.shelf[id].book.description);
      assert.equal(entry.offline, true, type + " offline flag");
      assert.deepEqual(
        entry.bookmarks,
        expected.shelf[id].bookmarks,
        type + " bookmarks",
      );
      assert.deepEqual(
        entry.progress,
        expected.shelf[id].progress,
        type + " reading position",
      );
    }
  }
  for (const { id, type, bytes } of files) {
    const digest = await page.evaluate(
      async ({ id, type }) => {
        const { path, size, metadata } =
          await window.Capacitor.Plugins.OfflineBooks.get({ id });
        if (JSON.parse(metadata).type !== type)
          throw Error("Incorrect book format");
        const response = await fetch(window.Capacitor.convertFileSrc(path), {
          cache: "no-store",
        });
        const payload = await response.arrayBuffer();
        if (!response.ok || payload.byteLength !== size)
          throw Error("Incomplete book");
        const data =
          type === "text"
            ? new TextEncoder().encode(
                JSON.parse(new TextDecoder().decode(payload)).text,
              )
            : payload;
        return Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
          (byte) => byte.toString(16).padStart(2, "0"),
        ).join("");
      },
      { id, type },
    );
    assert.equal(digest, hash(bytes), type + " content changed");
  }
}

async function edit(page) {
  // Navigate to a distinct anchor using the saved quote. This works on
  // headless emulators where Android never grants focus for swipe gestures.
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button(/^My Quotes/).click();
  await button("Favorite quote").click();
  await button("Return to passage").click();
  await page.locator(".text-page mark").first().waitFor();
  await page.waitForFunction(
    ({ id, passage }) =>
      JSON.parse(localStorage.getItem("mlibrary:v1")).shelf[id].progress
        .offset === passage,
    { id: textId, passage },
  );
  await button("Bookmark this page").click();
  await waitForNative(
    page,
    async ({ id, quote }) => {
      const { json } = await window.Capacitor.Plugins.LibraryState.read();
      const library = JSON.parse(json);
      const entry = library.shelf[id];
      return (
        library.marks[quote].favorite &&
        entry.bookmarks.length === 2 &&
        entry.progress.offset === entry.bookmarks[1].offset
      );
    },
    { id: textId, quote: quoteId },
  );
  return state(page);
}

async function checkReaderAndQuote(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const passage = "A second quote saved after upgrading. مسار جديد.";
  await button(/^My Quotes/).click();
  await button("Add a quote").click();
  await page.getByLabel("Book title", { exact: true }).fill("Second volume");
  await page.getByLabel("Quoted passage", { exact: true }).fill(passage);
  await button("Save quote").click();
  await page.locator(".quote-edit-wrap").waitFor({ state: "detached" });
  // Stop as soon as the save is acknowledged in the UI.
  await stop();
  page = await start();
  assert(
    Object.values((await state(page)).marks).some(
      (mark) => mark.text === passage && mark.book.title === "Second volume",
    ),
  );
  console.log("PASS New quote survived force-stop immediately after save");
  await button(/^My library/).click();
  for (const format of ["PDF", "EPUB"]) {
    await page.locator(`.book-open[aria-label="Recovery ${format}"]`).click();
    await button("Continue reading").click();
    if (format === "PDF") {
      await page.waitForFunction(
        () => document.querySelector(".pdf-reader canvas")?.width > 300,
      );
    } else {
      await page
        .frameLocator(".epub-reader iframe")
        .first()
        .getByText("The open library")
        .first()
        .waitFor();
    }
    await button("Back to library").click();
    console.log("PASS Recovered " + format + " opened in the reader");
  }
}

try {
  assert.match(command("install", resolve(previous)), /Success/);
  assert.match(shell("dumpsys", "package", app), /versionName=1\.15\.2\s/);
  await seed(await start());
  await stop();
  assert.match(command("install", "-r", resolve(candidate)), /Success/);
  let page = await start();
  await verify(page, baseline);
  console.log(
    "PASS In-place upgrade preserved TXT, EPUB, PDF, positions, bookmarks and quote",
  );

  const updated = await edit(page);
  await stop();
  page = await start();
  await verify(page, updated);
  console.log(
    "PASS Force-stop preserved the new page, bookmark and favorite quote",
  );

  // A fresh, test-only emulator and an exact WebView origin are mandatory.
  assert.equal(new URL(page.url()).origin, "https://localhost");
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("mlibrary-recovery-sentinel");
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      }),
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Storage.clearDataForOrigin", {
    origin: "https://localhost",
    storageTypes: "indexeddb,local_storage",
  });
  assert.equal(
    await state(page),
    null,
    "WebView localStorage loss was not simulated",
  );
  assert.equal(
    await page.evaluate(async () =>
      (await indexedDB.databases()).some(
        ({ name }) => name === "mlibrary-recovery-sentinel",
      ),
    ),
    false,
    "WebView IndexedDB loss was not simulated",
  );
  await stop();
  page = await start();
  await verify(page, updated);
  console.log(
    "PASS Native files and latest library survived loss of WebView storage",
  );

  // A failed batch must roll back the general settings and both valid
  // deletions before its invalid final row. The revision must not advance.
  await page.evaluate(
    async ({ id, quote }) => {
      const store = window.Capacitor.Plugins.LibraryState;
      const before = await store.read();
      const library = JSON.parse(before.json);
      delete library.shelf;
      delete library.marks;
      library.dailyGoal += 1;
      let rejected = false;
      try {
        await store.write({
          revision: before.revision,
          state: JSON.stringify(library),
          changes: [
            { section: "shelf", id },
            { section: "marks", id: quote },
            { section: "bad-section", id },
          ],
        });
      } catch {
        rejected = true;
      }
      const after = await store.read();
      if (
        !rejected ||
        after.revision !== before.revision ||
        after.json !== before.json
      )
        throw Error("Library did not roll back the failed batch atomically");
    },
    { id: textId, quote: quoteId },
  );
  console.log(
    "PASS Failed transaction retained settings, books, annotations and revision",
  );

  await page.evaluate(async (id) => {
    const store = window.Capacitor.Plugins.OfflineBooks;
    const { token } = await store.begin({
      id,
      size: 100,
      metadata: JSON.stringify({ id, type: "text" }),
    });
    await store.append({ token, offset: 0, data: btoa("partial") });
  }, textId);
  await stop();
  page = await start();
  await verify(page, updated);
  console.log(
    "PASS Force-stop during file replacement preserved the original book",
  );
  await checkReaderAndQuote(page);
} finally {
  if (port || browser) await stop();
}
