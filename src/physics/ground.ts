import {
  GROUND_ALPHABET,
  GROUND_BAND,
  GROUND_CELL,
  GROUND_FAR_BAND,
  GROUND_FAR_CELL,
  GROUND_FILES,
  GROUND_FINE_CELL,
  GROUND_FINE_UNIT,
  type GroundData,
  type GroundPacked,
} from './real/ground';

/**
 * A part's real ground (real/ground.ts), moved by (x, y, z) into the stage's frame; it is the ground between `from` and
 * `to` m along the stage, where the part's own road runs (unbounded if absent).
 */
export interface GroundPart {
  part: string;
  x: number;
  y: number;
  z: number;
  from?: number;
  to?: number;
  /** The ground itself, for a stage that brings its own (an own stage) instead of one loadGround() fetches. */
  data?: GroundData;
}

/** Half the stretch along the road over which one part's ground hands over to the next's (m). */
const HANDOVER = 25;

/** Whether real/ground.ts has the part's ground. */
export const hasGround = (part: string) => part in GROUND_FILES;

/** The parts' ground loaded so far, by part. */
const loaded = new Map<string, GroundData>();

/** Loads the ground of these parts (each stage's file once), so a Stage built afterwards stands on it. */
export async function loadGround(parts: GroundPart[] | undefined): Promise<void> {
  await Promise.all(
    (parts ?? []).map(async ({ part, data }) => {
      if (!data && !loaded.has(part)) loaded.set(part, (await GROUND_FILES[part]!()).GROUND[part]!);
    }),
  );
}

/** A point on a stream's course, and the water's level there. */
export interface StreamPoint {
  x: number;
  z: number;
  y: number;
}

/**
 * The courses of the streams under the bridges of a stage's parts, those loaded by loadGround(): each downstream in
 * the stage's frame, with the part whose ground it lies in.
 */
export const streamsOf = (parts: GroundPart[]): { part: GroundPart; points: StreamPoint[] }[] =>
  parts.flatMap((part) =>
    ((part.data ?? loaded.get(part.part))?.streams ?? []).map((c) => ({
      part,
      points: Array.from({ length: c.length / 3 }, (_, i) => ({ x: c[3 * i]! + part.x, z: c[3 * i + 1]! + part.z, y: c[3 * i + 2]! + part.y })),
    })),
  );

/** How far apart the rows are that a lake's shoreline is cut into to tell what lies on its water (m). */
const LAKE_ROW = 1;
/** The size of the cells a lake's shoreline is sorted into to find its nearest stretch (m). */
const SHORE_CELL = 16;

/**
 * A lake from the map (real/ground.ts) in the stage's frame: its water's level, its shoreline and its islands. What lies
 * on its water is told by where each row LAKE_ROW m apart crosses the rings; how far from the shore by the stretches of
 * shore in the cells round it.
 */
export class Lake {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  /** Per row, the x where the rings cross its middle, in order. */
  private readonly rows: Float64Array[];
  /** The shore's stretches, four numbers each (x, z at either end), and those in each cell. */
  private readonly shore: Float64Array;
  private readonly cells = new Map<number, number[]>();

  constructor(
    readonly id: number,
    /** The water's level: the model's, or lower where the road runs too low beside it (stage.ts). */
    public y: number,
    readonly rings: { x: number; z: number }[][],
  ) {
    const all = rings[0]!;
    this.x0 = Math.min(...all.map((p) => p.x));
    this.x1 = Math.max(...all.map((p) => p.x));
    this.z0 = Math.min(...all.map((p) => p.z));
    this.z1 = Math.max(...all.map((p) => p.z));
    const rows: number[][] = Array.from({ length: Math.ceil((this.z1 - this.z0) / LAKE_ROW) + 1 }, () => []);
    const shore: number[] = [];
    for (const ring of rings)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [a, b] = [ring[i]!, ring[i + 1]!];
        const [lo, hi] = a.z < b.z ? [a.z, b.z] : [b.z, a.z];
        // Each row's middle in [lo, hi), so a row through a vertex counts it once: both ends by the same sum.
        for (let j = Math.max(0, Math.floor((lo - this.z0) / LAKE_ROW - 0.5)); j < rows.length; j++) {
          const z = this.z0 + (j + 0.5) * LAKE_ROW;
          if (z < lo) continue;
          if (z >= hi) break;
          rows[j]!.push(a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z));
        }
        const k = shore.push(a.x, a.z, b.x, b.z) / 4 - 1;
        for (let ci = Math.floor(Math.min(a.x, b.x) / SHORE_CELL); ci <= Math.floor(Math.max(a.x, b.x) / SHORE_CELL); ci++)
          for (let cj = Math.floor(lo / SHORE_CELL); cj <= Math.floor(hi / SHORE_CELL); cj++) {
            const key = cellKey(ci, cj);
            const list = this.cells.get(key);
            if (list) list.push(k);
            else this.cells.set(key, [k]);
          }
      }
    this.rows = rows.map((r) => Float64Array.from(r).sort());
    this.shore = Float64Array.from(shore);
  }

  /** Whether (x, z) lies on the water: inside the shoreline and on none of its islands. */
  contains(x: number, z: number): boolean {
    if (x < this.x0 || x > this.x1 || z < this.z0 || z > this.z1) return false;
    const row = this.rows[Math.floor((z - this.z0) / LAKE_ROW)];
    if (!row) return false;
    let [lo, hi] = [0, row.length];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (row[m]! < x) lo = m + 1;
      else hi = m;
    }
    return lo % 2 === 1;
  }

  /** How far (x, z) lies out from the shore (m), up to `cap`; 0 off the water. */
  inside(x: number, z: number, cap: number): number {
    if (!this.contains(x, z)) return 0;
    let best = cap * cap;
    const r = Math.ceil(cap / SHORE_CELL);
    const [ci, cj] = [Math.floor(x / SHORE_CELL), Math.floor(z / SHORE_CELL)];
    for (let i = ci - r; i <= ci + r; i++)
      for (let j = cj - r; j <= cj + r; j++)
        for (const k of this.cells.get(cellKey(i, j)) ?? []) {
          const [ax, az, bx, bz] = [this.shore[4 * k]!, this.shore[4 * k + 1]!, this.shore[4 * k + 2]!, this.shore[4 * k + 3]!];
          const [vx, vz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
          best = Math.min(best, (ax + vx * t - x) ** 2 + (az + vz * t - z) ** 2);
        }
    return Math.sqrt(best);
  }
}

const cellKey = (i: number, j: number) => i * 1_000_003 + j;

/**
 * The lakes near the roads of a stage's parts, those loaded by loadGround(), in the stage's frame: one copy of a lake
 * two parts share (the first's). Null for a stage whose ground has no lakes to give (an own stage's), which keeps the
 * lakes along its road (stage.ts).
 */
export function lakesOf(parts: GroundPart[]): Lake[] | null {
  if (!parts.length || parts.some((p) => p.data && !p.data.lakes)) return null;
  const out: Lake[] = [];
  for (const part of parts)
    for (const l of (part.data ?? loaded.get(part.part))?.lakes ?? [])
      if (!out.some((o) => o.id === l.id))
        out.push(new Lake(l.id, l.y + part.y, l.rings.map((r) => Array.from({ length: r.length / 2 }, (_, i) => ({ x: r[2 * i]! + part.x, z: r[2 * i + 1]! + part.z })))));
  return out;
}

const N = GROUND_ALPHABET.length;
const ZERO = 45;
const CODE = new Int8Array(128).fill(-1);
for (let k = 0; k < N; k++) CODE[GROUND_ALPHABET.charCodeAt(k)] = k;

/**
 * Whether a string is a well-formed packed grid: rows of runs that fill it exactly, so decoding one that came from
 * elsewhere (an own stage) allocates no more than its length.
 */
export function wellPacked(s: string): boolean {
  for (let k = 0; k < s.length; k++) if (!(CODE[s.charCodeAt(k)]! >= 0)) return false;
  let k = 0;
  while (k < s.length) {
    for (let runs = CODE[s.charCodeAt(k++)]!; runs > 0; runs--) {
      if (k + 6 > s.length) return false;
      const length = CODE[s.charCodeAt(k + 2)]! * N + CODE[s.charCodeAt(k + 3)]!;
      if (length < 1) return false;
      k += 5 + length;
    }
  }
  return k === s.length;
}

/** One grid of a part's real ground: its packed rows decoded into runs of heights along x, one list of runs per row. */
class Grid {
  private readonly j0: number;
  private readonly rows: { i: number; h: Float32Array }[][] = [];

  constructor(
    private readonly part: GroundPart,
    packed: GroundPacked,
    private readonly size: number,
    /** The packed heights' steps per metre. */
    perMetre = 10,
  ) {
    const [i0, j0, s, shift = 0] = packed;
    this.j0 = j0;
    const at = (k: number) => CODE[s.charCodeAt(k)]! * N + CODE[s.charCodeAt(k + 1)]!;
    let k = 0;
    while (k < s.length) {
      const runs: { i: number; h: Float32Array }[] = [];
      const n = CODE[s.charCodeAt(k++)]!;
      for (let r = 0; r < n; r++) {
        const i = at(k) + i0;
        const h = new Float32Array(at(k + 2));
        let q = at(k + 4) - ((N * N) >> 1);
        k += 6;
        h[0] = q / perMetre + part.y + shift;
        for (let m = 1; m < h.length; m++) {
          q += CODE[s.charCodeAt(k++)]! - ZERO;
          h[m] = q / perMetre + part.y + shift;
        }
        runs.push({ i, h });
      }
      this.rows.push(runs);
    }
  }

  private cell(i: number, j: number): number {
    for (const run of this.rows[j - this.j0] ?? []) if (i >= run.i && i < run.i + run.h.length) return run.h[i - run.i]!;
    return NaN;
  }

  /** The ground's height at (x, z), bilinear between the cells' corners, or NaN outside the grid. */
  at(x: number, z: number): number {
    const fx = (x - this.part.x) / this.size;
    const fz = (z - this.part.z) / this.size;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const a = this.cell(i, j);
    const b = this.cell(i + 1, j);
    const c = this.cell(i, j + 1);
    const d = this.cell(i + 1, j + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }
}

const ramp = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/** How much a part's ground counts s m along the stage: fully on its own stretch, handing over at either end. */
const weight = (p: GroundPart, s: number) =>
  (p.from === undefined ? 1 : ramp(p.from - HANDOVER, p.from + HANDOVER, s)) * (p.to === undefined ? 1 : 1 - ramp(p.to - HANDOVER, p.to + HANDOVER, s));

/** The grids' height at (x, z), s m along the stage: blended by the parts' weights, else the first grid holding it, else NaN. */
function blendAt(grids: { p: GroundPart; grid: Grid }[], x: number, z: number, s: number): number {
  let sum = 0;
  let total = 0;
  let any = NaN;
  for (const { p, grid } of grids) {
    const y = grid.at(x, z);
    if (Number.isNaN(y)) continue;
    if (Number.isNaN(any)) any = y;
    const w = weight(p, s);
    sum += y * w;
    total += w;
  }
  return total > 0 ? sum / total : any;
}

/**
 * The real ground of a stage's parts, those loaded by loadGround(): the height at (x, z), `d` m from the road and `s` m
 * along it, from the parts whose stretch holds s (blended where one hands over to the next), else from the first part
 * whose grid holds (x, z); the near grids out to GROUND_BAND and the far ones out to GROUND_FAR_BAND; null beyond or
 * where none does. Each part's map is fitted to its own road, so where parts overlap the same spot can differ by metres.
 */
export function groundOf(parts: GroundPart[]): (x: number, z: number, d: number, s: number) => number | null {
  const data = parts.flatMap((p) => {
    const g = p.data ?? loaded.get(p.part);
    return g ? [{ p, g }] : [];
  });
  const near = data.map(({ p, g }) => ({ p, grid: new Grid(p, g.near, GROUND_CELL) }));
  const far = data.flatMap(({ p, g }) => (g.far ? [{ p, grid: new Grid(p, g.far, GROUND_FAR_CELL) }] : []));
  return (x, z, d, s) => {
    for (const grids of d <= GROUND_BAND ? [near, far] : d <= GROUND_FAR_BAND ? [far] : []) {
      const y = blendAt(grids, x, z, s);
      if (!Number.isNaN(y)) return y;
    }
    return null;
  };
}

/** A stage's fine ground: its height at (x, z), s m along the stage (NaN outside it), and how much it counts there (0..1). */
export interface FineGround {
  at(x: number, z: number, s: number): number;
  weight(s: number): number;
}

/**
 * The fine ground (the road and its ditches at the model's resolution) of the parts that have it, loaded by
 * loadGround(); null when none has it.
 */
export function fineGroundOf(parts: GroundPart[]): FineGround | null {
  const grids = parts.flatMap((p) => {
    const fine = (p.data ?? loaded.get(p.part))?.fine;
    return fine ? [{ p, grid: new Grid(p, fine, GROUND_FINE_CELL, Math.round(1 / GROUND_FINE_UNIT)) }] : [];
  });
  if (!grids.length) return null;
  return {
    at: (x, z, s) => blendAt(grids, x, z, s),
    weight: (s) => Math.min(1, grids.reduce((sum, { p }) => sum + weight(p, s), 0)),
  };
}
