/**
 * Free roaming: a square of real landscape instead of a stage. The ground comes from an elevation grid, the roads
 * from OpenStreetMap ways, the buildings from their OSM footprints and the trees from a land cover grid. The fetching
 * is in the browser (src/free.ts); everything here is pure and works in local metres (x = west, z = north, as stages).
 */
import { rng } from './rng';
import type { SurfaceId } from './surfaces';
import { World, type Trunk } from './world';

export interface Pt {
  x: number;
  z: number;
}

export interface FreeRoad {
  pts: Pt[];
  width: number;
  surface: SurfaceId;
}

export interface FreeBuilding {
  /** The footprint, without repeating the first point. */
  ring: Pt[];
  /** Wall height (m). */
  walls: number;
  kind: 'house' | 'barn' | 'other';
  id: number;
}

export interface FreeMap {
  /** The area is [-half, half] × [-half, half] around the origin. */
  half: number;
  /** Raw ground height and land cover (ESA WorldCover class, 0 = unknown) on a grid of `step` m, row by row from -half in z. */
  step: number;
  heights: Float32Array;
  cover: Uint8Array;
  roads: FreeRoad[];
  buildings: FreeBuilding[];
}

/** The resolution of the ground the car drives on (m). */
const G = 2;
/** Beyond the road edge the ground goes from the road's smoothed height to the raw one over this distance (m). */
const SHOULDER = 6;
/** How far (m) the road height is smoothed, so the elevation data's pixel steps don't become bumps. */
const BLUR = 20;
/** Trees per land cover class: the chance of a tree in each TREE_CELL × TREE_CELL m cell. */
const TREE_CHANCE: Record<number, number> = { 10: 0.85, 20: 0.25, 30: 0.01, 40: 0.003, 90: 0.2 };
const TREE_CELL = 6;
/** Obstacles within this distance of the car take part in collisions (m). */
const NEAR = 40;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function insideRing(x: number, z: number, ring: Pt[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export class FreeWorld extends World {
  readonly half: number;
  readonly roads: FreeRoad[];
  readonly buildings: FreeBuilding[];
  /** Every tree, for the graphics; `trunks` holds only the obstacles near the car (see `near`). */
  readonly trees: Trunk[] = [];
  private n: number;
  private h: Float32Array;
  /** Distance from the nearest road's edge (m, negative on the road), and that road's index. */
  private edge: Float32Array;
  private road: Int32Array;
  private obstacles: Trunk[] = [];
  /** The obstacles per NEAR × NEAR m cell. */
  private cells = new Map<number, Trunk[]>();
  private coverAt: (x: number, z: number) => number;
  private cellKey: (x: number, z: number) => number;

  constructor(map: FreeMap) {
    super();
    this.boxes.length = 0;
    this.half = map.half;
    this.roads = map.roads;
    this.buildings = map.buildings;
    const n = (this.n = Math.round((2 * map.half) / G) + 1);
    const dn = Math.round((2 * map.half) / map.step) + 1;
    const raw = (x: number, z: number) => {
      const fx = Math.min(dn - 1.001, Math.max(0, (x + map.half) / map.step));
      const fz = Math.min(dn - 1.001, Math.max(0, (z + map.half) / map.step));
      const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
      const at = (a: number, b: number) => map.heights[(j + b) * dn + i + a]!;
      return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - tz) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * tz;
    };
    this.coverAt = (x, z) => {
      const i = Math.round((x + map.half) / map.step), j = Math.round((z + map.half) / map.step);
      return i < 0 || j < 0 || i >= dn || j >= dn ? 0 : map.cover[j * dn + i]!;
    };

    const h0 = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h0[j * n + i] = raw(i * G - map.half, j * G - map.half);
    const hb = blur(blur(h0, n, BLUR / G / 2), n, BLUR / G / 2);

    this.edge = new Float32Array(n * n).fill(SHOULDER + 1);
    this.road = new Int32Array(n * n).fill(-1);
    map.roads.forEach((r, ri) => {
      const hw = r.width / 2, reach = hw + SHOULDER + 1;
      for (let k = 1; k < r.pts.length; k++) {
        const a = r.pts[k - 1]!, b = r.pts[k]!;
        const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach + map.half) / G)), i1 = Math.min(n - 1, Math.ceil((Math.max(a.x, b.x) + reach + map.half) / G));
        const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach + map.half) / G)), j1 = Math.min(n - 1, Math.ceil((Math.max(a.z, b.z) + reach + map.half) / G));
        const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1;
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const x = i * G - map.half, z = j * G - map.half;
            const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2));
            const e = Math.hypot(x - a.x - t * dx, z - a.z - t * dz) - hw;
            const c = j * n + i;
            if (e < this.edge[c]!) {
              this.edge[c] = e;
              this.road[c] = ri;
            }
          }
      }
    });
    this.h = new Float32Array(n * n);
    for (let c = 0; c < n * n; c++) {
      const t = smooth(1, SHOULDER, this.edge[c]!);
      this.h[c] = hb[c]! * (1 - t) + h0[c]! * t;
    }

    // Walls around the area, so the car can't leave the ground there is.
    const H = map.half, big = 1e4;
    this.boxes.push(
      { minX: -H - 5, maxX: -H + 1, minY: -big, maxY: big, minZ: -H, maxZ: H },
      { minX: H - 1, maxX: H + 5, minY: -big, maxY: big, minZ: -H, maxZ: H },
      { minX: -H, maxX: H, minY: -big, maxY: big, minZ: -H - 5, maxZ: -H + 1 },
      { minX: -H, maxX: H, minY: -big, maxY: big, minZ: H - 1, maxZ: H + 5 },
    );

    // The buildings' walls: posts every metre along the footprint, as the stages do with fences.
    for (const b of map.buildings)
      for (let k = 0; k < b.ring.length; k++) {
        const a = b.ring[k]!, c = b.ring[(k + 1) % b.ring.length]!;
        const steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z)));
        for (let s = 0; s < steps; s++) {
          const x = a.x + ((c.x - a.x) * s) / steps, z = a.z + ((c.z - a.z) * s) / steps;
          this.obstacles.push({ x, z, y: this.heightAt(x, z), r: 0.6, scale: 0, hidden: true });
        }
      }

    // Trees where the land cover says so, not on the roads or in the buildings.
    const r = rng(1729);
    const boxes = map.buildings.map((b) => ({ b, minX: Math.min(...b.ring.map((p) => p.x)) - 2, maxX: Math.max(...b.ring.map((p) => p.x)) + 2, minZ: Math.min(...b.ring.map((p) => p.z)) - 2, maxZ: Math.max(...b.ring.map((p) => p.z)) + 2 }));
    const byCell = new Map<number, typeof boxes>();
    const ci = (v: number) => Math.floor((v + H) / NEAR);
    const key = (x: number, z: number) => ci(x) * 10_000 + ci(z);
    for (const bx of boxes) for (let a = ci(bx.minX); a <= ci(bx.maxX); a++) for (let c = ci(bx.minZ); c <= ci(bx.maxZ); c++) push(byCell, a * 10_000 + c, bx);
    for (let z = -H + TREE_CELL / 2; z < H; z += TREE_CELL)
      for (let x = -H + TREE_CELL / 2; x < H; x += TREE_CELL) {
        const px = x + (r() - 0.5) * TREE_CELL, pz = z + (r() - 0.5) * TREE_CELL, roll = r(), scale = 0.7 + r() * 0.6;
        if (roll > (TREE_CHANCE[this.coverAt(px, pz)] ?? 0) || this.edgeAt(px, pz) < 2.5) continue;
        if (byCell.get(key(px, pz))?.some((bx) => px > bx.minX && px < bx.maxX && pz > bx.minZ && pz < bx.maxZ)) continue;
        const t = { x: px, z: pz, y: this.heightAt(px, pz), r: 0.33 * scale, scale };
        this.trees.push(t);
        this.obstacles.push(t);
      }
    for (const o of this.obstacles) push(this.cells, key(o.x, o.z), o);
    this.cellKey = key;
  }

  /** Fills `trunks` with the obstacles around (x, z); call it a few times a second. Scanning all of them every step is too slow. */
  near(x: number, z: number) {
    this.trunks.length = 0;
    for (const dx of [-NEAR, 0, NEAR]) for (const dz of [-NEAR, 0, NEAR]) for (const o of this.cells.get(this.cellKey(x + dx, z + dz)) ?? []) this.trunks.push(o);
  }

  private grid(f: Float32Array, x: number, z: number) {
    const n = this.n;
    const fx = Math.min(n - 1.001, Math.max(0, (x + this.half) / G));
    const fz = Math.min(n - 1.001, Math.max(0, (z + this.half) / G));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const c = j * n + i;
    return (f[c]! * (1 - tx) + f[c + 1]! * tx) * (1 - tz) + (f[c + n]! * (1 - tx) + f[c + n + 1]! * tx) * tz;
  }

  override heightAt(x: number, z: number): number {
    return this.grid(this.h, x, z);
  }

  /** Distance (m) from the nearest road's edge, negative on the road; at most SHOULDER + 1. */
  edgeAt(x: number, z: number): number {
    return this.grid(this.edge, x, z);
  }

  /** The land cover class (ESA WorldCover) at a point, 0 where unknown. */
  cover(x: number, z: number): number {
    return this.coverAt(x, z);
  }

  override surfaceAt(x: number, z: number): SurfaceId {
    if (this.edgeAt(x, z) <= 0) {
      const i = Math.round((x + this.half) / G), j = Math.round((z + this.half) / G);
      const ri = this.road[Math.min(this.n - 1, Math.max(0, j)) * this.n + Math.min(this.n - 1, Math.max(0, i))]!;
      if (ri >= 0) return this.roads[ri]!.surface;
    }
    // Off the road: grass, moss and forest floor grip about like mud.
    return this.coverAt(x, z) === 80 ? 'water' : 'mud';
  }

  /** A place on the road nearest (x, z), heading along it. */
  spawnNear(x: number, z: number): { x: number; z: number; heading: number } {
    let best = { x, z, heading: 0 }, bd = Infinity;
    for (const r of this.roads)
      for (let k = 1; k < r.pts.length; k++) {
        const a = r.pts[k - 1]!, b = r.pts[k]!;
        const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1;
        const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2));
        const d = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        if (d < bd) (bd = d), (best = { x: a.x + t * dx, z: a.z + t * dz, heading: Math.atan2(dx, dz) });
      }
    return best;
  }
}

function push<T>(m: Map<number, T[]>, k: number, v: T) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** A box blur of radius r cells along both axes of an n × n grid. */
function blur(src: Float32Array, n: number, r: number): Float32Array {
  const R = Math.max(1, Math.round(r));
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  const pass = (from: Float32Array, to: Float32Array, at: (line: number, k: number) => number) => {
    for (let line = 0; line < n; line++) {
      let sum = 0, cnt = 0;
      for (let k = -R; k <= R; k++) if (k >= 0 && k < n) (sum += from[at(line, k)]!), cnt++;
      for (let k = 0; k < n; k++) {
        to[at(line, k)] = sum / cnt;
        const add = k + R + 1, drop = k - R;
        if (add < n) (sum += from[at(line, add)]!), cnt++;
        if (drop >= 0) (sum -= from[at(line, drop)]!), cnt--;
      }
    }
  };
  pass(src, tmp, (j, i) => j * n + i);
  pass(tmp, out, (i, j) => j * n + i);
  return out;
}
