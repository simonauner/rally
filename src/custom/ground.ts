/**
 * The real ground beside an own stage, from Lantmäteriet's terrain model: a port of tools/stages/ground.py (keep the
 * two in step). Pure: no fetching, no DOM.
 *
 * The output is in the stage's own frame (x west, z north, m from the start) and in real/ground.ts's format: the
 * ground's height relative to the stage's road on three grids, near, far and fine. The script fits the map onto a
 * part's road first; here the road was made in the same frame, so the cells are read where they lie.
 */
import { GROUND_ALPHABET, GROUND_BAND, GROUND_CELL, GROUND_FAR_BAND, GROUND_FAR_CELL, GROUND_FINE_CELL, GROUND_FINE_UNIT, type GroundData, type GroundPacked } from '../physics/real/ground';

type P = [number, number];

const FINE_BAND = 13;
/** The run-up before the start and the runout past the finish (m): the game adds 160 m past the end. */
const ENDS = 200;
/** A grid is left out when more than this share of its cells have no height. */
const MISSING = 0.05;
const N = GROUND_ALPHABET.length;
const ZERO = 45;

/** The road (x, z) with ENDS m straight on at both ends: the line the grids lie along. */
export function groundLine(road: P[]): P[] {
  const [a, b] = [road[0]!, road[1]!];
  const [c, d] = [road.at(-2)!, road.at(-1)!];
  const la = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, lb = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
  return [[a[0] - ((b[0] - a[0]) / la) * ENDS, a[1] - ((b[1] - a[1]) / la) * ENDS], ...road, [d[0] + ((d[0] - c[0]) / lb) * ENDS, d[1] + ((d[1] - c[1]) / lb) * ENDS]];
}

/**
 * The cells (i, j) of a `cell` m grid within `band` m of the line, row by row: cell (i, j) lies at x = i * cell,
 * z = j * cell. Marked around each 2 m of the line, which gives the cells the script finds by measuring each one's
 * distance to it.
 */
export function cellsAlong(line: P[], cell: number, band: number): P[] {
  const xs = line.map((p) => p[0]), zs = line.map((p) => p[1]);
  const i0 = Math.floor((Math.min(...xs) - band) / cell), i1 = Math.ceil((Math.max(...xs) + band) / cell);
  const j0 = Math.floor((Math.min(...zs) - band) / cell), j1 = Math.ceil((Math.max(...zs) + band) / cell);
  const reach = band + cell;
  const W = i1 - i0 + 1;
  const seen = new Set<number>();
  for (let s = 1; s < line.length; s++) {
    const [a, b] = [line[s - 1]!, line[s]!];
    const n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = s === 1 ? 0 : 1; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n, z = a[1] + ((b[1] - a[1]) * k) / n;
      for (let j = Math.max(j0, Math.ceil((z - reach) / cell)); j <= Math.min(j1, Math.floor((z + reach) / cell)); j++)
        for (let i = Math.max(i0, Math.ceil((x - reach) / cell)); i <= Math.min(i1, Math.floor((x + reach) / cell)); i++)
          if ((i * cell - x) ** 2 + (j * cell - z) ** 2 <= reach * reach) seen.add((j - j0) * W + (i - i0));
    }
  }
  return [...seen].sort((p, q) => p - q).map((k) => [(k % W) + i0, Math.floor(k / W) + j0]);
}

/** Every place whose surroundings the grids read, out to the far grid's edge: fetch the model 12 m around each. */
export const groundReads = (road: P[]): P[] => cellsAlong(groundLine(road), GROUND_FAR_CELL, GROUND_FAR_BAND).map(([i, j]) => [i * GROUND_FAR_CELL, j * GROUND_FAR_CELL]);

/** Two characters hold 0..N * N - 1: a run's start and length in cells, and its first height in steps. */
function two(v: number): string {
  if (!(v >= 0 && v < N * N)) throw new RangeError('ground value out of range');
  return GROUND_ALPHABET[Math.floor(v / N)]! + GROUND_ALPHABET[v % N]!;
}

/**
 * The cells (row by row, with their heights in m) packed: per row, the number of runs along i, and per run its start
 * (from the first cell's i) and length in two characters each, its first height in two (in `unit` m), then one
 * character per following cell: the difference in `unit` m, clamped, so a cliff comes out a little soft. Throws where
 * a value doesn't fit its two characters.
 */
export function pack(cells: P[], heights: number[], unit: number): GroundPacked {
  const i0 = cells.reduce((m, c) => Math.min(m, c[0]), Infinity), j0 = cells[0]![1];
  let out = '';
  let k = 0;
  for (let j = j0; k < cells.length; j++) {
    let row = '';
    let runs = 0;
    while (k < cells.length && cells[k]![1] === j) {
      let e = k;
      while (e + 1 < cells.length && cells[e + 1]![1] === j && cells[e + 1]![0] === cells[e]![0] + 1) e++;
      let q = Math.round(heights[k]! / unit);
      row += two(cells[k]![0] - i0) + two(e - k + 1) + two(q + ((N * N) >> 1));
      for (let m = k + 1; m <= e; m++) {
        const d = Math.max(-ZERO, Math.min(ZERO - 1, Math.round(heights[m]! / unit) - q));
        q += d;
        row += GROUND_ALPHABET[d + ZERO];
      }
      runs++;
      k = e + 1;
    }
    if (runs >= N) throw new RangeError('too many runs in a ground row');
    out += GROUND_ALPHABET[runs]! + row;
  }
  return [i0, j0, out];
}

/** The model's height (m) at a place in SWEREF 99 TM, or null where it has none. */
type Model = (E: number, N: number) => number | null;
/** A place in the stage's frame in SWEREF 99 TM. */
type ToEN = (x: number, z: number) => P;

/** The mean of the model's pixels (5 x 5 of them, evenly spread) over the cell centred on (x, z), or null. */
function cellHeight(en: ToEN, model: Model, x: number, z: number, cell: number): number | null {
  const [E, Nn] = en(x, z);
  const k = cell / 5;
  let sum = 0, n = 0;
  for (let dx = -2; dx <= 2; dx++)
    for (let dz = -2; dz <= 2; dz++) {
      const v = model(E + dx * k, Nn + dz * k);
      if (v !== null) (sum += v), n++;
    }
  return n > 12 ? sum / n : null;
}

/** The cells within `band` m of the line, packed, with `base` taken off; undefined when more than MISSING lack a height or it can't be packed. */
function grid(en: ToEN, model: Model, line: P[], cell: number, band: number, base: number, unit: number): GroundPacked | undefined {
  const cells = cellsAlong(line, cell, band);
  const at = new Map<number, number>(cells.map(([i, j], k) => [(j + 50000) * 100000 + i + 50000, k]));
  const hs = cells.map(([i, j]) => cellHeight(en, model, i * cell, j * cell, cell));
  if (hs.filter((h) => h === null).length > MISSING * cells.length) return undefined;
  // Scattered gaps (water, a missing pixel): the mean of the neighbours, a few rounds.
  for (let round = 0; round < 10 && hs.includes(null); round++)
    cells.forEach(([i, j], k) => {
      if (hs[k] !== null) return;
      let sum = 0, n = 0;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const v = hs[at.get((j + b + 50000) * 100000 + i + a + 50000) ?? -1];
          if (typeof v === 'number') (sum += v), n++;
        }
      if (n) hs[k] = sum / n;
    });
  const kept = cells.filter((_, k) => hs[k] !== null);
  const heights = hs.filter((h): h is number => h !== null).map((h) => h - base);
  if (!kept.length) return undefined;
  // The first height of a run holds +-N * N / 2 steps: where the ground strays further from the road's start (fine
  // steps on a long climb), the heights are packed around their middle, which follows them as a fourth value.
  const lo = heights.reduce((m, h) => Math.min(m, h), Infinity), hi = heights.reduce((m, h) => Math.max(m, h), -Infinity);
  const shift = Math.max(-lo, hi) < (((N * N) >> 1) - 1) * unit ? 0 : Math.round((lo + hi) / 2);
  try {
    const packed = pack(kept, shift ? heights.map((h) => h - shift) : heights, unit);
    return shift ? [packed[0], packed[1], packed[2], shift] : packed;
  } catch {
    // shortcut: a grid over 8100 cells wide (a fine grid on a stage over 8 km east to west) or spanning over 8100
    // steps in height (fine: 160 m) is left out; split the stage's ground into several parts when that matters.
    return undefined;
  }
}

/**
 * The ground beside a road [x, z, y] (the stage's points, without its runout) from the model, or undefined where the
 * model lacks too much of it. `model` must hold what groundReads() names.
 */
export function stageGround(road: [number, number, number][], en: ToEN, model: Model): GroundData | undefined {
  const line = groundLine(road.map(([x, z]) => [x, z]));
  // The road's heights are the model's road surface, smoothed, from the start: take off the difference.
  const diffs = road.flatMap(([x, z, y]) => {
    const h = cellHeight(en, model, x, z, GROUND_CELL);
    return h === null ? [] : [h - y];
  });
  if (!diffs.length) return undefined;
  const base = diffs.sort((a, b) => a - b)[diffs.length >> 1]!;
  const near = grid(en, model, line, GROUND_CELL, GROUND_BAND, base, 0.1);
  if (!near) return undefined;
  const far = grid(en, model, line, GROUND_FAR_CELL, GROUND_FAR_BAND, base, 0.1);
  const fine = grid(en, model, line, GROUND_FINE_CELL, FINE_BAND, base, GROUND_FINE_UNIT);
  return { near, ...(far ? { far } : {}), ...(fine ? { fine } : {}) };
}
