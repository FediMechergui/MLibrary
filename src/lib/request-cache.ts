type Job<T> = {
  promise: Promise<T>;
  controller: AbortController;
  users: Set<symbol>;
};
const results = new Map<string, { value: unknown; expires: number }>();
const pending = new Map<string, Job<unknown>>();

/** Share reads, but cancel upstream only when the last caller has left. */
export function cachedRequest<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
  ttl = 60000,
): Promise<T> {
  signal?.throwIfAborted();
  const hit = results.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value as T);
  let job = pending.get(key) as Job<T> | undefined;
  if (!job) {
    const controller = new AbortController();
    const created: Job<T> = {
      controller,
      users: new Set(),
      promise: Promise.resolve().then(() => load(controller.signal)),
    };
    created.promise = created.promise
      .then((value) => {
        if (!controller.signal.aborted && ttl > 0) {
          if (results.size >= 48) results.delete(results.keys().next().value!);
          const partial = !!(value as { errors?: unknown[] }).errors?.length;
          results.set(key, {
            value,
            expires: Date.now() + (partial ? Math.min(ttl, 5000) : ttl),
          });
        }
        return value;
      })
      .finally(() => {
        if (pending.get(key) === created) pending.delete(key);
      });
    pending.set(key, created);
    job = created;
  }
  const current = job,
    token = Symbol();
  current.users.add(token);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      settled = true;
      signal?.removeEventListener("abort", abort);
      current.users.delete(token);
    };
    const abort = () => {
      if (settled) return;
      finish();
      reject(signal?.reason || new DOMException("Aborted", "AbortError"));
      if (!current.users.size) {
        current.controller.abort();
        if (pending.get(key) === current) pending.delete(key);
      }
    };
    signal?.addEventListener("abort", abort, { once: true });
    current.promise.then(
      (value) => {
        if (!settled) {
          finish();
          resolve(value);
        }
      },
      (error) => {
        if (!settled) {
          finish();
          reject(error);
        }
      },
    );
    if (signal?.aborted) abort();
  });
}
export const clearRequestCache = () => results.clear();
