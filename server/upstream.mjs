import { setTimeout as delay } from "node:timers/promises";
import { AsyncLocalStorage } from "node:async_hooks";
import { sourceFromUrl, sourcePolicy } from "./source-policy.mjs";
const hosts = new Map();
const budgets = new AsyncLocalStorage();
export function withUpstreamDeadline(milliseconds, run, signal) {
  const parent = budgets.getStore();
  // Nested resolution (e.g. Open Library) must not extend a probe's budget.
  const deadline = Math.min(
    Date.now() + milliseconds,
    parent?.deadline ?? Infinity,
  );
  return budgets.run({ deadline, signal: signal ?? parent?.signal }, run);
}
export function upstreamSignal() {
  return budgets.getStore()?.signal;
}
export function retryAfterMs(value, now = Date.now()) {
  const seconds = Number(value);
  const ms =
    value && Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(value || "") - now;
  return Math.max(1000, Math.min(3600000, Number.isFinite(ms) ? ms : 60000));
}
export function upstreamDiagnostics() {
  return [...hosts].map(([host, s]) => ({
    host,
    requests: s.requests,
    retries: s.retries,
    lastStatus: s.lastStatus,
    cooldownUntil:
      s.cooldown > Date.now() ? new Date(s.cooldown).toISOString() : null,
  }));
}
export async function upstreamFetch(
  url,
  { timeoutMs, retries, ...options } = {},
) {
  const host = new URL(url).hostname,
    source = sourceFromUrl(url),
    policy = sourcePolicy(source);
  timeoutMs ??= policy.timeoutMs;
  retries ??= policy.retries;
  const budget = budgets.getStore();
  if (budget) retries = 0;
  if (budget?.signal) {
    options.signal = options.signal
      ? AbortSignal.any([budget.signal, options.signal])
      : budget.signal;
  }
  if (!hosts.has(host)) {
    if (hosts.size >= 64) hosts.delete(hosts.keys().next().value);
    hosts.set(host, {
      next: 0,
      cooldown: 0,
      requests: 0,
      retries: 0,
      lastStatus: null,
    });
  }
  const state = hosts.get(host),
    method = (options.method || "GET").toUpperCase();
  if (!["GET", "HEAD"].includes(method)) retries = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    options.signal?.throwIfAborted();
    if (state.cooldown > Date.now())
      throw Object.assign(
        new Error("Source is limiting requests; wait before retrying."),
        {
          status: 429,
          retryAfter: Math.ceil((state.cooldown - Date.now()) / 1000),
        },
      );
    const wait = Math.max(0, state.next - Date.now());
    if (budget && Date.now() + wait >= budget.deadline)
      throw new DOMException("Source search deadline exceeded", "TimeoutError");
    if (wait > 5000)
      throw Object.assign(
        new Error("Source request queue is busy. Retry shortly."),
        { status: 429, retryAfter: 5 },
      );
    state.next = Date.now() + wait + (source === "openlibrary" ? 1100 : 150);
    if (wait) await delay(wait, undefined, { signal: options.signal });
    if (state.cooldown > Date.now())
      throw Object.assign(
        new Error("Source is limiting requests; wait before retrying."),
        {
          status: 429,
          retryAfter: Math.ceil((state.cooldown - Date.now()) / 1000),
        },
      );
    try {
      const remaining = budget ? budget.deadline - Date.now() : timeoutMs;
      if (remaining <= 0)
        throw new DOMException(
          "Source search deadline exceeded",
          "TimeoutError",
        );
      const timeout = AbortSignal.timeout(
        Math.max(1, Math.min(timeoutMs, remaining)),
      );
      state.requests++;
      const response = await fetch(url, {
        ...options,
        signal: options.signal
          ? AbortSignal.any([options.signal, timeout])
          : timeout,
        headers: {
          "User-Agent": `MLibrary/1.9 (${process.env.CATALOG_CONTACT || "https://github.com/FediMechergui/MLibrary"})`,
          ...options.headers,
        },
      });
      state.lastStatus = response.status;
      if (response.status === 429)
        state.cooldown =
          Date.now() + retryAfterMs(response.headers.get("retry-after"));
      if (attempt < retries && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        state.retries++;
        await delay(300 * (attempt + 1), undefined, { signal: options.signal });
        continue;
      }
      return response;
    } catch (error) {
      if (
        attempt >= retries ||
        options.signal?.aborted ||
        !(error instanceof TypeError || error.name === "TimeoutError")
      )
        throw error;
      state.retries++;
      await delay(300 * (attempt + 1), undefined, { signal: options.signal });
    }
  }
}
