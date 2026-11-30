// Original two-chapter Palm database fixture. No third-party book content.
export function mobiFixture({
  encrypted = false,
  compressed = false,
  exth = true,
  headerLength = 232,
} = {}) {
  const title = Buffer.from("MOBI reading test");
  const text = Buffer.from(
    '<html><head></head><body><h1>First chapter</h1><p>A reader keeps a small notebook filled with memorable passages and ideas worth returning to.</p><img recindex="1"/><mbp:pagebreak/><h1>Second chapter</h1><p>Bonjour, voilà un livre. مرحباً بالعالم. Every chapter opens another possibility.</p></body></html>',
  );
  const fields = [
    [100, Buffer.from("MLibrary Test Author")],
    [503, title],
    [524, Buffer.from("en")],
  ];
  const records = fields.map(([id, bytes]) => {
    const record = Buffer.alloc(8 + bytes.length);
    record.writeUInt32BE(id);
    record.writeUInt32BE(record.length, 4);
    bytes.copy(record, 8);
    return record;
  });
  const metadata = Buffer.alloc(12);
  metadata.write("EXTH");
  metadata.writeUInt32BE(12 + records.reduce((sum, r) => sum + r.length, 0), 4);
  metadata.writeUInt32BE(records.length, 8);
  const extra = exth ? Buffer.concat([metadata, ...records]) : Buffer.alloc(0);
  const header = Buffer.alloc(248);
  header.writeUInt16BE(compressed ? 2 : 1);
  header.writeUInt32BE(text.length, 4);
  header.writeUInt16BE(1, 8);
  header.writeUInt16BE(4096, 10);
  header.writeUInt16BE(encrypted ? 2 : 0, 12);
  header.write("MOBI", 16);
  header.writeUInt32BE(232, 20);
  header.writeUInt32BE(2, 24);
  header.writeUInt32BE(65001, 28);
  header.writeUInt32BE(42, 32);
  header.writeUInt32BE(6, 36);
  header.writeUInt32BE(header.length + extra.length, 84);
  header.writeUInt32BE(title.length, 88);
  header.writeUInt8(9, 95);
  header.writeUInt32BE(2, 108);
  header.writeUInt32BE(exth ? 64 : 0, 128);
  header.writeUInt32BE(0xffffffff, 244);
  const textRecord = compressed
    ? Buffer.concat(
        Array.from({ length: Math.ceil(text.length / 8) }, (_, i) => {
          const part = text.subarray(i * 8, i * 8 + 8);
          return Buffer.concat([Buffer.from([part.length]), part]);
        }),
      )
    : text;
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
    "base64",
  );
  header.writeUInt32BE(headerLength, 20);
  header.writeUInt32BE(16 + headerLength + extra.length, 84);
  const content = [
    Buffer.concat([header.subarray(0, 16 + headerLength), extra, title]),
    textRecord,
    image,
  ];
  const pdb = Buffer.alloc(78 + content.length * 8 + 2);
  pdb.write("MOBI reading test");
  pdb.write("BOOKMOBI", 60);
  pdb.writeUInt16BE(content.length, 76);
  let offset = pdb.length;
  content.forEach((record, i) => {
    pdb.writeUInt32BE(offset, 78 + i * 8);
    offset += record.length;
  });
  return Buffer.concat([pdb, ...content]);
}
