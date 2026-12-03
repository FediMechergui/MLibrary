// Isolated emulator only. Preserves the library and never sends the reply draft.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { parseHTML } from "linkedom";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
command("shell", "cmd", "statusbar", "collapse");
command("shell", "am", "start", "-n", "app.mlibrary.reader/.MainActivity");
await sleep(1500);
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
      "10",
      "--silent",
      "--show-error",
      "http://127.0.0.1:9223/json",
    ],
    { encoding: "utf8" },
  ),
);
const target = targets.find((t) => t.url.startsWith("https://localhost"));
assert.ok(target, "Native WebView available");
const socket = new WebSocket(target.webSocketDebuggerUrl),
  pending = new Map();
let sequence = 0;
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
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++sequence,
      timer = setTimeout(() => {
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
const reload = async () => {
  await send("Page.enable");
  const loaded = new Promise((resolve, reject) => {
    const listener = (event) => {
      if (JSON.parse(event.data).method === "Page.loadEventFired") {
        clearTimeout(timer);
        socket.removeEventListener("message", listener);
        resolve();
      }
    };
    const timer = setTimeout(() => {
      socket.removeEventListener("message", listener);
      reject(Error("Page reload timed out"));
    }, 30000);
    socket.addEventListener("message", listener);
  });
  await send("Page.reload");
  await loaded;
};
const wait = async (check, label) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) {
      console.log(`PASS ${label}`);
      return;
    }
    await sleep(200);
  }
  throw Error(label);
};
const button = (label) =>
  `[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(label)})`;
const click = async (label) => {
  await wait(() => evaluate(`!!(${button(label)})`), `${label} available`);
  await evaluate(`${button(label)}.click()`);
};
const awake = () => {
  const app = command("shell", "dumpsys", "window", "windows")
    .split(/Window #/)
    .find((w) =>
      w
        .split("\n")[0]
        .includes("app.mlibrary.reader/app.mlibrary.reader.MainActivity"),
    );
  assert.ok(app, "Reader window exists");
  return /KEEP_SCREEN_ON/.test(app.match(/^\s+fl=([^\n]*)/m)?.[1] || "");
};
const position = () =>
  evaluate("document.querySelector('.page-indicator')?.textContent");
// WindowManager can retain the last rendered LayoutParams while obscured.
// The hold-screen owner is the effective device policy in that state.
const holdsScreen = () =>
  /mHoldScreenWindow=.*app\.mlibrary\.reader/.test(
    command("shell", "dumpsys", "window"),
  );
let original,
  imported = [];
try {
  await wait(
    () => evaluate("!!document.querySelector('input[type=file]')"),
    "library loaded",
  );
  original = await evaluate("localStorage.getItem('mlibrary:v1')");
  const backup =
      JSON.parse(
        await readFile("artifacts/emulator-before-1.11.1.json", "utf8"),
      ) || {},
    current = JSON.parse(original || "{}");
  for (const id of Object.keys(backup.shelf || {}))
    assert.ok(current.shelf[id], "shelf survives update");
  for (const id of Object.keys(backup.marks || {}))
    assert.deepEqual(
      current.marks[id],
      backup.marks[id],
      "quote survives update",
    );
  console.log("PASS in-place update preserved books and quotes");
  await evaluate(
    `(()=>{const s=JSON.parse(localStorage.getItem('mlibrary:v1')||'{}');s.language='en';s.settings={...s.settings,mode:'flip',focus:false};delete s.settings.keepAwake;s.preferences={...s.preferences,autoCovers:false};localStorage.setItem('mlibrary:v1',JSON.stringify(s));})()`,
  );
  await reload();
  await wait(
    () => evaluate("!!document.querySelector('input[type=file]')"),
    "test library ready",
  );
  const content =
    `Original interruption fixture ${Date.now()}. ` +
    "A quiet library holds a thousand journeys. ".repeat(700);
  await evaluate(
    `(()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(content)}],'Reading interruption test.txt',{type:'text/plain'}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await click("Start reading");
  await wait(
    () =>
      evaluate(
        `!!${button("Next page")} && !${button("Next page")}.disabled && window.__mlibraryReaderActive===true`,
      ),
    "native reader focused",
  );
  imported = (
    await evaluate(
      "Object.keys(JSON.parse(localStorage.getItem('mlibrary:v1')).shelf)",
    )
  ).filter((id) => !current.shelf?.[id]);
  await wait(() => awake(), "keep screen on defaults to enabled");
  await click("Next page");
  await wait(
    async () => (await position())?.includes("Page 2 "),
    "second page ready",
  );
  await sleep(500);
  const before = await position();
  command("emu", "sms", "send", "15551234567", "MLibrary interruption fixture");
  await sleep(1200);
  command("shell", "cmd", "statusbar", "expand-notifications");
  await wait(
    () => evaluate("window.__mlibraryReaderActive===false"),
    "notification shade removes native reader focus",
  );
  command(
    "shell",
    "uiautomator",
    "dump",
    "/sdcard/mlibrary-notification-test.xml",
  );
  const doc = parseHTML(
    command("shell", "cat", "/sdcard/mlibrary-notification-test.xml"),
  ).document;
  const reply = [...doc.querySelectorAll("node")].find(
    (n) => n.getAttribute("text") === "Reply",
  );
  assert.ok(reply, "Messaging notification exposes inline Reply");
  const [x1, y1, x2, y2] = reply
    .getAttribute("bounds")
    .match(/\d+/g)
    .map(Number);
  command(
    "shell",
    "input",
    "tap",
    String(Math.round((x1 + x2) / 2)),
    String(Math.round((y1 + y2) / 2)),
  );
  await sleep(500);
  command("shell", "input", "text", "Local%stest%sdraft");
  command("shell", "input", "keyevent", "21");
  command("shell", "input", "keyevent", "22");
  command(
    "shell",
    "uiautomator",
    "dump",
    "/sdcard/mlibrary-notification-test.xml",
  );
  assert.match(
    command("shell", "cat", "/sdcard/mlibrary-notification-test.xml"),
    /Local test draft/,
    "Reply draft is in Android's notification input",
  );
  assert.equal(
    await position(),
    before,
    "Typing a notification reply cannot turn the book",
  );
  await writeFile(
    "artifacts/v1-android-notification-reply.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 15000,
      maxBuffer: 16e6,
    }),
  );
  command("shell", "input", "keyevent", "4");
  command("shell", "cmd", "statusbar", "collapse");
  await wait(
    () => evaluate("window.__mlibraryReaderActive===true"),
    "reader regains focus after notification reply",
  );
  await sleep(600);
  assert.equal(
    await position(),
    before,
    "Keyboard dismissal preserves reading position",
  );
  await wait(() => awake(), "screen awake restored on return");
  console.log(
    "PASS real inline notification draft and cursor keys preserve the page",
  );
  await click("Next page");
  await wait(
    async () => (await position()) !== before,
    "fresh page turn works after notification reply",
  );
  command("shell", "input", "keyevent", "3");
  await wait(() => !holdsScreen(), "background app releases screen hold");
  command("shell", "am", "start", "-n", "app.mlibrary.reader/.MainActivity");
  await wait(() => awake(), "foreground reader restores screen flag");
  await click("Reading settings");
  await click("Keep screen awake");
  await wait(() => !awake(), "screen awake toggle releases the flag");
  await click("Keep screen awake");
  await wait(() => awake(), "screen awake toggle enables the flag");
  await writeFile(
    "artifacts/v1-android-reader-awake.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 15000,
      maxBuffer: 16e6,
    }),
  );
  await evaluate(
    "document.querySelector('.reader-panel button[aria-label=Close]').click()",
  );
  await click("Back to library");
  await wait(() => !awake(), "leaving the reader releases screen flag");
} catch (error) {
  console.log(
    JSON.stringify({
      readerDiagnostics: await evaluate(
        "({active:window.__mlibraryReaderActive,hidden:document.hidden,focused:document.hasFocus(),setting:JSON.parse(localStorage.getItem('mlibrary:v1')||'{}').settings?.keepAwake,toggle:document.querySelector('[role=switch][aria-label=\"Keep screen awake\"]')?.getAttribute('aria-checked')})",
      ),
      awake: awake(),
      holds: holdsScreen(),
    }),
  );
  console.log(
    command("logcat", "-d", "-s", "Capacitor")
      .split("\n")
      .filter((line) => line.includes("methodName: setKeepAwake"))
      .slice(-5)
      .join("\n"),
  );
  throw error;
} finally {
  command("shell", "cmd", "statusbar", "collapse");
  await evaluate("window.Capacitor.Plugins.ReaderWindow.endReading()").catch(
    () => {},
  );
  if (original !== undefined) {
    await evaluate(
      `(async()=>{const original=${JSON.stringify(original)};if(original===null)localStorage.removeItem('mlibrary:v1');else localStorage.setItem('mlibrary:v1',original);const request=indexedDB.open('keyval-store');await new Promise((resolve,reject)=>{request.onerror=reject;request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('keyval')){db.close();resolve();return;}const tx=db.transaction('keyval','readwrite');for(const id of ${JSON.stringify(imported)})tx.objectStore('keyval').delete('book:'+id);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};});})()`,
    ).catch(() => {});
    await reload().catch(() => {});
  }
  socket.close();
  command("forward", "--remove", "tcp:9223");
}
