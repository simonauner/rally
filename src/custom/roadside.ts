/**
 * The houses beside an own stage and the roads that carry on from its crossing roads, from OpenStreetMap: a port of
 * tools/stages/roadside.py (keep the two in step). Pure: no fetching, no DOM.
 *
 * The output is in the stage's own frame (x west, z north, m from the start) and in real/roadside.ts's format:
 * houses as six numbers each (x, z, yaw, half length, half depth, kind 0 house, 1 barn, 2 shed), roads as x, z, x, z, …
 * from a crossing road's end outwards. The script fits the route onto a part's road first; here the road was made
 * from the route in the same frame, so only the local correction where the corners were eased is left.
 */
import type { LatLon } from './geo';
import { frame, type OsmElement, type OsmWay, type Route } from './build';

type P = [number, number];

/** Buildings out to this far from the stage (m), a little short of where the fog closes in. */
export const FAR = 220;
export const ROAD_FAR = 300;
const HIGHWAYS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'road', 'track']);
const NOT_HOUSES = new Set(['roof', 'construction', 'ruins']);
const BARNS = new Set(['barn', 'farm_auxiliary', 'cowshed', 'stable', 'industrial', 'warehouse', 'shed', 'garage', 'garages']);

function densify(pts: P[], step: number): P[] {
  const out: P[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** Nearest of a set of points (a densified line) by a grid search in growing rings: [distance, index]. */
class Near {
  static C = 20;
  private g = new Map<number, number[]>();
  private static key = (i: number, j: number) => (i + 50000) * 100000 + (j + 50000);
  constructor(readonly pts: P[]) {
    pts.forEach(([x, z], i) => {
      const key = Near.key(Math.floor(x / Near.C), Math.floor(z / Near.C));
      const cell = this.g.get(key);
      if (cell) cell.push(i);
      else this.g.set(key, [i]);
    });
  }
  at(x: number, z: number, limit = 1e9): [number, number] {
    const C = Near.C, cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best = 1e18, bi = -1;
    const look = (i: number, j: number) => {
      for (const k of this.g.get(Near.key(i, j)) ?? []) {
        const d = (this.pts[k]![0] - x) ** 2 + (this.pts[k]![1] - z) ** 2;
        if (d < best) [best, bi] = [d, k];
      }
    };
    const rings = Math.min(Math.floor(limit / C) + 3, 2000);
    for (let r = 0; r < rings; r++) {
      // The ring's cells only: its top and bottom rows, then its sides between them.
      if (r === 0) look(cx, cz);
      else {
        for (let i = cx - r; i <= cx + r; i++) {
          look(i, cz - r);
          look(i, cz + r);
        }
        for (let j = cz - r + 1; j < cz + r; j++) {
          look(cx - r, j);
          look(cx + r, j);
        }
      }
      if (bi >= 0 && Math.sqrt(best) <= r * C) break;
    }
    return [Math.sqrt(best), bi];
  }
}

function hull(input: P[]): P[] {
  const pts = [...new Map(input.map((p) => [`${p[0]},${p[1]}`, p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P[] = [], up: P[] = [];
  for (const p of pts) {
    while (lo.length >= 2 && cross(lo.at(-2)!, lo.at(-1)!, p) <= 0) lo.pop();
    lo.push(p);
  }
  for (const p of [...pts].reverse()) {
    while (up.length >= 2 && cross(up.at(-2)!, up.at(-1)!, p) <= 0) up.pop();
    up.push(p);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

function segDist(p: P, a: P, b: P) {
  const vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L2));
  return Math.hypot(a[0] + vx * t - p[0], a[1] + vz * t - p[1]);
}

/** Douglas-Peucker. */
function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  let d = -1, k = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const di = segDist(pts[i]!, pts[0]!, pts.at(-1)!);
    if (di > d) [d, k] = [di, i];
  }
  return d > tol ? [...simplify(pts.slice(0, k + 1), tol).slice(0, -1), ...simplify(pts.slice(k), tol)] : [pts[0]!, pts.at(-1)!];
}

/** The line moved by (dx, dz) at its first point, less and less along it, not at all from `over` m on. */
function fade(run: P[], dx: number, dz: number, over: number): P[] {
  let L = 0;
  return run.map((p, i) => {
    if (i) L += Math.hypot(p[0] - run[i - 1]![0], p[1] - run[i - 1]![1]);
    const f = Math.max(0, 1 - L / over);
    return [p[0] + dx * f, p[1] + dz * f];
  });
}

/** The smallest rectangle around a footprint: centre x, z, the long side's direction (rad), half length, half depth. */
export function rectangle(pts: P[]): [number, number, number, number, number] {
  const h = hull(pts);
  let best: [number, number, number, number, number, number] | null = null;
  for (let i = 0; i < h.length; i++) {
    const [a, b] = [h[i]!, h[(i + 1) % h.length]!];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t);
    const u = h.map((p) => p[0] * c + p[1] * s), v = h.map((p) => -p[0] * s + p[1] * c);
    const [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)];
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best[0]) best = [area, t, (u1 + u0) / 2, (v1 + v0) / 2, (u1 - u0) / 2, (v1 - v0) / 2];
  }
  const [, t0, mu, mv, hu0, hv0] = best!;
  let [t, hu, hv] = [t0, hu0, hv0];
  if (hv > hu) [t, hu, hv] = [t + Math.PI / 2, hv, hu];
  const c = Math.cos(t0), s = Math.sin(t0);
  return [mu * c - mv * s, mu * s + mv * c, t, hu, hv];
}

const r1 = (v: number) => (Math.abs(v) >= 0.05 ? Math.round(v * 10) / 10 : 0);
const lineLength = (run: P[]) => run.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - run[i]![0], b[1] - run[i]![1]), 0);

/**
 * The houses and onward roads of an own stage. `road` is the game's centre line and `spurs` its crossing roads, both in
 * the stage's frame (x west); `buildings` any elements (only ways tagged building are used), `ways` the roads around.
 */
export function roadsideOf(route: Route, road: P[], spurs: P[][], buildings: OsmElement[], ways: OsmWay[]): { houses: number[]; roads: number[][] } {
  const f = frame(route.points[0]!);
  const m = (ll: LatLon): P => {
    const [e, n] = f.m(ll);
    return [-e, n];
  };
  const whole = densify(route.points.map(m), 2);
  const roadN = new Near(densify(road, 2));
  // Locally the game's road strays from the route, most where a corner was eased: each route point's offset to the
  // road, smoothed over 40 m, moves what lies beside it the same way.
  const raw = whole.map(([x, z]): P => {
    const [d, k] = roadN.at(x, z, 40);
    return d < 40 ? [roadN.pts[k]![0] - x, roadN.pts[k]![1] - z] : [0, 0];
  });
  const res = raw.map((_, i): P => {
    const w = raw.slice(Math.max(0, i - 10), i + 11);
    return [w.reduce((s, r) => s + r[0], 0) / w.length, w.reduce((s, r) => s + r[1], 0) / w.length];
  });
  const fittedN = new Near(whole);
  const G = (ll: LatLon): P => {
    const p = m(ll);
    const [d, k] = fittedN.at(p[0], p[1], 300);
    return d < 300 ? [p[0] + res[k]![0], p[1] + res[k]![1]] : p;
  };
  const xs = road.map((p) => p[0]), zs = road.map((p) => p[1]);
  const box = [Math.min(...xs) - ROAD_FAR, Math.min(...zs) - ROAD_FAR, Math.max(...xs) + ROAD_FAR, Math.max(...zs) + ROAD_FAR] as const;
  const inbox = (g: P[]) => g.some(([x, z]) => box[0] <= x && x <= box[2] && box[1] <= z && z <= box[3]);
  // The route itself, so houses keep off the map's road where the game's strays from it.
  const stageN = new Near(whole.map(([x, z], i) => [x + res[i]![0], z + res[i]![1]]));

  const houses: number[] = [];
  for (const b of buildings) {
    const t = b.tags ?? {};
    if (b.type !== 'way' || !t.building || !b.geometry || b.geometry.length < 4 || NOT_HOUSES.has(t.building)) continue;
    const pts = b.geometry.slice(0, -1).map(G);
    if (!inbox(pts)) continue;
    const [cx, cz, d, hl, hd] = rectangle(pts);
    if (hl < 1.2 || hd < 1 || roadN.at(cx, cz, FAR)[0] > FAR) continue;
    // The walls at least 6.5 m from the centre of the game's road and of the map's: off the road and its verge. The
    // walls drawn, that is: the rectangle, which sticks out past an L-shaped footprint.
    const c = Math.cos(d), sn = Math.sin(d);
    const box4 = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]): P => [cx + u * hl * c - v * hd * sn, cz + u * hl * sn + v * hd * c]);
    if (densify([...box4, box4[0]!], 2).some(([x, z]) => Math.min(roadN.at(x, z, 20)[0], stageN.at(x, z, 20)[0]) < 6.5)) continue;
    const area = 4 * hl * hd;
    let kind = area < 28 ? 2 : BARNS.has(t.building) || area > 260 || hl > 2.3 * hd ? 1 : 0;
    if (kind === 1 && area < 40) kind = 2;
    // yaw as in Prop: the long side along local x, turned by yaw about +y, i.e. x -> (cos yaw, -sin yaw).
    houses.push(r1(cx), r1(cz), Math.round(Math.atan2(-Math.sin(d), Math.cos(d)) * 1000) / 1000, r1(hl), r1(hd), kind);
  }

  // Roads: the map's roads in pieces at least 10 m from the stage and 3 m from its spurs, out to ROAD_FAR. A piece whose
  // next point is at a spur's end carries that spur on: it starts there, fading back onto the map over 40 m. A piece
  // carries on one already taken where it goes straight on from its end, unless it is a driveway.
  const spurN = spurs.length ? new Near(spurs.flatMap((sp) => densify(sp, 2))) : null;
  const ends = spurs.map((sp) => sp.at(-1)!);
  type Piece = { run: P[]; pre: P | null; post: P | null; through: boolean };
  const pieces: Piece[] = [];
  for (const w of ways) {
    const hw = w.tags?.highway;
    if ((!HIGHWAYS.has(hw ?? '') && hw !== 'service') || w.tags?.area === 'yes' || w.geometry.length < 2) continue;
    const coarse = w.geometry.map(G);
    if (!inbox(coarse)) continue;
    const pts = densify(coarse, 4);
    const free = pts.map(([x, z]) => roadN.at(x, z, ROAD_FAR)[0] <= ROAD_FAR && stageN.at(x, z, 20)[0] >= 10 && (!spurN || spurN.at(x, z, 10)[0] >= 3));
    for (let k = 0; k < pts.length; ) {
      if (!free[k]) {
        k++;
        continue;
      }
      let j = k;
      while (j + 1 < pts.length && free[j + 1]) j++;
      pieces.push({ run: pts.slice(k, j + 1), pre: k ? pts[k - 1]! : null, post: j + 1 < pts.length ? pts[j + 1]! : null, through: HIGHWAYS.has(hw!) });
      k = j + 1;
    }
  }
  const roads: number[][] = [];
  const tips: [P, P][] = []; // the free ends of the roads taken: point and outward direction
  const atSpurEnd = (q: P | null): P | null => {
    if (!q || !spurN || spurN.at(q[0], q[1], 10)[0] >= 3) return null;
    const e = ends.reduce((a, b) => (Math.hypot(b[0] - q[0], b[1] - q[1]) < Math.hypot(a[0] - q[0], a[1] - q[1]) ? b : a));
    return Math.hypot(e[0] - q[0], e[1] - q[1]) < 12 ? e : null;
  };
  const heading = (a: P, b: P): P => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  };
  const straightOn = (p: P, inward: P) => tips.some(([tp, td]) => Math.hypot(tp[0] - p[0], tp[1] - p[1]) < 1 && inward[0] * td[0] + inward[1] * td[1] > 0.7);
  for (let taken = true; taken; ) {
    taken = false;
    for (const piece of [...pieces]) {
      let run = piece.run;
      const start = ([[0, piece.pre], [1, piece.post]] as const).map(([end, q]) => [end, q, atSpurEnd(q)] as const).find(([, , e]) => e);
      if (start) {
        const [end, q, e] = start as readonly [0 | 1, P, P];
        run = fade(end === 0 ? [q, ...run] : [...run, q].reverse(), e[0] - q[0], e[1] - q[1], 40);
      } else if (!piece.through || run.length < 2) continue;
      else if (straightOn(run[0]!, heading(run[0]!, run[1]!))) {
        /* carries on from its first point */
      } else if (straightOn(run.at(-1)!, heading(run.at(-1)!, run.at(-2)!))) run = [...run].reverse();
      else continue;
      pieces.splice(pieces.indexOf(piece), 1);
      taken = true;
      tips.push([run.at(-1)!, heading(run.at(-2)!, run.at(-1)!)]);
      if (lineLength(run) >= 8) roads.push(simplify(run, 0.6).flatMap(([x, z]) => [r1(x), r1(z)]));
    }
  }
  return { houses, roads };
}
