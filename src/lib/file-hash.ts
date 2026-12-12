import { sha256 } from "js-sha256";

/** Keep existing SHA-256 book IDs without materializing the complete file. */
export async function hashBookFile(file: Blob, signal?: AbortSignal) {
  const hash = sha256.create();
  for (let start = 0; start < file.size; start += 1024 * 1024) {
    signal?.throwIfAborted();
    hash.update(await file.slice(start, start + 1024 * 1024).arrayBuffer());
  }
  signal?.throwIfAborted();
  return hash.hex();
}
