// Many publishers ignore Range. Stop reading their response after the prefix,
// and never put that prefix into the reader's complete-file cache.
export const probeSize = 4096;

export async function readProbe(response, limit = probeSize, expectedSize) {
  if (!response.body) throw Error("Empty publisher response");
  const reader = response.body.getReader();
  try {
    const header = (name) => response.headers.get(name);
    const length = header("content-length");
    const declared = length === null ? undefined : Number(length);
    const partial = response.status === 206;
    if (
      (!partial && response.status !== 200) ||
      /text\/html|application\/(?:json|xhtml)/i.test(
        header("content-type") || "",
      ) ||
      !/^identity$/i.test(header("content-encoding") || "identity") ||
      (length !== null &&
        (!/^\d+$/.test(length) ||
          !Number.isSafeInteger(declared) ||
          declared <= 0))
    )
      throw Error("Invalid publisher response");
    const range = header("content-range");
    let size = declared;
    if (partial) {
      const match = /^bytes 0-(\d+)\/(\d+)$/.exec(range || "");
      size = Number(match?.[2]);
      const requested = Math.min(limit, size);
      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        Number(match[1]) !== requested - 1 ||
        (declared !== undefined && declared !== requested)
      )
        throw Error("Invalid publisher range");
    } else if (range !== null) throw Error("Unexpected partial response");
    if (expectedSize && size && expectedSize !== size)
      throw Error("Mismatched edition size");
    size ??= expectedSize;
    const bytes = Buffer.alloc(Math.min(limit, size ?? limit));
    let offset = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        if (size && offset !== bytes.length)
          throw Error("Incomplete publisher response");
        return { bytes: bytes.subarray(0, offset), size: size ?? offset };
      }
      const count = Math.min(value.byteLength, bytes.length - offset);
      if (count < value.byteLength && (partial || size <= limit))
        throw Error("Oversized publisher response");
      bytes.set(value.subarray(0, count), offset);
      offset += count;
      if (!partial && offset === limit && (!size || size > limit))
        return { bytes, size };
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function hasBookPrefix({ bytes, size }, format) {
  const complete = size === bytes.length;
  if (format === "pdf") {
    const header = bytes.toString("latin1");
    return (
      /^%PDF-[12]\.\d/.test(header) &&
      !/\/Encrypt\b/.test(header) &&
      (!complete || bytes.includes("%%EOF"))
    );
  }
  if (format === "epub")
    return (
      bytes.length >= 58 &&
      bytes.readUInt32LE(0) === 0x04034b50 &&
      !(bytes.readUInt16LE(6) & 1) &&
      (bytes.includes("mimetypeapplication/epub+zip") ||
        bytes.includes("META-INF/container.xml")) &&
      (!complete || bytes.includes("PK\x05\x06"))
    );
  return false;
}
