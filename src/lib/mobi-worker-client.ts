import type { PreparedMobi, MobiTargets } from "./mobi-worker";

export async function prepareMobi(data: ArrayBuffer, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./mobi-worker.ts", import.meta.url), {
    type: "module",
  });
  let id = 0;
  const pending = new Map<
    number,
    {
      resolve: (value: any) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const dispose = () => {
    signal?.removeEventListener("abort", dispose);
    worker.postMessage({ type: "dispose" });
    worker.terminate();
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(new Error("MOBI conversion stopped"));
    }
    pending.clear();
  };
  signal?.addEventListener("abort", dispose, { once: true });
  const request = <T>(
    type: string,
    values: object,
    transfer: Transferable[] = [],
  ) =>
    new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted();
      const key = ++id;
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error("MOBI_TIMEOUT"));
        dispose();
      }, 60000);
      pending.set(key, { resolve, reject, timer });
      worker.postMessage({ id: key, type, ...values }, transfer);
    });
  worker.onmessage = ({ data: message }) => {
    const job = pending.get(message.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(message.id);
    if (message.error) job.reject(new Error(message.error));
    else job.resolve(message.result);
  };
  worker.onerror = () => {
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(new Error("MOBI conversion failed"));
    }
    pending.clear();
    dispose();
  };
  try {
    const prepared = await request<PreparedMobi>("prepare", { data }, [data]);
    return {
      ...prepared,
      resolve: (hrefs: string[]) => request<MobiTargets>("resolve", { hrefs }),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
