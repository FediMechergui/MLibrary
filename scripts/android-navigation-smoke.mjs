// Original fixtures only; never uninstall or clear the app to test an update.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";

const serial = process.env.ANDROID_SERIAL || "emulator-5554";
assert.ok(process.argv.includes("--isolated") && /^emulator-\d+$/.test(serial));
const adb =
  process.env.ADB ||
  `${process.env.LOCALAPPDATA}/Android/Sdk/platform-tools/adb.exe`;
const command = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], {
    encoding: "utf8",
    timeout: 20000,
    maxBuffer: 8e6,
  }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket,
  sequence = 0;
const pending = new Map();
async function connect() {
  command("shell", "cmd", "statusbar", "collapse");
  command("shell", "am", "start", "-n", "app.mlibrary.reader/.MainActivity");
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      command(
        "forward",
        "tcp:9223",
        `localabstract:webview_devtools_remote_${command("shell", "pidof", "app.mlibrary.reader")}`,
      );
      const targets = JSON.parse(
        execFileSync(
          "curl",
          [
            "--noproxy",
            "*",
            "--max-time",
            "2",
            "--silent",
            "http://127.0.0.1:9223/json",
          ],
          { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
        ),
      );
      const target = targets.find((t) => t.url.startsWith("https://localhost"));
      if (!target) throw Error("WebView starting");
      socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
      socket.addEventListener("message", (event) => {
        const reply = JSON.parse(event.data),
          call = pending.get(reply.id);
        if (!call) return;
        clearTimeout(call.timer);
        pending.delete(reply.id);
        reply.error
          ? call.reject(Error(reply.error.message))
          : call.resolve(reply.result);
      });
      return;
    } catch (error) {
      if (attempt === 59) throw error;
      await sleep(300);
    }
  }
}
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error(`CDP timeout: ${method}`));
    }, 20000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const reply = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.exceptionDetails)
    throw Error(
      reply.exceptionDetails.exception?.description ||
        reply.exceptionDetails.text,
    );
  return reply.result.value;
};
const wait = async (check, label) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await sleep(200);
  }
  throw Error(label);
};
const button = (label) =>
  `[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(label)})`;
const click = async (label) => {
  await wait(
    () => evaluate(`!!${button(label)} && !${button(label)}.disabled`),
    `${label} available`,
  );
  await evaluate(`${button(label)}.click()`);
};
const reload = async () => {
  await send("Page.reload");
  await sleep(700);
  await wait(
    () => evaluate("!!document.querySelector('input[type=file]')"),
    "library loaded",
  );
};
const state = () => evaluate("JSON.parse(localStorage.getItem('mlibrary:v1'))");
const path = "artifacts/emulator-navigation-baseline.json";
const originalPath = "artifacts/emulator-navigation-original.json";

async function fixtures() {
  const text = Array.from(
    { length: 650 },
    (_, i) =>
      `Passage ${String(i).padStart(4, "0")}. The traveller follows the river through the quiet valley, keeping a journal of each village and the people who live there.\n\n`,
  ).join("");
  const offset = text.indexOf("Passage 0480.");
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">navigation-test</dc:identifier><dc:title>Navigation EPUB</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>',
  );
  zip.file(
    "nav.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${Array.from({ length: 60 }, (_, i) => `<li><a href="one.xhtml#p${i}">Section ${i}</a></li>`).join("")}</ol></nav></body></html>`,
  );
  zip.file(
    "one.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Navigation EPUB</title></head><body>${Array.from({ length: 60 }, (_, i) => `<h2 id="p${i}">Section ${i}</h2><p>${`The traveller reaches village ${i} and writes about the river, the trees and the quiet streets. `.repeat(12)}</p>`).join("")}</body></html>`,
  );
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 6; i++)
    pdf.addPage().drawText(`Navigation fixture page ${i + 1}`);
  return [
    {
      format: "txt",
      content: {
        type: "text",
        text,
        chapters: [],
        sourceUrl: "",
        attribution: "Original test fixture",
      },
      anchor: { offset, position: 158 },
    },
    {
      format: "epub",
      base64: (await zip.generateAsync({ type: "nodebuffer" })).toString(
        "base64",
      ),
      anchor: { position: 158, cfi: "epubcfi(/6/2!/4/194[p48]/1:0)" },
    },
    {
      format: "pdf",
      base64: Buffer.from(await pdf.save()).toString("base64"),
      anchor: { position: 2 },
    },
  ];
}
await connect();
let restore;
try {
  await wait(
    () => evaluate("!!document.querySelector('input[type=file]')"),
    "library ready",
  );
  if (process.argv.includes("--prepare")) {
    const original = await evaluate("localStorage.getItem('mlibrary:v1')");
    const previous = JSON.parse(
      original || '{"version":1,"shelf":{},"marks":{},"activity":{}}',
    );
    previous.settings = {
      ...previous.settings,
      mode: "page",
      focus: false,
      fontSize: 20,
      lineHeight: 1.8,
    };
    previous.preferences = { ...previous.preferences, autoCovers: false };
    previous.language = "en";
    const books = await fixtures(),
      ids = [];
    for (const fixture of books) {
      const id = `local:navigation-${randomUUID()}`;
      ids.push(id);
      const book = {
        id,
        title: `Navigation ${fixture.format.toUpperCase()}`,
        authors: ["Original test fixture"],
        language: "en",
        languages: ["en"],
        source: "local",
        sourceUrl: "",
        cover: null,
        subjects: [],
        description: "Original regression fixture",
        access: "read",
        rights: "Original test fixture",
        formats: [fixture.format.toUpperCase()],
      };
      const progress = {
        ...fixture.anchor,
        total: fixture.format === "pdf" ? 6 : 240,
        percent: 70,
        updatedAt: Date.now(),
      };
      previous.shelf[id] = {
        book,
        addedAt: Date.now(),
        status: "reading",
        offline: true,
        progress,
        bookmarks: [
          {
            ...fixture.anchor,
            id: randomUUID(),
            kind: "page",
            label: "Saved before update",
            createdAt: Date.now(),
          },
        ],
      };
      if (fixture.format === "txt") {
        const markId = randomUUID();
        previous.marks[markId] = {
          id: markId,
          book,
          text: "The traveller follows the river",
          anchor: {
            type: "text",
            start: fixture.anchor.offset + 14,
            end: fixture.anchor.offset + 44,
            page: 158,
          },
          color: "honey",
          note: "A note saved before the update",
          tags: ["travel"],
          quoted: true,
          favorite: true,
          cardStyle: "paper",
          createdAt: Date.now(),
        };
      }
      await evaluate(
        `(async()=>{const f=${JSON.stringify(fixture)};const content=f.content||{type:f.format,data:Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0)).buffer};await new Promise((resolve,reject)=>{const request=indexedDB.open('keyval-store');request.onupgradeneeded=()=>request.result.createObjectStore('keyval');request.onerror=reject;request.onsuccess=()=>{const db=request.result;const tx=db.transaction('keyval','readwrite');tx.objectStore('keyval').put(content,${JSON.stringify(`book:${id}`)});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};});})()`,
      );
    }
    await writeFile(originalPath, JSON.stringify({ original, ids }));
    await evaluate(
      `localStorage.setItem('mlibrary:v1',${JSON.stringify(JSON.stringify(previous))})`,
    );
    await reload();
    await writeFile(path, JSON.stringify(await state()));
    console.log(
      "PASS previous release prepared with saved TXT/EPUB/PDF positions, bookmarks and a quote",
    );
  } else {
    const baseline = JSON.parse(await readFile(path, "utf8"));
    restore = JSON.parse(await readFile(originalPath, "utf8"));
    const current = await state();
    for (const [id, saved] of Object.entries(baseline.shelf)) {
      assert.deepEqual(
        current.shelf[id]?.bookmarks,
        saved.bookmarks,
        "Existing bookmarks survive APK update",
      );
      assert.deepEqual(
        current.shelf[id]?.progress,
        saved.progress,
        "Existing reading positions survive APK update",
      );
    }
    assert.deepEqual(
      current.marks,
      baseline.marks,
      "All highlights and quotes survive APK update",
    );
    console.log(
      "PASS in-place update preserved all saved positions, bookmarks and quotes",
    );
    const open = async (book) => {
      await evaluate(
        `(()=>{const b=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim()).startsWith('My library'));b?.click();})()`,
      );
      await wait(
        () =>
          evaluate(
            `!![...document.querySelectorAll('.book-open')].find(b=>b.textContent.includes(${JSON.stringify(book.title)})||b.getAttribute('aria-label')===${JSON.stringify(book.title)}||b.closest('article')?.textContent.includes(${JSON.stringify(book.title)}))`,
          ),
        "saved book visible",
      );
      await evaluate(
        `[...document.querySelectorAll('.book-open')].find(b=>b.textContent.includes(${JSON.stringify(book.title)})||b.getAttribute('aria-label')===${JSON.stringify(book.title)}||b.closest('article')?.textContent.includes(${JSON.stringify(book.title)})).click()`,
      );
      await click("Continue reading");
      await wait(
        () =>
          evaluate(
            `!!${button("Bookmark this page")} && !${button("Bookmark this page")}.disabled`,
          ),
        "reader ready",
      );
    };
    const progress = (id) =>
      evaluate(
        `JSON.parse(localStorage.getItem('mlibrary:v1')).shelf[${JSON.stringify(id)}].progress`,
      );
    for (const id of restore.ids) {
      const saved = baseline.shelf[id],
        format = saved.book.formats[0];
      const key =
        format === "TXT" ? "offset" : format === "EPUB" ? "cfi" : "position";
      await open(saved.book);
      await sleep(600);
      assert.equal(
        (await progress(id))[key],
        saved.progress[key],
        `${format} restores the saved passage`,
      );
      for (let cycle = 0; cycle < 2; cycle++) {
        await click("Enter fullscreen");
        await sleep(650);
        assert.equal(
          (await progress(id))[key],
          saved.progress[key],
          `${format} enter fullscreen`,
        );
        await click("Exit fullscreen");
        await sleep(650);
        assert.equal(
          (await progress(id))[key],
          saved.progress[key],
          `${format} exit fullscreen`,
        );
      }
      await click("Next page");
      await wait(
        async () => (await progress(id))[key] !== saved.progress[key],
        "fresh navigation advances the passage",
      );
      await click("Bookmark this page");
      command("shell", "input", "keyevent", "3");
      await sleep(400);
      const latest = (await state()).shelf[id];
      assert.equal(latest.bookmarks.length, saved.bookmarks.length + 1);
      socket.close();
      command("shell", "am", "force-stop", "app.mlibrary.reader");
      await connect();
      await wait(
        () => evaluate("!!document.querySelector('input[type=file]')"),
        "app restarted",
      );
      await open(saved.book);
      await sleep(500);
      assert.equal(
        (await progress(id))[key],
        latest.progress[key],
        `${format} restart restores the latest page`,
      );
      assert.deepEqual(
        (await state()).shelf[id].bookmarks,
        latest.bookmarks,
        `${format} restart keeps both bookmarks`,
      );
      await click("Contents & bookmarks");
      assert.ok(
        await evaluate(
          "(()=>{const r=document.querySelector('.bookmark-row').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()",
        ),
        "bookmarks appear before the long chapter list",
      );
      await writeFile(
        `artifacts/v1-android-navigation-${format.toLowerCase()}.png`,
        execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
          timeout: 15000,
          maxBuffer: 16e6,
        }),
      );
      await evaluate("document.querySelector('.bookmark-row button').click()");
      await wait(
        async () => (await progress(id))[key] === saved.progress[key],
        "old bookmark opens the original passage",
      );
      await click("Back to library");
      console.log(
        `PASS ${format}: fullscreen, background, force-stop/reopen and both old/new bookmarks`,
      );
    }
  }
} finally {
  if (restore) {
    await evaluate(`${button("Back to library")}?.click()`).catch(() => {});
    await sleep(100);
    await evaluate("window.Capacitor.Plugins.ReaderWindow.endReading()").catch(
      () => {},
    );
    await evaluate(
      `(async()=>{const original=${JSON.stringify(restore.original)};if(original===null)localStorage.removeItem('mlibrary:v1');else localStorage.setItem('mlibrary:v1',original);await new Promise((resolve,reject)=>{const request=indexedDB.open('keyval-store');request.onerror=reject;request.onsuccess=()=>{const db=request.result;const tx=db.transaction('keyval','readwrite');for(const id of ${JSON.stringify(restore.ids)})tx.objectStore('keyval').delete('book:'+id);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};});})()`,
    ).catch(() => {});
    await evaluate(
      `(async()=>{if(!(await indexedDB.databases()).some(db=>db.name==='mlibrary-reading'))return;await new Promise((resolve,reject)=>{const request=indexedDB.open('mlibrary-reading');request.onerror=reject;request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('positions')){db.close();resolve();return;}const tx=db.transaction('positions','readwrite');for(const id of ${JSON.stringify(restore.ids)})tx.objectStore('positions').delete(id);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};});})()`,
    ).catch(() => {});
    await reload().catch(() => {});
  }
  socket?.close();
  command("forward", "--remove", "tcp:9223");
}
