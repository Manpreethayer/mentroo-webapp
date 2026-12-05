/**
 * Zip files, without a library, for Mentroo backups. Written from Blobs without copying them
 * into memory (a backup can hold several 500 MB books): PDFs and images are stored as they are
 * (they're compressed already), text is deflated. Zip64 when the archive passes 4 GB. Any zip
 * tool can open the result; reading supports stored and deflated entries (so a backup that was
 * re-zipped by another tool still imports).
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 of a Blob, read a piece at a time. */
export async function crc32(blob: Blob) {
  let c = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; i++)
      c = (CRC_TABLE[(c ^ (value[i] as number)) & 0xff] as number) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(blob: Blob) {
  const stream = blob.stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Response(stream).blob();
}

export interface ZipEntry {
  name: string;
  data: Blob;
  /** Deflate it (text); otherwise stored as is. */
  compress?: boolean;
}

const MAX32 = 0xffffffff;
const enc = new TextEncoder();

/** DOS time and date for an entry. */
function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Build a zip from entries. `onProgress` gets the fraction of bytes done. */
export async function writeZip(entries: ZipEntry[], onProgress?: (fraction: number) => void) {
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  const { time, date } = dosTime(new Date());
  let offset = 0;
  const total = entries.reduce((n, e) => n + e.data.size, 0) || 1;
  let read = 0;

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = await crc32(e.data);
    const body = e.compress ? await deflate(e.data) : e.data;
    const method = e.compress ? 8 : 0;
    const size = e.data.size;
    const csize = body.size;
    // Entries are at most a few hundred MB: only the archive (its offsets) can pass 4 GB.
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, method, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, csize, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name as Uint8Array<ArrayBuffer>, body);

    const far = offset >= MAX32;
    const extra = far ? new DataView(new ArrayBuffer(12)) : null;
    if (extra) {
      extra.setUint16(0, 0x0001, true); // zip64: the offset
      extra.setUint16(2, 8, true);
      extra.setBigUint64(4, BigInt(offset), true);
    }
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 45, true);
    cd.setUint16(6, far ? 45 : 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, method, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, csize, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint16(30, extra ? extra.byteLength : 0, true);
    cd.setUint32(42, far ? MAX32 : offset, true);
    const record = new Uint8Array(new ArrayBuffer(46 + name.length + (extra?.byteLength ?? 0)));
    record.set(new Uint8Array(cd.buffer), 0);
    record.set(name, 46);
    if (extra) record.set(new Uint8Array(extra.buffer), 46 + name.length);
    central.push(record);

    offset += 30 + name.length + csize;
    read += size;
    onProgress?.(read / total);
  }

  const cdOffset = offset;
  const cdSize = central.reduce((n, r) => n + r.length, 0);
  parts.push(...central);
  const zip64 = cdOffset >= MAX32 || cdOffset + cdSize >= MAX32 || entries.length >= 0xffff;
  if (zip64) {
    const rec = new DataView(new ArrayBuffer(56));
    rec.setUint32(0, 0x06064b50, true);
    rec.setBigUint64(4, 44n, true);
    rec.setUint16(12, 45, true);
    rec.setUint16(14, 45, true);
    rec.setBigUint64(24, BigInt(entries.length), true);
    rec.setBigUint64(32, BigInt(entries.length), true);
    rec.setBigUint64(40, BigInt(cdSize), true);
    rec.setBigUint64(48, BigInt(cdOffset), true);
    const loc = new DataView(new ArrayBuffer(20));
    loc.setUint32(0, 0x07064b50, true);
    loc.setBigUint64(8, BigInt(cdOffset + cdSize), true);
    loc.setUint32(16, 1, true);
    parts.push(rec.buffer, loc.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, zip64 ? 0xffff : entries.length, true);
  end.setUint16(10, zip64 ? 0xffff : entries.length, true);
  end.setUint32(12, zip64 ? MAX32 : cdSize, true);
  end.setUint32(16, zip64 ? MAX32 : cdOffset, true);
  parts.push(end.buffer);
  return new Blob(parts, { type: 'application/zip' });
}

/** Thrown for anything that isn't a zip we can read. */
export class ZipError extends Error {}

const view = async (blob: Blob, start: number, length: number) =>
  new DataView(await blob.slice(start, start + length).arrayBuffer());

export interface ZipReader {
  names: string[];
  /** An entry's contents, or null if there's no such entry. */
  get(name: string): Promise<Blob | null>;
}

/** Open a zip: its entries are read only when asked for. */
export async function readZip(blob: Blob): Promise<ZipReader> {
  // The end record is in the last 22 bytes, unless there's a comment (up to 64 KB).
  const tailStart = Math.max(0, blob.size - 22 - 0xffff);
  const tail = await view(blob, tailStart, blob.size - tailStart);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--)
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new ZipError('That file isn’t a Mentroo backup (not a zip).');
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (cdOffset === MAX32 || cdSize === MAX32 || count === 0xffff) {
    const locAt = tailStart + eocd - 20;
    const loc = await view(blob, locAt, 20);
    if (loc.getUint32(0, true) !== 0x07064b50) throw new ZipError('That zip is damaged.');
    const rec = await view(blob, Number(loc.getBigUint64(8, true)), 56);
    count = Number(rec.getBigUint64(32, true));
    cdSize = Number(rec.getBigUint64(40, true));
    cdOffset = Number(rec.getBigUint64(48, true));
  }

  const cd = await view(blob, cdOffset, cdSize);
  const dec = new TextDecoder();
  const entries = new Map<string, { offset: number; csize: number; method: number }>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new ZipError('That zip is damaged.');
    const method = cd.getUint16(p + 10, true);
    let csize = cd.getUint32(p + 20, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    // Zip64 extra: the fields that didn't fit, in this order.
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true);
      const len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === MAX32) {
          size = Number(cd.getBigUint64(q, true));
          q += 8;
        }
        if (csize === MAX32) {
          csize = Number(cd.getBigUint64(q, true));
          q += 8;
        }
        if (offset === MAX32) offset = Number(cd.getBigUint64(q, true));
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) entries.set(name, { offset, csize, method });
    p = extraEnd + commentLen;
  }

  return {
    names: [...entries.keys()],
    async get(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      const local = await view(blob, entry.offset, 30);
      if (local.getUint32(0, true) !== 0x04034b50) throw new ZipError('That zip is damaged.');
      const start = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      const data = blob.slice(start, start + entry.csize);
      if (entry.method === 0) return data;
      if (entry.method === 8)
        return new Response(
          data.stream().pipeThrough(new DecompressionStream('deflate-raw')),
        ).blob();
      throw new ZipError(`${name} is packed in a way Mentroo can’t read.`);
    },
  };
}
