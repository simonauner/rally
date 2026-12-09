/**
 * Pure helpers for a player's own stage (src/custom/): Sweden's map projection, and reading the parts of a GeoTIFF
 * that are needed from a large file over range requests. Ported from tools/stages/lidar.py and forest.py.
 */

export interface LatLon {
  lat: number;
  lon: number;
}

/** Metres per degree of latitude, as in the stage generator. */
export const KY = 110540;
/** Metres per degree of longitude at a latitude. */
export const kx = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);

/** WGS84 -> SWEREF 99 TM (easting, northing), Lantmäteriet's Gauss-Krüger formulas. */
export function sweref(lat: number, lon: number): [number, number] {
  const a = 6378137.0, f = 1 / 298.257222101, e2 = f * (2 - f), n = f / (2 - f);
  const ar = (a / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64);
  const A = e2, B = (5 * e2 ** 2 - e2 ** 3) / 6, C = (104 * e2 ** 3 - 45 * e2 ** 4) / 120, D = (1237 * e2 ** 4) / 1260;
  const b1 = n / 2 - (2 * n ** 2) / 3 + (5 * n ** 3) / 16 + (41 * n ** 4) / 180;
  const b2 = (13 * n ** 2) / 48 - (3 * n ** 3) / 5 + (557 * n ** 4) / 1440;
  const b3 = (61 * n ** 3) / 240 - (103 * n ** 4) / 140;
  const b4 = (49561 * n ** 4) / 161280;
  const phi = (lat * Math.PI) / 180, dl = ((lon - 15) * Math.PI) / 180;
  const s = Math.sin(phi);
  const ps = phi - s * Math.cos(phi) * (A + B * s ** 2 + C * s ** 4 + D * s ** 6);
  const xi = Math.atan(Math.tan(ps) / Math.cos(dl)), eta = Math.atanh(Math.cos(ps) * Math.sin(dl));
  const N =
    0.9996 * ar * (xi + b1 * Math.sin(2 * xi) * Math.cosh(2 * eta) + b2 * Math.sin(4 * xi) * Math.cosh(4 * eta) + b3 * Math.sin(6 * xi) * Math.cosh(6 * eta) + b4 * Math.sin(8 * xi) * Math.cosh(8 * eta));
  const E =
    0.9996 * ar * (eta + b1 * Math.cos(2 * xi) * Math.sinh(2 * eta) + b2 * Math.cos(4 * xi) * Math.sinh(4 * eta) + b3 * Math.cos(6 * xi) * Math.sinh(6 * eta) + b4 * Math.cos(8 * xi) * Math.sinh(8 * eta)) +
    500000;
  return [E, N];
}

/** Bytes [start, start + length) of a file, or null where the file doesn't exist (e.g. no terrain tile at sea). */
export type RangeGet = (url: string, start: number, length: number) => Promise<Uint8Array | null>;

const TYPE_SIZE: Record<number, number> = { 1: 1, 3: 2, 4: 4, 12: 8, 16: 8, 17: 8 };

/** The tags of a TIFF's first directory: each tag's type, count and where its values are, absolute in the file. */
export interface TiffTags {
  big: boolean;
  tags: Map<number, { type: number; count: number; at: number; inline?: Uint8Array }>;
}

/**
 * Parses the first image directory of a little-endian TIFF or BigTIFF from its first bytes. Values that don't fit in
 * the entry are pointed at (`at`), to be read with another range; those that fit are kept (`inline`).
 */
export function parseTiffHeader(head: Uint8Array, readMore: (at: number, length: number) => Promise<Uint8Array>): Promise<TiffTags> {
  return (async () => {
    const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (v.getUint16(0, true) !== 0x4949) throw new Error('expected a little-endian TIFF');
    const big = v.getUint16(2, true) === 43;
    const ifd = big ? Number(v.getBigUint64(8, true)) : v.getUint32(4, true);
    const countSize = big ? 8 : 2, entry = big ? 20 : 12;
    let dir: DataView;
    const n0 = ifd + countSize <= head.length ? (big ? Number(v.getBigUint64(ifd, true)) : v.getUint16(ifd, true)) : -1;
    if (n0 >= 0 && ifd + countSize + n0 * entry <= head.length) dir = new DataView(head.buffer, head.byteOffset + ifd, countSize + n0 * entry);
    else {
      const c = await readMore(ifd, countSize);
      const cv = new DataView(c.buffer, c.byteOffset, c.byteLength);
      const n = big ? Number(cv.getBigUint64(0, true)) : cv.getUint16(0, true);
      const b = await readMore(ifd, countSize + n * entry);
      dir = new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    const n = big ? Number(dir.getBigUint64(0, true)) : dir.getUint16(0, true);
    const tags: TiffTags['tags'] = new Map();
    for (let i = 0; i < n; i++) {
      const e = countSize + i * entry;
      const tag = dir.getUint16(e, true), type = dir.getUint16(e + 2, true);
      const count = big ? Number(dir.getBigUint64(e + 4, true)) : dir.getUint32(e + 4, true);
      const valueAt = e + (big ? 12 : 8), room = big ? 8 : 4;
      const size = (TYPE_SIZE[type] ?? 1) * count;
      if (size <= room) tags.set(tag, { type, count, at: -1, inline: new Uint8Array(dir.buffer.slice(dir.byteOffset + valueAt, dir.byteOffset + valueAt + room)) });
      else tags.set(tag, { type, count, at: big ? Number(dir.getBigUint64(valueAt, true)) : dir.getUint32(valueAt, true) });
    }
    return { big, tags };
  })();
}

/** Reads `count` numbers of a TIFF type from bytes, little-endian. */
export function readNumbers(bytes: Uint8Array, type: number, count: number): number[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    if (type === 3) out.push(v.getUint16(i * 2, true));
    else if (type === 4) out.push(v.getUint32(i * 4, true));
    else if (type === 16) out.push(Number(v.getBigUint64(i * 8, true)));
    else if (type === 12) out.push(v.getFloat64(i * 8, true));
    else if (type === 1) out.push(v.getUint8(i));
    else throw new Error(`TIFF type ${type} is not read`);
  }
  return out;
}

/** TIFF LZW (MSB-first codes, early change), as in forest.py. */
export function lzw(data: Uint8Array, expected = 0): Uint8Array {
  let out = new Uint8Array(Math.max(expected, data.length * 3, 1024));
  let len = 0;
  const push = (bytes: Uint8Array) => {
    if (len + bytes.length > out.length) {
      const bigger = new Uint8Array(Math.max(out.length * 2, len + bytes.length));
      bigger.set(out.subarray(0, len));
      out = bigger;
    }
    out.set(bytes, len);
    len += bytes.length;
  };
  let table: Uint8Array[] = [];
  const reset = () => {
    table = Array.from({ length: 258 }, (_, i) => (i < 256 ? Uint8Array.of(i) : new Uint8Array(0)));
  };
  reset();
  let prev: Uint8Array | null = null, nbits = 9, buf = 0, have = 0, pos = 0;
  for (;;) {
    while (have < nbits) {
      if (pos >= data.length) return out.subarray(0, len);
      buf = ((buf & 0xffff) << 8) | data[pos++]!;
      have += 8;
    }
    have -= nbits;
    const code = (buf >> have) & ((1 << nbits) - 1);
    if (code === 256) {
      reset();
      nbits = 9;
      prev = null;
      continue;
    }
    if (code === 257) break;
    let entry: Uint8Array;
    if (prev === null) entry = table[code]!;
    else {
      if (code < table.length) entry = table[code]!;
      else {
        entry = new Uint8Array(prev.length + 1);
        entry.set(prev);
        entry[prev.length] = prev[0]!;
      }
      const added = new Uint8Array(prev.length + 1);
      added.set(prev);
      added[prev.length] = entry[0]!;
      table.push(added);
    }
    push(entry);
    prev = entry;
    if (table.length >= (1 << nbits) - 1 && nbits < 12) nbits++;
  }
  return out.subarray(0, len);
}

/**
 * Undoes TIFF's floating point predictor (3) on one block of 32-bit floats, `width` wide: each row holds the
 * pixels' most significant bytes first, then the next, as differences.
 */
export function unpredictFloat32(raw: Uint8Array, width: number): Float32Array {
  const rows = raw.length / (width * 4);
  const out = new Uint8Array(raw.length);
  const row = new Uint8Array(width * 4);
  for (let r = 0; r < rows; r++) {
    row.set(raw.subarray(r * width * 4, (r + 1) * width * 4));
    let acc = 0;
    for (let i = 0; i < row.length; i++) row[i] = acc = (acc + row[i]!) & 255;
    const o = r * width * 4;
    for (let i = 0; i < width; i++) {
      out[o + i * 4] = row[3 * width + i]!;
      out[o + i * 4 + 1] = row[2 * width + i]!;
      out[o + i * 4 + 2] = row[width + i]!;
      out[o + i * 4 + 3] = row[i]!;
    }
  }
  return new Float32Array(out.buffer);
}

/** Inflates zlib (deflate with header) data, as TIFF's deflate compression stores it. */
export async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
