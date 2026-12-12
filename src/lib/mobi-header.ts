/** Validate the Palm database before parsing; encrypted content is never decoded. */
export function mobiVersion(data: ArrayBuffer) {
  const view = new DataView(data);
  const text = (offset: number, length: number) =>
    new TextDecoder().decode(data.slice(offset, offset + length));
  if (data.byteLength < 86 || text(60, 8) !== "BOOKMOBI")
    throw new Error("Invalid MOBI file");
  const count = view.getUint16(76);
  if (!count || 78 + count * 8 > data.byteLength)
    throw new Error("Invalid MOBI records");
  let previous = 78 + count * 8;
  for (let i = 0; i < count; i++) {
    const offset = view.getUint32(78 + i * 8);
    if (offset < previous || offset > data.byteLength)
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
    if (first + 132 > end || text(first + 16, 4) !== "MOBI")
      throw new Error("Invalid MOBI header");
    if (view.getUint16(first + 12) !== 0) throw new Error("MOBI_DRM");
    if (view.getUint16(first + 8) >= count - record)
      throw new Error("MOBI content incomplete");
    // Validate the declared text against the available record capacity rather
    // than imposing a fixed size limit on complete books.
    const textRecords = view.getUint16(first + 8);
    const recordSize = view.getUint16(first + 10);
    if (
      !textRecords ||
      !recordSize ||
      view.getUint32(first + 4) > textRecords * recordSize
    )
      throw new Error("Invalid MOBI text length");
    const length = view.getUint32(first + 20);
    if (length < 116 || first + 16 + length > end)
      throw new Error("Invalid MOBI header");
    const version = view.getUint32(first + 36);
    if (version >= 8 && length < 248) throw new Error("Invalid KF8 header");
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
  const length = view.getUint32(first + 20);
  const padding = Math.max(0, 232 - length);
  const missingMetadata = !(view.getUint32(first + 128) & 64);
  const delta = padding + (missingMetadata ? 12 : 0);
  if (!delta) return data;
  // Legacy MOBI headers can end before the optional trailing-flags/index fields.
  // Pad absent fields without reading EXTH/title bytes as header values. Preserve
  // every content record, and supply empty EXTH only when it was omitted.
  const position = first + 16 + length;
  const bytes = new Uint8Array(data.byteLength + delta);
  bytes.set(new Uint8Array(data, 0, position));
  bytes.set(new Uint8Array(data, position), position + delta);
  const output = new DataView(bytes.buffer);
  output.setUint32(first + 20, length + padding);
  if (length < 228) output.setUint32(first + 240, 0);
  if (length < 232) output.setUint32(first + 244, 0xffffffff);
  if (missingMetadata) {
    bytes.set(new TextEncoder().encode("EXTH"), position + padding);
    output.setUint32(position + padding + 4, 12);
  }
  output.setUint32(first + 128, view.getUint32(first + 128) | 64);
  const title = view.getUint32(first + 84);
  if (first + title >= position) output.setUint32(first + 84, title + delta);
  for (let i = 1; i < view.getUint16(76); i++)
    output.setUint32(78 + i * 8, view.getUint32(78 + i * 8) + delta);
  return bytes.buffer;
}
