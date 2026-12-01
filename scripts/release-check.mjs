import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";

const read = (file) => readFileSync(file, "utf8");
const version = JSON.parse(read("package.json")).version;
const lock = JSON.parse(read("package-lock.json"));
const gradle = read("android/app/build.gradle");
const code = Number(gradle.match(/versionCode\s+(\d+)/)?.[1]);
const nativeVersion = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
const apiVersion = read("server/api.mjs").match(/version:\s*"([^"]+)"/)?.[1];
const shellVersion = read("public/sw.js").match(
  /const VERSION = "mlibrary-shell-([^"]+)"/,
)?.[1];
if (
  !/^\d+\.\d+\.\d+$/.test(version) ||
  !code ||
  [
    lock.version,
    lock.packages[""].version,
    nativeVersion,
    apiVersion,
    shellVersion,
  ].some((v) => v !== version)
)
  throw Error(
    "Release versions differ between package.json, lockfile, Android, API health, or the web offline cache.",
  );
console.log(`Versions agree: ${version}, Android version code ${code}.`);

const apk = process.argv[2];
if (apk) {
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    (process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, "Android", "Sdk"));
  if (!sdk) throw Error("Set ANDROID_HOME to verify an APK.");
  const tools = join(
    sdk,
    "build-tools",
    readdirSync(join(sdk, "build-tools"))
      .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0],
  );
  const windows = process.platform === "win32";
  // Invoke the signer JAR directly, avoiding Windows shell interpolation.
  const java = process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, "bin", windows ? "java.exe" : "java")
    : "java";
  const signature = execFileSync(
    java,
    [
      "-jar",
      join(tools, "lib", "apksigner.jar"),
      "verify",
      "--print-certs",
      apk,
    ],
    { encoding: "utf8" },
  );
  const certificate = signature
    .match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i)?.[1]
    .toLowerCase();
  // See docs/WORKFLOW.md: GitHub updates must keep their existing certificate.
  const pinned = read("scripts/release-certificate.sha256").trim();
  if (certificate !== pinned)
    throw Error(
      "APK certificate differs from the existing GitHub release. Do not publish it as an update.",
    );
  const info = execFileSync(
    join(tools, windows ? "aapt.exe" : "aapt"),
    ["dump", "badging", apk],
    { encoding: "utf8" },
  );
  const identity = info.split(/\r?\n/)[0];
  if (
    !identity.includes("name='app.mlibrary.reader'") ||
    !identity.includes(`versionCode='${code}'`) ||
    !identity.includes(`versionName='${version}'`)
  )
    throw Error("APK identity does not match this checkout.");
  console.log(identity);
  console.log(
    `Signing certificate verified. SHA256 ${createHash("sha256").update(readFileSync(apk)).digest("hex")}`,
  );
}
