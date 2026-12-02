// Uses an isolated Android emulator and its forwarded WebView debugging socket.
// Run with --isolated after forwarding the app socket to tcp:9223.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

const serial = process.env.ANDROID_SERIAL || "emulator-5554";
assert.ok(
  process.argv.includes("--isolated") && /^emulator-\d+$/.test(serial),
  "Use an isolated emulator",
);
const adb =
  process.env.ADB ||
  `${process.env.LOCALAPPDATA}/Android/Sdk/platform-tools/adb.exe`;
const command = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], {
    encoding: "utf8",
    maxBuffer: 4e6,
    timeout: 15000,
  }).trim();
const zen = () => command("shell", "settings", "get", "global", "zen_mode");
const initialZen = zen();
assert.equal(initialZen, "0", "Start with DND off on the test emulator");
const initialAccess = command(
  "shell",
  "settings",
  "get",
  "secure",
  "enabled_notification_policy_access_packages",
)
  .split(":")
  .includes("app.mlibrary.reader");
const systemBrightness = command(
  "shell",
  "settings",
  "get",
  "system",
  "screen_brightness",
);
const target = JSON.parse(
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
    { encoding: "utf8", timeout: 15000 },
  ),
).find((t) => t.url.startsWith("https://localhost"));
assert.ok(target, "Forward the MLibrary WebView first");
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
      }, 30000);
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
const waitFor = async (check, label) => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await check()) {
      console.log(`PASS ${label}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw Error(label);
};
const button = (label) =>
  `[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(label)})`;
const click = async (label) => {
  await waitFor(
    () => evaluate(`Boolean(${button(label)})`),
    `${label} available`,
  );
  await evaluate(`${button(label)}.click()`);
};
const bridge = (expression) =>
  evaluate(`window.Capacitor.Plugins.ReaderWindow.${expression}`);
const resume = () =>
  command("shell", "am", "start", "-n", "app.mlibrary.reader/.MainActivity");
const brightness = () => {
  const windows = command("shell", "dumpsys", "window", "windows").split(
    /Window #/,
  );
  const app =
    windows.find((w) =>
      w.includes("app.mlibrary.reader/app.mlibrary.reader.MainActivity"),
    ) || "";
  // LayoutParams.toString uses sbrt and omits the system-default (-1) value.
  return (
    /(?:screenBrightness|sbrt)=([-\d.]+)/.exec(app)?.[1] ??
    (app ? "-1" : undefined)
  );
};
let original,
  imported = [];
try {
  await waitFor(
    () => evaluate("!!window.Capacitor?.isNativePlatform()"),
    "native Capacitor runtime",
  );
  original = await evaluate("localStorage.getItem('mlibrary:v1')");
  await evaluate(
    `(()=>{const s=JSON.parse(localStorage.getItem('mlibrary:v1')||'null');if(s){s.language='en';s.settings={...s.settings,focus:false,mode:'page',brightness:-1};s.preferences={...s.preferences,autoCovers:false};localStorage.setItem('mlibrary:v1',JSON.stringify(s));}})()`,
  );
  await send("Page.reload");
  await waitFor(
    () => evaluate("!!document.querySelector('input[type=file]')"),
    "library loaded",
  );
  const content =
    `Original focus test ${Date.now()}. ` +
    "A quiet reading space and a gentle page turn. ".repeat(600);
  await evaluate(
    `(()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(content)}],'Reading focus test.txt',{type:'text/plain'}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await click("Start reading");
  await waitFor(
    () =>
      evaluate(
        `Boolean(${button("Next page")} && !${button("Next page")}.disabled)`,
      ),
    "reader ready",
  );
  imported = await evaluate(
    "Object.keys(JSON.parse(localStorage.getItem('mlibrary:v1')).shelf)",
  );
  imported = imported.filter(
    (id) => !Object.hasOwn(JSON.parse(original || '{"shelf":{}}').shelf, id),
  );
  await click("Reading settings");
  if (!initialAccess) {
    await click("Allow Do Not Disturb access");
    await waitFor(
      () =>
        command("shell", "dumpsys", "activity", "activities").includes(
          "NotificationPolicyAccessSettings",
        ) ||
        command("shell", "dumpsys", "activity", "activities").includes(
          "ZenAccessSettings",
        ),
      "Android permission settings opened",
    );
    command("shell", "input", "keyevent", "4");
    command("shell", "cmd", "notification", "allow_dnd", "app.mlibrary.reader");
    command("shell", "input", "keyevent", "3");
    resume();
  }
  await waitFor(
    async () => (await bridge("getComfortState()")).permission,
    "DND permission detected",
  );
  await click("Do Not Disturb");
  await waitFor(() => zen() === "3", "alarms-only DND enabled");
  await evaluate(
    `(()=>{const input=document.querySelector('#reading-brightness');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'35');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await waitFor(
    () => Number(brightness()) === 0.35,
    "native window brightness set to 35 percent",
  );
  assert.equal(
    command("shell", "settings", "get", "system", "screen_brightness"),
    systemBrightness,
  );
  await writeFile(
    "artifacts/v1-android-reading-focus.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 15000,
      maxBuffer: 16e6,
    }),
  );
  command("shell", "input", "keyevent", "3");
  await waitFor(() => zen() === "0", "DND restored while backgrounded");
  resume();
  await waitFor(
    () => zen() === "3" && Number(brightness()) === 0.35,
    "reading settings reapplied on return",
  );
  await evaluate(
    "document.querySelector('.reader-panel button[aria-label=Close]').click()",
  );
  await click("Back to library");
  await waitFor(
    () => zen() === "0" && Number(brightness()) === -1,
    "DND and brightness restored on reader exit",
  );
  command("shell", "cmd", "notification", "set_dnd", "none");
  await waitFor(() => zen() === "2", "existing stricter DND enabled for test");
  await bridge("setDoNotDisturb({enabled:true})");
  assert.equal(zen(), "2", "Reader does not weaken an existing stricter rule");
  await bridge("endReading()");
  assert.equal(zen(), "2", "Reader does not clear another DND rule");
  console.log("PASS pre-existing stricter DND preserved");
} finally {
  await bridge("endReading()").catch(() => {});
  command("shell", "cmd", "notification", "set_dnd", "off");
  if (!initialAccess)
    command(
      "shell",
      "cmd",
      "notification",
      "disallow_dnd",
      "app.mlibrary.reader",
    );
  if (original !== undefined) {
    await evaluate(
      `(async()=>{const original=${JSON.stringify(original)};if(original===null)localStorage.removeItem('mlibrary:v1');else localStorage.setItem('mlibrary:v1',original);const request=indexedDB.open('keyval-store');await new Promise((resolve,reject)=>{request.onerror=reject;request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('keyval')){db.close();resolve();return;}const tx=db.transaction('keyval','readwrite');for(const id of ${JSON.stringify(imported)})tx.objectStore('keyval').delete('book:'+id);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};});})()`,
    ).catch(() => {});
    await send("Page.reload").catch(() => {});
  }
  socket.close();
}
