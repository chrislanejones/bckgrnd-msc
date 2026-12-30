/**
 * A ZIP written without compression (Night 27): several WAVs as one download, which is the
 * one way every shell can hand over a set of files. Audio hardly compresses, and a stored
 * entry needs only its length and checksum, both known by the time the headers are built.
 *
 * Pure: no DOM. The contents stay with the caller; this makes only what goes around them.
 */

const TABLES = (() => {
  // Eight tables, so the checksum takes eight bytes a step: a set of stems is hundreds of MB.
  const t = Array.from({ length: 8 }, () => new Uint32Array(256));
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    t[0]![n] = c >>> 0;
  }
  for (let i = 1; i < 8; i++) for (let n = 0; n < 256; n++) t[i]![n] = (t[i - 1]![n]! >>> 8) ^ t[0]![t[i - 1]![n]! & 255]!;
  return t;
})();

/** CRC-32, carried on from `crc` (0 to start). */
export function crc32(bytes: Uint8Array, crc = 0): number {
  const [t0, t1, t2, t3, t4, t5, t6, t7] = TABLES as [Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  let c = ~crc >>> 0;
  let i = 0;
  for (const end = bytes.length - 7; i < end; i += 8) {
    c ^= bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 24);
    c = t7[c & 255]! ^ t6[(c >>> 8) & 255]! ^ t5[(c >>> 16) & 255]! ^ t4[c >>> 24]!
      ^ t3[bytes[i + 4]!]! ^ t2[bytes[i + 5]!]! ^ t1[bytes[i + 6]!]! ^ t0[bytes[i + 7]!]!;
  }
  for (; i < bytes.length; i++) c = (c >>> 8) ^ t0[(c ^ bytes[i]!) & 255]!;
  return ~c >>> 0;
}

/**
 * The checksum of A followed by B, from their checksums and B's length: a WAV's header is
 * only known once the audio after it has gone by. Running B's length in zero bytes over A's
 * checksum is a linear map, applied here by repeated squaring (zlib's `crc32_combine`).
 */
export function crc32Join(a: number, b: number, bBytes: number): number {
  const times = (m: Uint32Array, v: number) => {
    let sum = 0;
    for (let i = 0; v; v >>>= 1, i++) if (v & 1) sum ^= m[i]!;
    return sum >>> 0;
  };
  // One zero bit, then squared three times: one zero byte.
  let m = Uint32Array.from({ length: 32 }, (_, i) => (i ? 1 << (i - 1) : 0xedb88320));
  const square = () => { const from = m; m = from.map((v) => times(from, v)); };
  square(); square(); square();
  let out = a >>> 0;
  for (let n = bBytes; n > 0; n = Math.floor(n / 2)) {
    if (n % 2) out = times(m, out);
    square();
  }
  return (out ^ b) >>> 0;
}

export type ZipEntry = {
  /** With `/` for folders. */
  name: string;
  size: number;
  crc: number;
};

/** What this format's plain (32-bit) headers can describe. */
const MAX_ZIP_BYTES = 0xffffffff;

/**
 * The bytes before each entry's contents, and the directory after the last one. The file is
 * `headers[0]`, contents 0, `headers[1]`, contents 1, …, `end`. Dated 1980-01-01, the
 * format's zero, so the same render gives the same file.
 */
export function zipLayout(entries: readonly ZipEntry[]): { headers: Uint8Array[]; end: Uint8Array; bytes: number } {
  const headers: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const local = new Uint8Array(30 + name.length);
    const central = new Uint8Array(46 + name.length);
    // The fields both records share, from "version needed" to "extra length".
    const shared = (v: DataView, o: number) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); // UTF-8 names
      v.setUint16(o + 4, 0, true); // stored
      v.setUint16(o + 6, 0, true); v.setUint16(o + 8, 0x21, true);
      v.setUint32(o + 10, e.crc, true); v.setUint32(o + 14, e.size, true); v.setUint32(o + 18, e.size, true);
      v.setUint16(o + 22, name.length, true); v.setUint16(o + 24, 0, true);
    };
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true); shared(l, 4); local.set(name, 30);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); shared(c, 6); c.setUint32(42, at, true); central.set(name, 46);
    headers.push(local); directory.push(central);
    at += local.length + e.size;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const bytes = at + size + 22;
  if (bytes > MAX_ZIP_BYTES || entries.length > 0xffff) throw new Error('These files are too large for one ZIP.');
  const end = new Uint8Array(size + 22);
  let o = 0;
  for (const d of directory) { end.set(d, o); o += d.length; }
  const v = new DataView(end.buffer, o);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, entries.length, true); v.setUint16(10, entries.length, true);
  v.setUint32(12, size, true); v.setUint32(16, at, true);
  return { headers, end, bytes };
}
