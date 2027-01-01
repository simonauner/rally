/**
 * A player's own stage from open map data, in the browser: the route between two clicked points over the roads in
 * OpenStreetMap, and from it the stage's centre line, heights, widths, surfaces, crossing roads, landmarks and forest.
 * Pure: the data is fetched elsewhere (builder.ts) and passed in. Ported from tools/stages/pipeline.py ('route' and
 * 'parts'), widths.py, cap_grade.py, landmarks.py and forest.py, so an own stage comes out like the game's own.
 */
import type { Landmark } from '../physics/stage';
import { FOREST_MAX_HEIGHT, FOREST_OFFSETS, FOREST_STEP } from '../physics/real/forest';
import { KY, kx, type LatLon } from './geo';

/** A way from Overpass with `out geom`: its node ids and their positions. */
export interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  geometry: LatLon[];
  tags: Record<string, string>;
}

/** Any element from Overpass with `out tags geom` (landmarks). */
export interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
  geometry?: LatLon[];
  /** With `out center`: the middle of a way, in place of its points. */
  center?: LatLon;
  members?: { role: string; geometry?: LatLon[] }[];
}

/** The road types a stage may follow, and how much less a route likes each per metre than a forest track. */
const ROAD_COST: Record<string, number> = {
  track: 1,
  unclassified: 1,
  road: 1.1,
  tertiary: 1.3,
  service: 1.6,
  residential: 1.8,
  secondary: 2.2,
  primary: 3,
  living_street: 3,
  trunk: 5,
};
export const HIGHWAY_TYPES = Object.keys(ROAD_COST).flatMap((k) => (['tertiary', 'secondary', 'primary', 'trunk'].includes(k) ? [k, `${k}_link`] : [k]));
const typeOf = (w: { tags?: Record<string, string> }) => (w.tags?.highway ?? '').replace('_link', '');

/** How far from a clicked point the nearest road may be (m). */
const SNAP = 300;

/** A flat frame in metres (east, north) around a point, like the stage generator's. */
export function frame(o: LatLon) {
  const KX = kx(o.lat);
  return {
    m: (p: LatLon): [number, number] => [(p.lon - o.lon) * KX, (p.lat - o.lat) * KY],
    ll: (e: number, n: number): LatLon => ({ lat: o.lat + n / KY, lon: o.lon + e / KX }),
  };
}

export interface Route {
  /** The route's points, the nodes of the ways it follows. */
  points: LatLon[];
  /** The OSM node id of each point. */
  nodes: number[];
  /** The way each stretch from a point to the next follows. */
  ways: number[];
  /** Length (m). */
  length: number;
}

/** The roads a route may follow as a graph: each node's position, and the stretches from it to its neighbours. */
function graph(ways: OsmWay[], f: ReturnType<typeof frame>) {
  const pos = new Map<number, LatLon>();
  const adj = new Map<number, { to: number; cost: number; way: number; length: number }[]>();
  for (const w of ways) {
    const factor = ROAD_COST[typeOf(w)];
    if (!factor || w.tags.area === 'yes' || w.nodes.length !== w.geometry.length) continue;
    w.nodes.forEach((id, i) => pos.set(id, w.geometry[i]!));
    for (let i = 1; i < w.nodes.length; i++) {
      const [a, b] = [w.nodes[i - 1]!, w.nodes[i]!];
      const [ax, az] = f.m(w.geometry[i - 1]!), [bx, bz] = f.m(w.geometry[i]!);
      const length = Math.hypot(bx - ax, bz - az);
      for (const [u, v] of [[a, b], [b, a]] as const) {
        if (!adj.has(u)) adj.set(u, []);
        adj.get(u)!.push({ to: v, cost: length * factor, way: w.id, length });
      }
    }
  }
  return { pos, adj };
}

/**
 * The route from `start` to `finish` over the roads, preferring the small gravel roads a rally would drive.
 * A string says why there is none: 'no-road-start', 'no-road-finish' or 'no-route'.
 */
export function findRoute(ways: OsmWay[], start: LatLon, finish: LatLon): Route | 'no-road-start' | 'no-road-finish' | 'no-route' {
  const f = frame(start);
  const { pos, adj } = graph(ways, f);
  const nearest = (p: LatLon) => {
    const [px, pz] = f.m(p);
    let best: [number, number] | null = null;
    for (const [id, q] of pos) {
      if (!adj.has(id)) continue;
      const [x, z] = f.m(q);
      const d = Math.hypot(x - px, z - pz);
      if (d <= SNAP && (!best || d < best[1])) best = [id, d];
    }
    return best?.[0];
  };
  const a = nearest(start), b = nearest(finish);
  if (a === undefined) return 'no-road-start';
  if (b === undefined) return 'no-road-finish';
  // Dijkstra with a binary heap.
  const dist = new Map<number, number>([[a, 0]]);
  const prev = new Map<number, { from: number; way: number; length: number }>();
  const heap: [number, number][] = [[0, a]];
  const push = (item: [number, number]) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (u === b) break;
    if (d > dist.get(u)!) continue;
    for (const e of adj.get(u) ?? []) {
      const nd = d + e.cost;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, { from: u, way: e.way, length: e.length });
        push([nd, e.to]);
      }
    }
  }
  if (!dist.has(b) || a === b) return 'no-route';
  const nodes = [b], wayIds: number[] = [];
  let length = 0;
  while (nodes.at(-1) !== a) {
    const p = prev.get(nodes.at(-1)!)!;
    wayIds.push(p.way);
    length += p.length;
    nodes.push(p.from);
  }
  nodes.reverse();
  wayIds.reverse();
  return { points: nodes.map((id) => pos.get(id)!), nodes, ways: wayIds, length };
}

/** The sharpest turn (rad) a road past the finish may take off the stage's way in: any more and it is no way on. */
const ONWARD_TURN = 2.2;

/**
 * `route` carried on `metres` past its finish along the roads, the straightest way on at each node, as the road a car
 * stops on; null where the roads end first or only turn back.
 */
export function extendRoute(route: Route, ways: OsmWay[], metres: number): Route | null {
  const f = frame(route.points[0]!);
  const { pos, adj } = graph(ways, f);
  const nodes = [...route.nodes], wayIds = [...route.ways], points = [...route.points];
  const seen = new Set(nodes);
  let added = 0;
  while (added < metres) {
    const here = f.m(points.at(-1)!);
    // The way in, from at least 10 m back, so a short stretch between close nodes doesn't set it.
    let k = points.length - 2;
    while (k > 0 && Math.hypot(...f.m(points[k]!).map((v, i) => v - here[i]!)) < 10) k--;
    const back = f.m(points[k]!);
    const heading = Math.atan2(here[1] - back[1], here[0] - back[0]);
    let best: { to: number; way: number; length: number } | null = null, bestTurn = ONWARD_TURN;
    for (const e of adj.get(nodes.at(-1)!) ?? []) {
      if (seen.has(e.to)) continue;
      const [x, z] = f.m(pos.get(e.to)!);
      const h = Math.atan2(z - here[1], x - here[0]);
      const turn = Math.abs(Math.atan2(Math.sin(h - heading), Math.cos(h - heading)));
      if (turn < bestTurn) [best, bestTurn] = [e, turn];
    }
    if (!best) return null;
    nodes.push(best.to);
    seen.add(best.to);
    wayIds.push(best.way);
    points.push(pos.get(best.to)!);
    added += best.length;
  }
  return { points, nodes, ways: wayIds, length: route.length + added };
}

/** Distance from q to segment AB. */
function segDist(q: [number, number], A: [number, number], B: [number, number]) {
  const vx = B[0] - A[0], vy = B[1] - A[1];
  const L2 = vx * vx + vy * vy || 1e-9;
  const t = Math.max(0, Math.min(1, ((q[0] - A[0]) * vx + (q[1] - A[1]) * vy) / L2));
  return Math.hypot(A[0] + vx * t - q[0], A[1] + vy * t - q[1]);
}

/** The most a point lies from the next (m). */
const STEP = 20;
/** The tightest radius (m) a corner away from a junction's own corner is smoothed to, about 15 m in the end. */
const MIN_R = 30;
/**
 * Where the stage turns at a junction it keeps the map's corner, as a junction looks: an arc of this centre line radius
 * (m) at the junction, instead of the bend MIN_R would spread over some 60 m beside it.
 */
const JUNCTION_R = 10;
/**
 * How far either side of the junction its corner may reach (m). A sharper turn (over about 143°) is a hairpin rather
 * than a corner at a junction, and is eased like any other.
 */
const JUNCTION_REACH = 30;
/** The least turn (rad) at a junction, measured 15 m either side, that gets a corner of its own. */
const JUNCTION_TURN = 0.5;
/** The spacing of the points along a junction corner (m), and the least gap to the next of the STEP m points. */
const ARC_STEP = 5;
const ARC_CLEAR = 5;

/** The direction change at point i of a polyline (rad). */
function turn(p: [number, number][], i: number) {
  const a = p[i - 1]!, b = p[i]!, c = p[i + 1]!;
  const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  return Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
}

/** The radius (m) the polyline turns with at point i: its two segments' mean length over the turn. */
function radiusAt(p: [number, number][], i: number) {
  const ang = turn(p, i);
  const len = (Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]) + Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1])) / 2;
  return ang > 1e-6 ? len / ang : Infinity;
}

/** Distances along a polyline. */
function along(P: [number, number][]) {
  const s = [0];
  for (let i = 1; i < P.length; i++) s.push(s[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
  return s;
}

/**
 * The centre line in metres east and north of the start, a point every STEP m, smoothed. Where the route turns
 * at a junction (a node with more than two roads, in `ways`), the corner is an arc of JUNCTION_R through the junction's
 * mouth with a point every ARC_STEP m, kept as it is; elsewhere tight corners are eased to MIN_R.
 */
export function centreLine(route: Route, ways: OsmWay[]): { sm: [number, number][]; lls: LatLon[]; total: number } {
  const f = frame(route.points[0]!);
  const P = route.points.map(f.m);
  const s = along(P);
  const total = s.at(-1)!;
  const at = (d: number): [number, number] => {
    d = Math.min(Math.max(d, 0), total);
    let i = 0;
    while (i < s.length - 2 && s[i + 1]! < d) i++;
    const t = (d - s[i]!) / (s[i + 1]! - s[i]! || 1);
    return [P[i]![0] + (P[i + 1]![0] - P[i]![0]) * t, P[i]![1] + (P[i + 1]![1] - P[i]![1]) * t];
  };
  // The roads at each node: a junction has more than two neighbours.
  const near = new Map<number, Set<number>>();
  for (const w of ways) {
    if (!ROAD_COST[typeOf(w)]) continue;
    w.nodes.forEach((id, k) => {
      if (!near.has(id)) near.set(id, new Set());
      for (const j of [k - 1, k + 1]) if (j >= 0 && j < w.nodes.length) near.get(id)!.add(w.nodes[j]!);
    });
  }
  // The points every STEP m from the start, as on a stage without junction corners; each corner replaces those around it.
  let pts = Array.from({ length: Math.floor(total / STEP) + 1 }, (_, k) => ({ p: at(k * STEP), d: k * STEP, fixed: false }));
  let end = 0;
  route.nodes.forEach((id, i) => {
    if ((near.get(id)?.size ?? 0) < 3) return;
    const node = P[i]!, pin = at(s[i]! - 15), pout = at(s[i]! + 15);
    const u = [node[0] - pin[0], node[1] - pin[1]], v = [pout[0] - node[0], pout[1] - node[1]];
    const [lu, lv] = [Math.hypot(u[0]!, u[1]!), Math.hypot(v[0]!, v[1]!)];
    if (lu < 1 || lv < 1) return;
    const [ux, uz, vx, vz] = [u[0]! / lu, u[1]! / lu, v[0]! / lv, v[1]! / lv];
    const cross = ux * vz - uz * vx;
    const ang = Math.atan2(Math.abs(cross), ux * vx + uz * vz);
    if (ang < JUNCTION_TURN) return;
    const T = JUNCTION_R * Math.tan(ang / 2);
    if (T > JUNCTION_REACH || s[i]! - T < end + STEP || s[i]! + T > pts.at(-1)!.d - STEP) return;
    // The arc from T before the junction to T after it, turning towards the side the road goes.
    const R = JUNCTION_R, side = Math.sign(cross);
    const A: [number, number] = [node[0] - ux * T, node[1] - uz * T];
    const C = [A[0] - uz * R * side, A[1] + ux * R * side];
    const [dx, dz] = [A[0] - C[0]!, A[1] - C[1]!];
    const m = Math.max(2, Math.ceil((R * ang) / ARC_STEP));
    const arc = Array.from({ length: m + 1 }, (_, k) => {
      const phi = (side * ang * k) / m;
      const p: [number, number] = [C[0]! + dx * Math.cos(phi) - dz * Math.sin(phi), C[1]! + dx * Math.sin(phi) + dz * Math.cos(phi)];
      return { p, d: s[i]! - T + (2 * T * k) / m, fixed: true };
    });
    pts = [...pts.filter((q) => q.d < s[i]! - T - ARC_CLEAR || q.d > s[i]! + T + ARC_CLEAR), ...arc].sort((a, b) => a.d - b.d);
    end = s[i]! + T;
  });
  const full = pts.map((q) => q.p), fixed = pts.map((q) => q.fixed);
  const sm = full.map((p, i): [number, number] =>
    i === 0 || i === full.length - 1 || fixed[i] ? p : [(full[i - 1]![0] + 2 * p[0] + full[i + 1]![0]) / 4, (full[i - 1]![1] + 2 * p[1] + full[i + 1]![1]) / 4],
  );
  for (let it = 0; it < 200; it++) {
    let changed = false;
    for (let i = 1; i < sm.length - 1; i++) {
      // A point beside a junction corner keeps its place: its bend is the corner's, which stays as it is.
      // Points STEP m apart here, so the radius is measured on STEP: on the points' own spacing a hairpin's points
      // would draw closer as they are eased and never settle.
      if (fixed[i - 1] || fixed[i] || fixed[i + 1] || STEP / turn(sm, i) >= MIN_R) continue;
      const a = sm[i - 1]!, b = sm[i]!, c = sm[i + 1]!;
      sm[i] = [0.5 * b[0] + 0.25 * (a[0] + c[0]), 0.5 * b[1] + 0.25 * (a[1] + c[1])];
      changed = true;
    }
    if (!changed) break;
  }
  return { sm, lls: sm.map(([e, n]) => f.ll(e, n)), total };
}

/** The steepest grade an own stage keeps, as the game's real stages. */
const MAX_GRADE = 0.12;

/**
 * The height profile from the heights at each centre line point (null where none was found): gaps filled, lightly
 * smoothed, the grade capped (on snow the first 60 m nearly flat, so a car pulls away), and the start at 0.
 */
export function profile(raw: (number | null)[], sm: [number, number][], winter: boolean): number[] {
  const known = raw.flatMap((y, i) => (y === null || !Number.isFinite(y) ? [] : [i]));
  if (!known.length) return raw.map(() => 0);
  let ys = raw.map((y, i) => {
    if (y !== null && Number.isFinite(y)) return y;
    const after = known.find((k) => k > i), before = [...known].reverse().find((k) => k < i);
    if (before === undefined) return raw[after!]!;
    if (after === undefined) return raw[before]!;
    return raw[before]! + ((raw[after]! - raw[before]!) * (i - before)) / (after - before);
  });
  ys = ys.map((y, i) => (ys[Math.max(0, i - 1)]! + 2 * y + ys[Math.min(ys.length - 1, i + 1)]!) / 4);
  const seg = sm.slice(1).map((p, i) => Math.hypot(p[0] - sm[i]![0], p[1] - sm[i]![1]));
  for (let it = 0; it < 5000; it++) {
    let changed = false;
    let s = 0;
    for (let i = 0; i < ys.length - 1; i++) {
      const lim = (winter && s < 60 ? 0.05 : MAX_GRADE) * seg[i]!;
      const d = ys[i + 1]! - ys[i]!;
      if (Math.abs(d) > lim + 1e-3) {
        const adj = ((Math.abs(d) - lim) / 2) * Math.sign(d);
        ys[i] += adj;
        ys[i + 1] -= adj;
        changed = true;
      }
      s += seg[i]!;
    }
    if (!changed) break;
  }
  return ys.map((y) => y - ys[0]!);
}

/** Width (m) per road type, as widths.py. */
const WIDTH: Record<string, number> = { track: 6, service: 6, road: 6, unclassified: 7, residential: 7, tertiary: 8, secondary: 8, primary: 8, trunk: 8 };
const PAVED = /^(asphalt|paved|concrete|chipseal|paving_stones|sett)/;

/** The surface from a road's tags: paved roads tarmac, the rest gravel; main and residential roads without a tag tarmac. */
function surfaceLetter(tags: Record<string, string> | undefined): 'a' | 'g' {
  const s = tags?.surface;
  if (s) return PAVED.test(s) ? 'a' : 'g';
  return ['trunk', 'primary', 'secondary', 'residential'].includes(typeOf({ tags })) ? 'a' : 'g';
}

/**
 * The width and surface at each centre line point from the way the route follows there: of the stretch from that
 * point to the next, which the point's surface covers in the game, measured at its middle. Not from the nearest road,
 * so a crossing road changes nothing and the surface changes where the route leaves one road for the next.
 */
export function widthsAndSurfaces(sm: [number, number][], route: Route, ways: OsmWay[]): { widths: number[]; surfaces: string } {
  const f = frame(route.points[0]!);
  const P = route.points.map(f.m);
  const byId = new Map(ways.map((w) => [w.id, w]));
  const out = sm.map((p, i) => {
    const q = sm[i + 1] ?? p;
    const mid: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let best = 0;
    for (let k = 1, bd = Infinity; k < P.length; k++) {
      const d = segDist(mid, P[k - 1]!, P[k]!);
      if (d < bd) [best, bd] = [k - 1, d];
    }
    const w = byId.get(route.ways[best]!);
    return [WIDTH[typeOf(w ?? {})] ?? 6, surfaceLetter(w?.tags)] as const;
  });
  return { widths: out.map((o) => o[0]), surfaces: out.map((o) => o[1]).join('') };
}

/**
 * The crossing roads the stage passes, 80 m of each from the junction, in metres east and north of the start, with
 * their width and surface: from the start's own junction on, not in the last 60 m, not ones that run back along the
 * stage, and one per place they end.
 */
export function spursOf(route: Route, sm: [number, number][], ways: OsmWay[]): { points: [number, number][]; width: number; surface: 'a' | 'g' }[] {
  const f = frame(route.points[0]!);
  const s = along(route.points.map(f.m));
  const total = s.at(-1)!;
  const index = new Map(route.nodes.map((id, i) => [id, i]));
  const droad = (q: [number, number]) => {
    let d = Infinity;
    for (let i = 1; i < sm.length; i++) d = Math.min(d, segDist(q, sm[i - 1]!, sm[i]!));
    return d;
  };
  const spurs: { points: [number, number][]; width: number; surface: 'a' | 'g' }[] = [];
  for (const w of ways) {
    if (!ROAD_COST[typeOf(w)] && typeOf(w) !== 'track') continue;
    w.nodes.forEach((id, k) => {
      const ri = index.get(id);
      if (ri === undefined || !(s[ri]! < total - 60)) return;
      for (const dir of [1, -1]) {
        const seq: [number, number][] = [];
        for (let j = k; j >= 0 && j < w.nodes.length; j += dir) seq.push(f.m(w.geometry[j]!));
        if (seq.length < 2) continue;
        // Not the stage's own road: the next node along this way is not the stage's next or previous point.
        const nextId = w.nodes[k + dir];
        if (nextId !== undefined && (route.nodes[ri + 1] === nextId || route.nodes[ri - 1] === nextId)) continue;
        let ps: [number, number][] = [seq[0]!];
        let L = 0;
        for (let j = 1; j < seq.length; j++) {
          const [pa, pb] = [seq[j - 1]!, seq[j]!];
          const d = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
          if (L + d >= 80) {
            const t = (80 - L) / d;
            ps.push([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
            L = 80;
            break;
          }
          L += d;
          ps.push(pb);
        }
        if (L < 40) continue;
        // The first point after the junction at least 20 m away, so the direction and the barrier come out right.
        ps = [ps[0]!, ...ps.slice(1, -1).filter((q) => Math.hypot(q[0] - ps[0]![0], q[1] - ps[0]![1]) >= 20), ps.at(-1)!];
        let acc = 0, back = false;
        for (let j = 1; j < ps.length && !back; j++) {
          const [pa, pb] = [ps[j - 1]!, ps[j]!];
          const d = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), n = Math.max(1, Math.floor(d / 5));
          for (let kk = 1; kk <= n; kk++) {
            acc += d / n;
            const q: [number, number] = [pa[0] + ((pb[0] - pa[0]) * kk) / n, pa[1] + ((pb[1] - pa[1]) * kk) / n];
            if (acc >= 15 && droad(q) < 12) back = true;
          }
        }
        if (back) continue;
        if (spurs.some((o) => Math.hypot(ps.at(-1)![0] - o.points.at(-1)![0], ps.at(-1)![1] - o.points.at(-1)![1]) < 40)) continue;
        spurs.push({ points: ps, width: WIDTH[typeOf(w)] ?? 6, surface: surfaceLetter(w.tags) });
      }
    });
  }
  return spurs;
}

/** The OSM keys the landmarks are read from. */
export const LANDMARK_KEYS = ['natural', 'waterway', 'landuse', 'building', 'power', 'place'];

function inside(x: number, z: number, pts: [number, number][]) {
  let c = false;
  for (let i = 1; i < pts.length; i++) {
    const [x1, z1] = pts[i - 1]!, [x2, z2] = pts[i]!;
    if (z1 > z !== z2 > z && x < x1 + ((z - z1) * (x2 - x1)) / (z2 - z1)) c = !c;
  }
  return c;
}

/** Where segments ab and cd cross, as a fraction along ab, or null. */
function cross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0]! * s[1]! - r[1]! * s[0]!;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1]! - (c[1] - a[1]) * s[0]!) / den, u = ((c[0] - a[0]) * r[1]! - (c[1] - a[1]) * r[0]!) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

type AreaKind = 'field' | 'farm' | 'lake' | 'bog' | 'clearcut';
function areaKind(t: Record<string, string>): AreaKind | undefined {
  if (['farmland', 'meadow', 'grass'].includes(t.landuse!) || t.natural === 'grassland') return 'field';
  if (['residential', 'farmyard'].includes(t.landuse!)) return 'farm';
  if (t.natural === 'water') return 'lake';
  if (t.natural === 'wetland') return 'bog';
  if (['scrub', 'heath'].includes(t.natural!) || t.landuse === 'clearcut') return 'clearcut';
}

/** Fields, farms, lakes, bogs, clear-cuts, power lines, bridges and crests along the route, as landmarks.py. */
export function landmarksOf(route: Route, features: OsmElement[]): Landmark[] {
  const f = frame(route.points[0]!);
  const P = route.points.map(f.m);
  const S = along(P);
  const total = S.at(-1)!;
  // The route every 10 m with the normal pointing left in the direction of travel.
  const R: [number, number, number, number, number][] = [];
  for (let d = 0, i = 0; d < total; d += 10) {
    while (S[i + 1]! < d) i++;
    const t = (d - S[i]!) / (S[i + 1]! - S[i]! || 1);
    const hx = P[i + 1]![0] - P[i]![0], hz = P[i + 1]![1] - P[i]![1], L = Math.hypot(hx, hz) || 1;
    R.push([d, P[i]![0] + hx * t, P[i]![1] + hz * t, -hz / L, hx / L]);
  }
  const polys: [AreaKind, [number, number][], [number, number, number, number]][] = [];
  for (const e of features) {
    const k = areaKind(e.tags ?? {});
    if (!k) continue;
    const rings = e.type === 'way' && e.geometry ? [e.geometry] : (e.members ?? []).flatMap((m) => (m.role === 'outer' && m.geometry ? [m.geometry] : []));
    for (const r of rings) {
      if (r.length < 4 || r[0]!.lat !== r.at(-1)!.lat || r[0]!.lon !== r.at(-1)!.lon) continue;
      const pts = r.map(f.m);
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      polys.push([k, pts, [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]]);
    }
  }
  const OFFSETS: Record<AreaKind, number[]> = { field: [20, 35], farm: [20, 35], lake: [25, 40], bog: [20, 35], clearcut: [20, 35] };
  const hits = new Map<string, number[]>();
  const hit = (k: string, side: number, d: number) => {
    const key = `${k},${side}`;
    if (!hits.has(key)) hits.set(key, []);
    hits.get(key)!.push(d);
  };
  for (const [d, x, z, nx, nz] of R)
    for (const side of [1, -1])
      for (const [k, pts, [x0, z0, x1, z1]] of polys) {
        if (hits.get(`${k},${side}`)?.at(-1) === d) continue;
        for (const off of OFFSETS[k]) {
          const px = x + nx * off * side, pz = z + nz * off * side;
          if (x0 <= px && px <= x1 && z0 <= pz && pz <= z1 && inside(px, pz, pts)) {
            hit(k, side, d);
            break;
          }
        }
      }
  // Houses near the road become farms even where OSM has no residential area.
  const grid = new Map<string, (typeof R)[number][]>();
  for (const r of R) {
    const key = `${Math.floor(r[1] / 50)},${Math.floor(r[2] / 50)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(r);
  }
  for (const e of features) {
    if (!e.tags?.building || !e.geometry?.length) continue;
    const g = e.geometry.map(f.m);
    const cx = g.reduce((a, p) => a + p[0], 0) / g.length, cz = g.reduce((a, p) => a + p[1], 0) / g.length;
    let best: [number, number, number] | null = null;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const [d, x, z, nx, nz] of grid.get(`${Math.floor(cx / 50) + dx},${Math.floor(cz / 50) + dz}`) ?? []) {
          const dist = Math.hypot(cx - x, cz - z);
          if (!best || dist < best[0]) best = [dist, d, (cx - x) * nx + (cz - z) * nz > 0 ? 1 : -1];
        }
    if (best && best[0] >= 5 && best[0] <= 45) for (let d = best[1] - 20; d <= best[1] + 20; d += 10) hit('farm', best[2], d);
  }
  const spans: [string, number, number, number][] = [];
  for (const [key, list] of hits) {
    const [k, side] = key.split(',');
    const ds = [...new Set(list)].sort((a, b) => a - b);
    let cur: [number, number] | null = null;
    for (const d of ds) {
      if (cur && d - cur[1] <= 30) cur[1] = d;
      else {
        if (cur) spans.push([k!, Number(side), cur[0], cur[1]]);
        cur = [d, d];
      }
    }
    if (cur) spans.push([k!, Number(side), cur[0], cur[1]]);
  }
  const out: Landmark[] = spans
    .filter(([k, , a, b]) => b - a >= (k === 'lake' ? 40 : 50))
    .map(([kind, side, from, to]) => ({ kind: kind as Landmark['kind'], side: side as -1 | 1, from: Math.max(0, from), to: Math.min(total, to) }));
  // Points where the route crosses a power line or a stream, and named crests.
  const points: [Landmark['kind'], number][] = [];
  for (const e of features) {
    const t = e.tags ?? {};
    const g = e.geometry;
    const k = t.power === 'line' ? 'power' : t.waterway === 'river' || (t.waterway === 'stream' && t.name) ? 'bridge' : null;
    if (k === 'bridge' && t.tunnel === 'culvert') continue;
    if (k && g && e.type === 'way') {
      const L = g.map(f.m);
      for (let j = 0; j < P.length - 1; j++)
        for (let c = 1; c < L.length; c++) {
          const u = cross(P[j]!, P[j + 1]!, L[c - 1]!, L[c]!);
          if (u !== null) points.push([k, S[j]! + u * (S[j + 1]! - S[j]!)]);
        }
    }
    if (t.place && (t.name ?? '').includes('Crest') && e.lat !== undefined && e.lon !== undefined) {
      const [x, z] = f.m({ lat: e.lat, lon: e.lon });
      const near = R.reduce((b, r) => (Math.hypot(r[1] - x, r[2] - z) < Math.hypot(b[1] - x, b[2] - z) ? r : b), R[0]!);
      if (Math.hypot(near[1] - x, near[2] - z) < 40) points.push(['crest', near[0]]);
    }
  }
  points.sort((a, b) => a[1] - b[1]);
  const merged: [Landmark['kind'], number][] = [];
  for (const [k, s] of points) if (!merged.some(([k2, s2]) => k === k2 && Math.abs(s - s2) < 60)) merged.push([k, s]);
  for (const [kind, s] of merged) if (s > 30 && s < total - 30) out.push({ kind, side: 0, from: Math.round(s), to: Math.round(s) });
  return out.map((l) => ({ ...l, from: Math.round(l.from), to: Math.round(l.to) })).sort((a, b) => a.from - b.from);
}

/** One letter a-z per value, as forest.py. */
const LEVELS = 26;
/** Python's round(): halves to the even neighbour, so the letters come out as forest.py's. */
const roundEven = (x: number) => {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
};
const letter = (v: number, top: number) => String.fromCharCode(97 + roundEven((Math.max(0, Math.min(top, v)) / top) * (LEVELS - 1)));

/** A forest sample: crown cover (%), tallest trees (dm), broadleaved and pines' shares (%), each null where unknown. */
export type ForestSample = [number | null, number | null, number | null, number | null];

/** One forest row from the samples at FOREST_OFFSETS on the left and then on the right, as forest.py's encode(). */
export function encodeForestRow(row: ForestSample[]): string {
  const n = FOREST_OFFSETS.length;
  const cover = row.map((r) => letter(r[0] ?? 60, 100)).join('');
  const sides = [row.slice(0, n), row.slice(n)];
  const weighted = (side: ForestSample[], k: 1 | 2 | 3, scale: number) => {
    const w = side.filter((r) => r[0] && r[k] !== null);
    const sum = w.reduce((a, r) => a + r[0]!, 0);
    return w.length ? (w.reduce((a, r) => a + r[0]! * r[k]!, 0) / sum) * scale : 0;
  };
  return (
    cover +
    sides.map((s) => letter(weighted(s, 1, 0.1), FOREST_MAX_HEIGHT)).join('') +
    sides.map((s) => letter(weighted(s, 2, 1), 100)).join('') +
    sides.map((s) => letter(weighted(s, 3, 1), 100)).join('')
  );
}

/** The places sampled for the forest: one row every FOREST_STEP m along the route, at the offsets to each side. */
export function forestPlaces(route: Route): LatLon[][] {
  const f = frame(route.points[0]!);
  const P = route.points.map(f.m);
  const S = along(P);
  const rows: LatLon[][] = [];
  for (let d = 0, i = 0; d <= S.at(-1)!; d += FOREST_STEP) {
    while (i < S.length - 2 && S[i + 1]! < d) i++;
    const t = (d - S[i]!) / (S[i + 1]! - S[i]! || 1);
    const hx = P[i + 1]![0] - P[i]![0], hz = P[i + 1]![1] - P[i]![1], L = Math.hypot(hx, hz) || 1;
    const x = P[i]![0] + hx * t, z = P[i]![1] + hz * t;
    const nx = -hz / L, nz = hx / L;
    rows.push([1, -1].flatMap((side) => FOREST_OFFSETS.map((o) => f.ll(x + nx * o * side, z + nz * o * side))));
  }
  return rows;
}

/** The forest string from the samples per row, or undefined when over a fifth is unknown (outside the data). */
export function forestString(rows: ForestSample[][]): string | undefined {
  const all = rows.flat();
  if (!all.length || all.filter((r) => r[0] === null).length / all.length > 0.2) return undefined;
  return rows.map(encodeForestRow).join('');
}

/** The closest place names to a point, for a stage's name: a hamlet or village within 3 km. */
export function placeName(places: OsmElement[], p: LatLon): string | undefined {
  const f = frame(p);
  let best: [string, number] | undefined;
  for (const e of places) {
    const name = e.tags?.name;
    if (!name || e.lat === undefined || e.lon === undefined) continue;
    const [x, z] = f.m({ lat: e.lat, lon: e.lon });
    const d = Math.hypot(x, z);
    if (d < 3000 && (!best || d < best[1])) best = [name, d];
  }
  return best?.[0];
}

/** Half a cross-section for finding the road surface in the laser scan (m). */
const ROAD_HALF = 15;

type Ground = (E: number, N: number) => number | null;

/**
 * The road in the cross-section through (E, N) along the unit normal (nx, ny), from the 1 m ground heights `ground`, as
 * lidar.py's road(): the flattest, most level 5 m within 10 m of the line, best raised over ditches on both sides; its
 * offset (m) and height, or null.
 */
function roadIn(ground: Ground, E: number, N: number, nx: number, ny: number): [number, number] | null {
  const h: (number | null)[] = [];
  for (let t = -ROAD_HALF; t <= ROAD_HALF; t++) h.push(ground(E + nx * t, N + ny * t));
  let best: [number, number, number] | null = null;
  for (let c = -10; c <= 10; c++) {
    const k = c + ROAD_HALF;
    const win = h.slice(k - 2, k + 3);
    if (win.some((v) => v === null)) continue;
    const w = win as number[];
    const m = w.reduce((s, v) => s + v, 0) / 5, slope = (w[4]! - w[0]!) / 4;
    const rms = Math.sqrt(w.reduce((s, v, j) => s + (v - (m + slope * (j - 2))) ** 2, 0) / 5);
    const left = h.slice(Math.max(0, k - 7), k - 2).filter((v): v is number => v !== null);
    const right = h.slice(k + 3, k + 8).filter((v): v is number => v !== null);
    const raised = left.length && right.length ? Math.min(...[left, right].map((s) => Math.max(0, Math.min(1, m - Math.min(...s))))) : 0;
    const score = rms + 0.3 * Math.abs(slope) - 0.08 * raised + 0.006 * Math.abs(c);
    if (!best || score < best[0]) best = [score, c, m];
  }
  return best && [best[1], best[2]];
}

/**
 * The road surface's height at each point (E, N) of a line in SWEREF 99 TM, from the 1 m ground heights `ground`, as
 * lidar.py: the road found in the cross-section through each point (roadIn). The point's own pixel where no road is
 * found; null where the model has nothing.
 */
export function roadHeights(EN: [number, number][], ground: Ground): (number | null)[] {
  return EN.map(([E, N], i) => {
    const a = EN[Math.max(0, i - 1)]!, b = EN[Math.min(EN.length - 1, i + 1)]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return roadIn(ground, E, N, -(b[1] - a[1]) / L, (b[0] - a[0]) / L)?.[1] ?? ground(E, N);
  });
}

/**
 * A road's flat top: no further than this from the plane through its middle 5 m (m), and out to at most FLAT_REACH m;
 * wider than FLAT_MAX m it lies level with the ground beside it, where no edge shows.
 */
const FLAT = 0.12;
const FLAT_REACH = 20;
const FLAT_MAX = 13;
/** The game's roads are about this much wider than the flat top the scan measures (forest tracks: about 5 m, 6 m in the game). */
const WIDER = 1;

/**
 * The flat top's width (m) in the cross-section through (E, N), as lidar.py's road_width(): out from the road found there
 * while the ground keeps to the plane of its middle 5 m, the shoulders with it; null where no road is found.
 */
function roadWidth(ground: Ground, E: number, N: number, nx: number, ny: number): number | null {
  const r = roadIn(ground, E, N, nx, ny);
  if (!r) return null;
  const [c, m] = r;
  const h = (t: number) => ground(E + nx * t, N + ny * t);
  let num = 0, den = 0;
  for (let t = c - 2; t <= c + 2; t++) {
    const v = h(t);
    if (v !== null) [num, den] = [num + (t - c) * (v - m), den + (t - c) ** 2];
  }
  const slope = den ? num / den : 0;
  const edge = [1, -1].map((d) => {
    let t = c;
    for (let v = h(t + d); Math.abs(t + d - c) <= FLAT_REACH && v !== null && Math.abs(v - (m + slope * (t + d - c))) < FLAT; v = h(t + d)) t += d;
    return t;
  });
  return edge[0]! - edge[1]! + 1;
}

/**
 * The game's width (m) of a paved crossing road from the laser scan, as roadside.py's spur_width(): the flat top's median
 * over cross-sections every 5 m from 20 m out to the spur's end, WIDER m wider; null where fewer than 5 find a road or it
 * lies level with the ground beside it. `points` in metres east and north; `en` takes them to SWEREF 99 TM.
 */
export function pavedSpurWidth(points: [number, number][], en: (e: number, n: number) => [number, number], ground: Ground): number | null {
  const ws: number[] = [];
  const [x0, z0] = points[0]!;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) continue;
    for (let k = 0; k * 5 <= L; k++) {
      const [x, z] = [a[0] + ((b[0] - a[0]) * k * 5) / L, a[1] + ((b[1] - a[1]) * k * 5) / L];
      if (Math.hypot(x - x0, z - z0) < 20) continue;
      const [E0, N0] = en(x, z), [E1, N1] = en(x + (b[0] - a[0]) / L, z + (b[1] - a[1]) / L);
      const n = Math.hypot(E1 - E0, N1 - N0) || 1;
      const w = roadWidth(ground, E0, N0, -(N1 - N0) / n, (E1 - E0) / n);
      if (w !== null) ws.push(w);
    }
  }
  if (ws.length < 5) return null;
  const w = ws.sort((p, q) => p - q)[ws.length >> 1]!;
  return w <= FLAT_MAX ? w + WIDER : null;
}

/** Whether the centre line turns tighter than about a 30 m radius at point i, where the road is widened. */
export function sharpAt(sm: [number, number][], i: number): boolean {
  return i > 0 && i < sm.length - 1 && radiusAt(sm, i) < 30;
}
