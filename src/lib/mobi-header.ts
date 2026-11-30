const LIMIT = 50 * 1024 * 1024;

/** Validate the Palm database before parsing; encrypted content is never decoded. */
export function mobiVersion(data: ArrayBuffer) {
  const view = new DataView(data);
  const text = (offset: number, length: number) =>
    new TextDecoder().decode(data.slice(offset, offset + length));
  if (
    data.byteLength < 86 ||
    data.byteLength > LIMIT ||
    text(60, 8) !== "BOOKMOBI"
  )
    throw new Error("Invalid MOBI file");
  const count = view.getUint16(76);
  if (!count || count > 20000 || 78 + count * 8 > data.byteLength)
    throw new Error("Invalid MOBI records");
  let previous = 78 + count * 8 - 1;
  for (let i = 0; i < count; i++) {
    const offset = view.getUint32(78 + i * 8);
    if (offset <= previous || offset >= data.byteLength)
      throw new Error("Invalid MOBI records");
    previous = offset;
  }
  const header = (record: number, depth = 0): number => {
    if (record >= count || depth > 1) throw new Error("Invalid MOBI boundary");
    const first = view.getUint32(78 + record * 8);
    const end =
      record + 1 < count
        ? view.getUint32(78 + (record + 1) * 8)
        : data.byteLength;
    if (first + 248 > end || text(first + 16, 4) !== "MOBI")
      throw new Error("Invalid MOBI header");
    if (view.getUint16(first + 12) !== 0) throw new Error("MOBI_DRM");
    if (
      view.getUint32(first + 4) > LIMIT ||
      view.getUint16(first + 8) >= count - record
    )
      throw new Error("MOBI content too large or incomplete");
    const length = view.getUint32(first + 20);
    if (length < 232 || first + 16 + length > end)
      throw new Error("Invalid MOBI header");
    const version = view.getUint32(first + 36);
    if (view.getUint32(first + 128) & 64) {
      const start = first + 16 + length;
      if (start + 12 > end || text(start, 4) !== "EXTH")
        throw new Error("Invalid MOBI metadata");
      const limit = start + view.getUint32(start + 4);
      if (limit > end || limit < start + 12)
        throw new Error("Invalid MOBI metadata");
      let pos = start + 12;
      const fields = view.getUint32(start + 8);
      for (let i = 0; i < fields; i++) {
        if (pos + 8 > limit) throw new Error("Invalid MOBI metadata");
        const size = view.getUint32(pos + 4);
        if (size < 8 || pos + size > limit)
          throw new Error("Invalid MOBI metadata");
        if (version < 8 && view.getUint32(pos) === 121 && size >= 12) {
          const boundary = view.getUint32(pos + 8);
          if (boundary !== 0xffffffff) return header(boundary, depth + 1);
        }
        pos += size;
      }
    }
    return version;
  };
  return header(0);
}

export function withOptionalMetadata(data: ArrayBuffer) {
  const view = new DataView(data),
    first = view.getUint32(78);
  if (view.getUint32(first + 128) & 64) return data;
  // The parser expects EXTH even when a legacy MOBI legitimately omits it.
  // Insert an empty metadata record and move subsequent Palm record offsets.
  const position = first + 16 + view.getUint32(first + 20);
  const bytes = new Uint8Array(data.byteLength + 12);
  bytes.set(new Uint8Array(data, 0, position));
  bytes.set(new Uint8Array(data, position), position + 12);
  const output = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("EXTH"), position);
  output.setUint32(position + 4, 12);
  output.setUint32(first + 128, view.getUint32(first + 128) | 64);
  const title = view.getUint32(first + 84);
  if (first + title >= position) output.setUint32(first + 84, title + 12);
  for (let i = 1; i < view.getUint16(76); i++)
    output.setUint32(78 + i * 8, view.getUint32(78 + i * 8) + 12);
  return bytes.buffer;
}
