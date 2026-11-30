// Run only against an isolated test emulator: imports two original fixtures.
// Forward its WebView devtools socket to 9223 before running.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { execFile, execFileSync } from "node:child_process";
const adb =
  process.env.ADB ||
  `${process.env.LOCALAPPDATA}/Android/Sdk/platform-tools/adb.exe`;
const serial = process.env.ANDROID_SERIAL || "emulator-5584";
const target = (await (await fetch("http://127.0.0.1:9223/json")).json()).find(
  (t) => t.type === "page" && t.url.startsWith("https://localhost"),
);
assert.ok(target, "MLibrary native WebView");
const socket = new WebSocket(target.webSocketDebuggerUrl),
  pending = new Map();
let next = 0;
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
socket.addEventListener("message", (e) => {
  const r = JSON.parse(e.data),
    p = pending.get(r.id);
  if (p) {
    clearTimeout(p.timer);
    pending.delete(r.id);
    r.error ? p.reject(new Error(r.error.message)) : p.resolve(r.result);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++next,
      timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails)
    throw new Error(
      r.exceptionDetails.exception?.description || r.exceptionDetails.text,
    );
  return r.result.value;
};
async function until(expression, label) {
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    if (await evaluate(`Boolean(${expression})`)) {
      console.log("PASS", label);
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(label);
}
const button = (label) =>
  `[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(label)})`;
async function click(label) {
  await until(
    `${button(label)} && !${button(label)}.disabled`,
    `${label} ready`,
  );
  await evaluate(`${button(label)}.click()`);
}
async function importFile(name, buffer) {
  await evaluate("document.querySelector('.modal-close')?.click()");
  await until(
    "!document.querySelector('.book-detail')",
    "previous edition closed",
  );
  await evaluate(
    `(()=>{const bytes=Uint8Array.from(atob(${JSON.stringify(buffer.toString("base64"))}),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],${JSON.stringify(name)}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  const read = `[...document.querySelectorAll('.book-detail .detail-buttons button')].find(b=>['Start reading','Continue reading'].includes(b.textContent.trim()))`;
  await until(read, "imported edition available");
  await evaluate(`${read}.click()`);
  await until(
    `${button("Bookmark this page")} && !${button("Bookmark this page")}.disabled`,
    "reader ready",
  );
}
function windowState() {
  const dump = execFileSync(
    adb,
    ["-s", serial, "shell", "dumpsys", "window", "windows"],
    { encoding: "utf8", maxBuffer: 2e6 },
  );
  const windows = dump.split(/Window #/);
  return (
    windows.find((s) =>
      s.includes("app.mlibrary.reader/app.mlibrary.reader.MainActivity"),
    ) || dump
  );
}
async function screenshot(name) {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(`artifacts/${name}.png`, Buffer.from(data, "base64"));
}
try {
  await until(
    "window.Capacitor?.isNativePlatform()",
    "native Capacitor runtime",
  );
  if (await evaluate("!!document.querySelector('.reader-focused')"))
    await click("Exit fullscreen");
  if (await evaluate("!!document.querySelector('.reader')"))
    await click("Back to library");
  await importFile(
    "Immersive folding test.txt",
    Buffer.from(
      `Test ${Date.now()}. ` +
        "Selectable words across the reading page. ".repeat(1200),
    ),
  );
  const before = windowState();
  await writeFile("artifacts/android-window-normal.txt", before);
  await click("Enter fullscreen");
  await until("document.querySelector('.reader-focused')", "fullscreen layout");
  await new Promise((r) => setTimeout(r, 800));
  const full = windowState();
  await writeFile("artifacts/android-window-fullscreen.txt", full);
  assert.doesNotMatch(
    before,
    /Requested non-default-visibility types:.*statusBars.*navigationBars/,
  );
  assert.match(
    full,
    /Requested non-default-visibility types:.*statusBars.*navigationBars/,
    "Android system bars hidden",
  );
  console.log("PASS native system bars hidden");
  await screenshot("v1-8-android-fullscreen");
  await writeFile(
    "artifacts/v1-8-android-device-fullscreen.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"]),
  );
  await click("Exit fullscreen");
  await new Promise((r) => setTimeout(r, 700));
  assert.doesNotMatch(
    windowState(),
    /Requested non-default-visibility types:.*statusBars.*navigationBars/,
    "system bars restored",
  );
  console.log("PASS native system bars restored");
  const box = await evaluate(
    `(()=>{const b=document.querySelector('.text-reader').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};})()`,
  );
  const start = await evaluate(
    `(()=>{const b=document.querySelector('.text-reader .page-curl-edge[data-direction=next]').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height*.7};})()`,
  );
  const scale = await evaluate("devicePixelRatio");
  const swipe = new Promise((resolve, reject) =>
    execFile(
      adb,
      [
        "-s",
        serial,
        "shell",
        "input",
        "swipe",
        String(Math.round(start.x * scale)),
        String(Math.round(start.y * scale)),
        String(Math.round((box.x + box.width * 0.12) * scale)),
        String(Math.round((start.y - 30) * scale)),
        "2200",
      ],
      (error) => (error ? reject(error) : resolve()),
    ),
  );
  await until(
    "document.querySelector('.page-turn-overlay[data-phase=dragging]')",
    "finger-controlled page fold",
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  const foldPixels = await evaluate(
    `(()=>{const c=document.querySelector('.page-turn-overlay canvas');const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let ink=0,visible=0;for(let i=0;i<p.length;i+=64){if(p[i+3]>0)visible++;if(p[i+3]>0&&Math.min(p[i],p[i+1],p[i+2])<130)ink++;}return {ink,visible,width:c.width,height:c.height};})()`,
  );
  console.log("Fold canvas", foldPixels);
  assert.ok(foldPixels.ink > 100, "fold canvas contains book text pixels");
  await writeFile(
    "artifacts/v1-8-android-device-fold.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"]),
  );
  await screenshot("v1-8-android-fold");
  await swipe;
  await until(
    "!document.querySelector('.page-turn-overlay') && document.querySelector('.page-indicator').textContent.includes('Page 2')",
    "fold commits only on release",
  );
  await click("Reading settings");
  await click("Pages");
  await click("Two pages");
  await evaluate(
    "document.querySelector('.reader-panel .panel-heading button').click()",
  );
  await until(
    "document.querySelectorAll('.text-reader .text-page').length===1",
    "two-page preference adapts to phone width",
  );
  const selectPassage = async () => {
    await evaluate(
      `(()=>{const el=document.querySelector('.text-page [data-reading-text]');const node=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();const range=document.createRange();range.setStart(node,0);range.setEnd(node,24);getSelection().removeAllRanges();getSelection().addRange(range);document.dispatchEvent(new Event('selectionchange'));})()`,
    );
    await until(
      "document.querySelector('.mark-editor')",
      "native text selection editor",
    );
  };
  await selectPassage();
  await click("Add passage & continue");
  await click("Next page");
  await selectPassage();
  await click("Save quote");
  await until(
    "document.querySelector('.text-page mark')",
    "native collected passage painted",
  );
  const collected = await evaluate(
    "Object.values(JSON.parse(localStorage.getItem('mlibrary:v1')).marks).find(m=>m.book.title==='Immersive folding test' && m.fragments?.length===2)",
  );
  assert.ok(collected, "native quote has two passage anchors");
  assert.notEqual(
    collected.fragments[0].anchor.page,
    collected.fragments[1].anchor.page,
  );
  await screenshot("v1-8-android-collected-quote");
  await click("Back to library");
  await importFile(
    "Native chapter fixture.epub",
    await readFile("tests/fixtures/reader.epub"),
  );
  await click("Contents & bookmarks");
  await until("document.querySelector('.chapter-row')", "native EPUB chapters");
  await evaluate(
    "(()=>{const button=document.querySelector('.chapter-row .icon-button');if(button.getAttribute('aria-pressed')!=='true')button.click();})()",
  );
  await until(
    "document.querySelector('.chapter-row [aria-pressed=true]')",
    "native chapter bookmark saved",
  );
  await screenshot("v1-8-android-chapters");
  assert.equal(
    await evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
    "mobile has no horizontal overflow",
  );
  await click("Close");
  await click("Back to library");
  await importFile(
    "Native zoom fixture.pdf",
    await readFile("tests/fixtures/reader.pdf"),
  );
  await until(
    "document.querySelector('.pdf-page canvas')",
    "native PDF canvas",
  );
  const fitted = await evaluate(
    "document.querySelector('.pdf-page canvas').getBoundingClientRect().width",
  );
  await click("Zoom in");
  await click("Zoom in");
  await until(
    `document.querySelector('.pdf-page canvas').getBoundingClientRect().width > ${fitted * 1.45}`,
    "native PDF rerendered at 150%",
  );
  assert.equal(
    await evaluate("document.documentElement.scrollWidth<=innerWidth"),
    true,
    "zoom stays inside reader viewport",
  );
  await screenshot("v1-8-android-pdf-zoom");
  await click("Fit to view");
  await until(
    "document.querySelector('.pdf-zoom-toolbar output').textContent==='100%'",
    "native fit reset",
  );
  console.log("PASS Android reader update smoke");
} finally {
  socket.close();
}
