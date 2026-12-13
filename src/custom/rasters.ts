/**
 * The national rasters a player's own stage samples, read piece by piece over range requests: SLU's forest maps
 * (Skogliga grunddata and Skogskarta, int16 LZW, tiles or strips) and Lantmäteriet's laser-scanned terrain model
 * (Markhöjdmodell, float32 deflate in 512 m blocks of 10 km files). Pure but for the fetching, which is passed in.
 * Ported from tools/stages/forest.py and lidar.py.
 */
import { inflate, lzw, parseTiffHeader, readNumbers, unpredictFloat32, type RangeGet } from './geo';

/** Runs `jobs` with at most `limit` at a time. */
async function pool<T>(jobs: (() => Promise<T>)[], limit = 6): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]!();
      }
    }),
  );
  return out;
}

const must = (b: Uint8Array | null, what: string) => {
  if (!b) throw new Error(`${what} is missing`);
  return b;
};

/** A part of a decoded tile: the cells from column `c0` to `c0 + w` of the tile, every row. */
interface Crop {
  c0: number;
  w: number;
  cells: Int16Array;
}

/**
 * One of SLU's national int16 rasters, in SWEREF 99 TM. Call prefetch() with every point that will be read, then at()
 * for each. Only the columns asked for are kept of each tile, since a strip of the species maps is 2 MB unpacked.
 */
export class SluRaster {
  private crops = new Map<number, Crop | null>();

  private constructor(
    private readonly url: string,
    private readonly get: RangeGet,
    readonly L: { w: number; h: number; tw: number; th: number; px: number; x0: number; y0: number; offsets: { at: number; type: number }; counts: { at: number; type: number } },
  ) {}

  static async open(url: string, get: RangeGet): Promise<SluRaster> {
    const head = must(await get(url, 0, 16384), url);
    const more = async (at: number, n: number) => must(await get(url, at, n), url);
    const { tags } = await parseTiffHeader(head, more);
    const one = (t: number) => {
      const e = tags.get(t);
      if (!e?.inline) throw new Error(`TIFF tag ${t} missing`);
      return readNumbers(e.inline, e.type, 1)[0]!;
    };
    const values = async (t: number, n: number) => {
      const e = tags.get(t)!;
      return readNumbers(e.inline ?? (await more(e.at, n * 8)), 12, n);
    };
    if (one(259) !== 5 || one(258) !== 16 || one(339) !== 2) throw new Error('expected LZW-compressed int16');
    if (tags.has(317) && one(317) !== 1) throw new Error('expected no predictor');
    const [px] = await values(33550, 3);
    const tie = await values(33922, 6);
    const tiled = tags.has(322);
    const w = one(256), h = one(257);
    const ref = (t: number) => ({ at: tags.get(t)!.at, type: tags.get(t)!.type });
    return new SluRaster(url, get, {
      w,
      h,
      tw: tiled ? one(322) : w,
      th: tiled ? one(323) : one(278),
      px: px!,
      x0: tie[3]!,
      y0: tie[4]!,
      offsets: ref(tiled ? 324 : 273),
      counts: ref(tiled ? 325 : 279),
    });
  }

  private cell(e: number, n: number) {
    const { x0, y0, px, w, h } = this.L;
    const col = Math.floor((e - x0) / px), row = Math.floor((y0 - n) / px);
    return col < 0 || row < 0 || col >= w || row >= h ? null : { col, row };
  }

  private tileOf(col: number, row: number) {
    const { tw, th, w } = this.L;
    return Math.floor(row / th) * Math.ceil(w / tw) + Math.floor(col / tw);
  }

  /** Fetches the tiles under the points, each point with the cells around it within `margin` cells. */
  async prefetch(points: [number, number][], margin = 1, onProgress?: (done: number, of: number) => void): Promise<void> {
    const { tw, px } = this.L;
    const want = new Map<number, [number, number]>();
    for (const [e, n] of points)
      for (let dx = -margin; dx <= margin; dx++)
        for (let dz = -margin; dz <= margin; dz++) {
          const c = this.cell(e + dx * px, n + dz * px);
          if (!c) continue;
          const k = this.tileOf(c.col, c.row);
          if (this.crops.has(k)) continue;
          const local = c.col % tw;
          const span = want.get(k);
          want.set(k, span ? [Math.min(span[0], local), Math.max(span[1], local)] : [local, local]);
        }
    const keys = [...want.keys()].sort((a, b) => a - b);
    if (!keys.length) return;
    // The tiles' offsets and byte counts, read in runs of neighbouring entries.
    const where = new Map<number, [number, number]>();
    const runs: number[][] = [];
    for (const k of keys) {
      const run = runs.at(-1);
      if (run && k - run.at(-1)! < 256) run.push(k);
      else runs.push([k]);
    }
    const size = (type: number) => (type === 16 ? 8 : type === 4 ? 4 : 2);
    await pool(
      runs.map((run) => async () => {
        const a = run[0]!, b = run.at(-1)!;
        const [offs, cnts] = await Promise.all(
          [this.L.offsets, this.L.counts].map(async (r) => readNumbers(must(await this.get(this.url, r.at + a * size(r.type), (b - a + 1) * size(r.type)), this.url), r.type, b - a + 1)),
        );
        for (const k of run) where.set(k, [offs![k - a]!, cnts![k - a]!]);
      }),
    );
    let done = 0;
    const n = this.L.tw * this.L.th;
    await pool(
      keys.map((k) => async () => {
        const [off, cnt] = where.get(k)!;
        const [c0, c1] = want.get(k)!;
        if (!cnt) this.crops.set(k, null);
        else {
          const raw = lzw(must(await this.get(this.url, off, cnt), this.url), n * 2);
          if (raw.length < n * 2) this.crops.set(k, null);
          else {
            const all = new Int16Array(raw.buffer, raw.byteOffset, n);
            const w = c1 - c0 + 1;
            const cells = new Int16Array(w * this.L.th);
            for (let r = 0; r < this.L.th; r++) cells.set(all.subarray(r * this.L.tw + c0, r * this.L.tw + c0 + w), r * w);
            this.crops.set(k, { c0, w, cells });
          }
        }
        onProgress?.(++done, keys.length);
      }),
      4,
    );
  }

  /** The value at (e, n) in SWEREF 99 TM, or null outside the data or where it was not fetched. */
  at(e: number, n: number): number | null {
    const c = this.cell(e, n);
    if (!c) return null;
    const crop = this.crops.get(this.tileOf(c.col, c.row));
    if (!crop) return null;
    const x = (c.col % this.L.tw) - crop.c0;
    if (x < 0 || x >= crop.w) return null;
    const v = crop.cells[(c.row % this.L.th) * crop.w + x]!;
    return v < 0 ? null : v;
  }
}

const NODATA = -9999;
const BLOCK = 512;

interface LmTile {
  path: string;
  pred: number;
  off: number[];
  cnt: number[];
  w: number;
  h: number;
  across: number;
  x0: number;
  y0: number;
}

/**
 * Lantmäteriet's terrain model: the ground height on a 1 m grid in SWEREF 99 TM. `base` ends where the tile paths
 * start (…/hojd/data/grid/mhm/ or a proxy for it). Call prefetch() with every point that will be read, then ground().
 */
export class LmTerrain {
  private tiles = new Map<string, Promise<LmTile | null>>();
  private blocks = new Map<string, Float32Array | null>();
  /** The tiles whose headers have been read, for the synchronous lookups in ground(). */
  private known = new Map<string, LmTile>();

  constructor(
    private readonly base: string,
    private readonly get: RangeGet,
  ) {}

  private tile(te: number, tn: number): Promise<LmTile | null> {
    const key = `${te}_${tn}`;
    if (!this.tiles.has(key))
      this.tiles.set(
        key,
        (async () => {
          const path = `${Math.floor(tn / 10)}_${Math.floor(te / 10)}/m${tn}_${te}.tif`;
          const url = this.base + path;
          const head = await this.get(url, 0, 16384);
          if (!head) return null;
          const { tags } = await parseTiffHeader(head, async (at, n) => must(await this.get(url, at, n), url));
          const one = (t: number) => readNumbers(tags.get(t)!.inline!, tags.get(t)!.type, 1)[0]!;
          const table = (t: number) => {
            const e = tags.get(t)!;
            return readNumbers(e.inline ?? head.subarray(e.at, e.at + e.count * 4), e.type, e.count);
          };
          if (one(322) !== BLOCK || one(323) !== BLOCK || one(259) !== 8 || one(339) !== 3 || one(258) !== 32) throw new Error('an unexpected terrain tile layout');
          const doubles = (t: number, n: number) => readNumbers(head.subarray(tags.get(t)!.at, tags.get(t)!.at + n * 8), 12, n);
          const [sx, sy] = doubles(33550, 2);
          if (sx !== 1 || sy !== 1) throw new Error('expected pixels of 1 m');
          const tie = doubles(33922, 6);
          const w = one(256);
          return { path: url, pred: tags.has(317) ? one(317) : 1, off: table(324), cnt: table(325), w, h: one(257), across: Math.ceil(w / BLOCK), x0: tie[3]!, y0: tie[4]! };
        })(),
      );
    return this.tiles.get(key)!;
  }

  private async where(E: number, N: number) {
    const te = Math.floor(E / 10000), tn = Math.floor(N / 10000);
    const t = await this.tile(te, tn);
    if (!t) return null;
    const col = Math.floor(E - t.x0), row = Math.floor(t.y0 - N);
    if (col < 0 || row < 0 || col >= t.w || row >= t.h) return null;
    return { t, key: `${te}_${tn}_${Math.floor(col / BLOCK)}_${Math.floor(row / BLOCK)}`, col, row };
  }

  /** Fetches the blocks under the points, each with `margin` m around it. */
  async prefetch(points: [number, number][], margin: number, onProgress?: (done: number, of: number) => void): Promise<void> {
    // The blocks are 512 m, so corners of a square around each point are enough when the margin is under that.
    const want = new Map<string, { t: LmTile; bx: number; by: number }>();
    await pool(
      points.flatMap(([E, N]) =>
        [-margin, margin].flatMap((dx) =>
          [-margin, margin].map((dy) => async () => {
            const w = await this.where(E + dx, N + dy);
            if (w && !this.blocks.has(w.key)) want.set(w.key, { t: w.t, bx: Math.floor(w.col / BLOCK), by: Math.floor(w.row / BLOCK) });
          }),
        ),
      ),
      16,
    );
    let done = 0;
    await pool(
      [...want].map(([key, { t, bx, by }]) => async () => {
        const b = by * t.across + bx;
        const bytes = t.cnt[b] ? await this.get(t.path, t.off[b]!, t.cnt[b]!) : null;
        if (!bytes) this.blocks.set(key, null);
        else {
          const raw = await inflate(bytes);
          this.blocks.set(key, t.pred === 3 ? unpredictFloat32(raw, BLOCK) : new Float32Array(raw.buffer, raw.byteOffset, BLOCK * BLOCK));
        }
        onProgress?.(++done, want.size);
      }),
      4,
    );
    for (const [key, p] of this.tiles) {
      const t = await p;
      if (t) this.known.set(key, t);
    }
    this.last.key = NaN;
  }

  /** The block ground() read last, kept since the ground grids read millions of neighbouring pixels. */
  private last: { key: number; t: LmTile | undefined; block: Float32Array | null | undefined; at: number } = { key: NaN, t: undefined, block: undefined, at: NaN };

  /** The ground height (m) at (E, N) in SWEREF 99 TM, or null where the model has nothing or it was not fetched. */
  ground(E: number, N: number): number | null {
    const te = Math.floor(E / 10000), tn = Math.floor(N / 10000);
    const last = this.last;
    if (last.key !== te * 100000 + tn) Object.assign(last, { key: te * 100000 + tn, t: this.known.get(`${te}_${tn}`), at: NaN });
    const t = last.t;
    if (!t) return null;
    const col = Math.floor(E - t.x0), row = Math.floor(t.y0 - N);
    if (col < 0 || row < 0 || col >= t.w || row >= t.h) return null;
    const bx = Math.floor(col / BLOCK), by = Math.floor(row / BLOCK);
    if (last.at !== by * t.across + bx) Object.assign(last, { at: by * t.across + bx, block: this.blocks.get(`${te}_${tn}_${bx}_${by}`) });
    const v = last.block?.[(row % BLOCK) * BLOCK + (col % BLOCK)];
    return v === undefined || v === NODATA ? null : v;
  }
}
