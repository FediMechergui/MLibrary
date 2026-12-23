import { Capacitor, registerPlugin } from "@capacitor/core";
import type { AppState } from "../types";
import { restoreReadingCheckpoints } from "./reading-checkpoints";

const KEY = "mlibrary:v1";
export const nativeLibrary =
  Capacitor.getPlatform() === "android" &&
  Capacitor.isPluginAvailable("LibraryState") &&
  Capacitor.isPluginAvailable("OfflineBooks");

type Change = { section: "shelf" | "marks"; id: string; value?: string };
const database = registerPlugin<{
  read(): Promise<{ revision: number; json?: string }>;
  write(batch: {
    revision: number;
    state: string;
    changes: Change[];
  }): Promise<void>;
}>("LibraryState");

let revision = 0;
let committed: AppState | undefined;
let pending: AppState | undefined;
let writing: Promise<boolean> | undefined;
let saved = true;
const failure = () => window.dispatchEvent(new Event("mlibrary-storage-error"));

/** Do not replace a damaged or temporarily unreadable library with defaults. */
export async function openLibrary() {
  if (!nativeLibrary) return restoreReadingCheckpoints();
  const record = await database.read();
  revision = record.revision;
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new Error("Invalid library revision");
  const raw = revision ? record.json : await restoreReadingCheckpoints();
  if (revision && !raw) throw new Error("Missing native library");
  if (raw != null) {
    const state: AppState = JSON.parse(raw);
    const map = (value: unknown) =>
      !!value && typeof value === "object" && !Array.isArray(value);
    if (
      state?.version !== 1 ||
      !map(state.shelf) ||
      ((revision > 0 || state.marks !== undefined) && !map(state.marks)) ||
      Object.entries(state.shelf).some(
        ([id, entry]) => entry?.book?.id !== id,
      ) ||
      Object.values(state.marks || {}).some((mark) => !map(mark))
    )
      throw new Error("Invalid saved library");
    if (revision) {
      committed = state;
      mirror(state);
    } else {
      // Commit the legacy shelf before any React effect can change it.
      await write(state);
    }
  }
}

export function savedLibrary() {
  return nativeLibrary
    ? committed
    : JSON.parse(localStorage.getItem(KEY) || "null");
}

function mirror(state: AppState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The browser quota must never limit writes to Android's database.
    if (!nativeLibrary) throw new Error("Library storage unavailable");
  }
}

async function write(next: AppState) {
  const { shelf, marks, ...state } = next;
  const changes: Change[] = [];
  // Updates are immutable. Keep unchanged cover art and quotes off the bridge.
  for (const section of ["shelf", "marks"] as const) {
    const before = committed?.[section] || {};
    const after = next[section] || {};
    if (before === after) continue;
    for (const id of Object.keys(before))
      if (!Object.hasOwn(after, id)) changes.push({ section, id });
    for (const [id, entry] of Object.entries(after))
      if (before[id] !== entry)
        changes.push({ section, id, value: JSON.stringify(entry) });
  }
  await database.write({ revision, state: JSON.stringify(state), changes });
  revision++;
  committed = next;
  mirror(next);
}

// Submit the first transaction immediately. Coalesce any intervening changes
// against the last acknowledged state, including after a failed transaction.
async function drain() {
  while (pending) {
    const next = pending;
    pending = undefined;
    try {
      await write(next);
      saved = true;
    } catch {
      saved = false;
      failure();
    }
  }
  writing = undefined;
  return saved;
}

export function persistLibrary(next: AppState) {
  if (nativeLibrary) {
    pending = next;
    writing ??= drain();
    return true;
  }
  try {
    mirror(next);
    saved = true;
  } catch {
    saved = false;
    failure();
  }
  return saved;
}

/** Wait for durable confirmation before showing success or removing staged files. */
export function librarySaved(): Promise<boolean> {
  return writing ?? Promise.resolve(saved);
}
