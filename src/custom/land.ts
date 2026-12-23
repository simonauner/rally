/**
 * The land around an own stage for its map from the air (aerial.ts), from OpenStreetMap: a port of
 * tools/stages/maps.py (keep the two in step), which makes the game stages' ready-made files. An own stage's is fetched
 * when its page first shows it, and kept in the browser.
 */
import { Busy, overpass } from '../mapData';
import { STAGE_MAPS } from '../stageMaps';
import { frame, type OsmElement } from './build';
import type { LatLon } from './geo';
import { simplify } from './roadside';

type P = [number, number];

const MAP_UNITS = 2000;
/** How far the map reaches from the stage's middle to the west, the east and either way north and south, in the stage's longer side. */
const WEST = 1.6, EAST = 2.4, UP = 1.15;
const W = (WEST + EAST) * MAP_UNITS, H = Math.round(2 * UP * MAP_UNITS);

const OPEN_LANDUSE = ['meadow', 'grass', 'residential', 'clearcut', 'industrial', 'quarry'];
const OPEN_NATURAL = ['grassland', 'scrub', 'heath'];
const AREAS = ['open', 'field', 'bog', 'water'] as const;
function area(t: Record<string, string>): (typeof AREAS)[number] | undefined {
  if (t.natural === 'water' || t.waterway === 'riverbank') return 'water';
  if (t.natural === 'wetland') return 'bog';
  if (t.landuse === 'farmland' || t.landuse === 'farmyard') return 'field';
  if (OPEN_LANDUSE.includes(t.landuse!) || OPEN_NATURAL.includes(t.natural!)) return 'open';
  return undefined;
}

/** Line widths in map units. From high up (a stage longer than FAR m) the smallest roads and the streams are left out. */
const ROADS: Record<string, number> = { motorway: 9, trunk: 9, primary: 9, secondary: 8, tertiary: 7, unclassified: 5, residential: 4, service: 3, track: 3 };
const FAR = 9000;

/** The map's middle in the stage's frame (x west, z north) and the length of its MAP_UNITS (m). */
function reach(points: { x: number; z: number }[]) {
  const xs = points.map((p) => p.x), zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, size: Math.max(x1 - x0, z1 - z0) };
}

const same = (a: P, b: P) => a[0] === b[0] && a[1] === b[1];
const closed = (r: P[]) => r.length > 3 && same(r[0]!, r.at(-1)!);
const shoelace = (r: P[]) => Math.abs(r.slice(1).reduce((sum, q, i) => sum + r[i]![0] * q[1] - q[0] * r[i]![1], 0)) / 2;

/** A multipolygon's ways joined end to end into closed rings; pieces that never close are dropped. */
function joinRings(ways: P[][]): P[][] {
  const left = [...ways];
  const rings: P[][] = [];
  for (let ring = left.pop(); ring; ring = left.pop()) {
    while (!same(ring[0]!, ring.at(-1)!)) {
      const end: P = ring.at(-1)!;
      const i = left.findIndex((w) => same(w[0]!, end) || same(w.at(-1)!, end));
      if (i < 0) break;
      const [w] = left.splice(i, 1) as [P[]];
      ring = [...ring, ...(same(w[0]!, end) ? w : [...w].reverse()).slice(1)];
    }
    if (closed(ring)) rings.push(ring);
  }
  return rings;
}

/** A closed ring cut off by the map's edges (Sutherland-Hodgman): closed again, or empty where nothing of it is inside. */
function clip(ring: P[]): P[] {
  let pts = ring.slice(0, -1);
  for (const [k, lim, keep] of [[0, 0, 1], [0, W, -1], [1, 0, 1], [1, H, -1]] as const) {
    pts = pts.flatMap((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      const [ia, ib] = [(a[k] - lim) * keep >= 0, (b[k] - lim) * keep >= 0];
      const t = (lim - a[k]) / (b[k] - a[k]);
      return [...(ia ? [a] : []), ...(ia !== ib ? [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as P] : [])];
    });
  }
  return pts.length >= 3 ? [...pts, pts[0]!] : [];
}

/** A closed ring simplified as two halves, split at the point farthest from its first, a long shore in pieces. */
function simplifyRing(ring: P[], tol: number): P[] {
  const far = ring.map((p) => Math.hypot(p[0] - ring[0]![0], p[1] - ring[0]![1]));
  const k = far.reduce((best, d, i) => (d > far[best]! ? i : best), 0);
  const out: P[] = [];
  for (const h of [ring.slice(0, k + 1), ring.slice(k)]) for (let a = 0; a < h.length - 1; a += 400) out.push(...simplify(h.slice(a, a + 401), tol).slice(0, -1));
  return [...out, ring.at(-1)!];
}

/**
 * The sea as rings within a map of w x h, from its coastlines (land on their left): each stretch of coast in it, closed
 * clockwise along the edge to the next one. Whole islands stay as rings of their own, holes in it.
 */
export function sea(ways: P[][], w: number, h: number): P[][] {
  const ends = new Map(ways.map((c) => [c[0]!.join(), c]));
  const take = (k: string) => {
    const c = ends.get(k);
    ends.delete(k);
    return c;
  };
  const lines: P[][] = [];
  while (ends.size) {
    const lasts = new Set([...ends.values()].map((c) => c.at(-1)!.join()));
    let line = take([...ends.keys()].find((k) => !lasts.has(k)) ?? [...ends.keys()][0]!)!;
    while (!same(line[0]!, line.at(-1)!)) {
      const next = take(line.at(-1)!.join());
      if (!next) break;
      line = [...line, ...next.slice(1)];
    }
    lines.push(line);
  }
  const inside = (p: P) => p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h;
  /** Where the step from p to q crosses the edge, in order. */
  const crossings = (p: P, q: P): P[] => {
    const at: [number, P][] = [];
    for (const [i, size, other] of [[0, w, h], [1, h, w]] as const)
      for (const v of [0, size]) {
        if ((p[i] - v) * (q[i] - v) >= 0) continue;
        const t = (v - p[i]) / (q[i] - p[i]);
        const c: P = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        c[i] = v;
        if (c[1 - i]! >= -1e-6 && c[1 - i]! <= other + 1e-6) at.push([t, c]);
      }
    return at.sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  };
  const rings: P[][] = [];
  const runs: P[][] = [];
  for (let line of lines) {
    const round = same(line[0]!, line.at(-1)!);
    const out = line.findIndex((p) => !inside(p));
    if (out < 0) {
      if (round) rings.push(line);
      continue;
    }
    // A ring starts outside, so that no stretch is cut in two.
    if (round) line = [...line.slice(out), ...line.slice(1, out + 1)];
    let run: P[] | null = null;
    for (let i = 1; i < line.length; i++) {
      for (const c of crossings(line[i - 1]!, line[i]!)) {
        if (run) runs.push([...run, c]);
        run = run ? null : [c];
      }
      if (run && inside(line[i]!)) run.push(line[i]!);
    }
  }
  // A place on the edge as its way round clockwise from the top left corner.
  const around = (p: P) => (p[1] === 0 ? p[0] : p[0] === w ? w + p[1] : p[1] === h ? 2 * w + h - p[0] : 2 * w + 2 * h - p[1]);
  const whole = 2 * w + 2 * h;
  const corners: P[] = [[0, 0], [w, 0], [w, h], [0, h]];
  for (let ring = runs.pop(); ring; ring = runs.pop()) {
    for (;;) {
      const here = around(ring.at(-1)!);
      const ahead = (p: P) => (((around(p) - here) % whole) + whole) % whole;
      const next: P[] = [...runs, ring].reduce((a, b) => (ahead(b[0]!) < ahead(a[0]!) ? b : a));
      ring.push(...corners.filter((c) => ahead(c) < ahead(next[0]!)).sort((a, b) => ahead(a) - ahead(b)));
      if (next === ring) break;
      ring.push(...next);
      runs.splice(runs.indexOf(next), 1);
    }
    rings.push([...ring, ring[0]!]);
  }
  return rings;
}

/** An SVG path in whole map units, or '' for one that comes to nothing. */
function path(pts: P[], close = false): string {
  const r = pts.map(([x, y]): P => [Math.round(x), Math.round(y)]);
  const steps = r.slice(1).map((b, i): P => [b[0] - r[i]![0], b[1] - r[i]![1]]);
  if (close) steps.pop();
  const moves = steps.filter(([x, y]) => x || y);
  return moves.length ? `M${r[0]![0]} ${r[0]![1]}l${moves.map(([x, y]) => `${x} ${y}`).join(' ')}${close ? 'z' : ''}` : '';
}

/** The land as aerialWorker.ts paints it, from the map's elements; `points` is the stage's road from `start`. */
export function landOf(points: { x: number; z: number }[], start: LatLon, elements: OsmElement[]) {
  const { cx, cz, size } = reach(points);
  const k = MAP_UNITS / size;
  const f = frame(start);
  const to = (ll: LatLon): P => {
    const [e, n] = f.m(ll);
    return [(cx + e) * k + WEST * MAP_UNITS, (cz - n) * k + H / 2];
  };
  const out = { open: '', field: '', bog: '', water: '', stream: '', rail: '' };
  const roads = new Map<number, string>();
  const houses = new Set<string>();
  const crops: number[] = [];
  const line = (g: LatLon[] | undefined) => (g ?? []).map(to);
  const drawn = (rings: P[][]) => rings.filter((r) => shoelace(r) > 60).map((r) => path(simplifyRing(r, 1.5), true)).filter(Boolean);
  out.water += drawn(sea(elements.filter((e) => e.type === 'way' && e.tags?.natural === 'coastline').map((e) => line(e.geometry)), W, H)).join('');
  for (const e of elements) {
    if (e.center) {
      // One mark per 6 units: a village is a cluster, not every shed.
      const [x, y] = to(e.center);
      if (x > 0 && x < W && y > 0 && y < H) houses.add(`M${Math.round(x / 6) * 6} ${Math.round(y / 6) * 6}h0`);
      continue;
    }
    const t = e.tags ?? {};
    const a = area(t);
    if (a) {
      const rings = (...roles: string[]) => joinRings((e.members ?? []).filter((m) => roles.includes(m.role) && m.geometry?.length).map((m) => line(m.geometry)));
      const outer = drawn((e.type === 'way' ? [line(e.geometry)] : rings('outer', '')).filter(closed).map(clip));
      if (!outer.length) continue;
      const all = [...outer, ...drawn(rings('inner').map(clip))];
      out[a] += all.join('');
      // What grows on a field goes by its number on the map, as on the game stages' maps.
      if (a === 'field') crops.push(...all.map(() => e.id % 9973));
      continue;
    }
    const pts = line(e.geometry);
    if (e.type !== 'way' || pts.length < 2) continue;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    if (Math.max(...xs) <= 0 || Math.min(...xs) >= W || Math.max(...ys) <= 0 || Math.min(...ys) >= H) continue;
    const d = path(simplify(pts, 1.2));
    const road = ROADS[(t.highway ?? '').replace('_link', '')];
    if (road) roads.set(road, (roads.get(road) ?? '') + d);
    else if ((t.waterway === 'river' || t.waterway === 'stream') && !t.tunnel) out.stream += d;
    else if (t.railway === 'rail') out.rail += d;
  }
  return { w: W, h: H, length: Math.round(size), ...out, crops, roads: [...roads].sort((a, b) => a[0] - b[0]), house: [...houses].join('') };
}

/** What landOf needs of the map around the stage, and no more: the area is up to 40 by 23 km. (`out tags geom` would leave out the relations' members, and so the large lakes.) */
function query(points: { x: number; z: number }[], start: LatLon): string {
  const { cx, cz, size } = reach(points);
  const f = frame(start);
  const [a, b] = [f.ll(-cx - WEST * size, cz - UP * size), f.ll(-cx + EAST * size, cz + UP * size)];
  const far = size > FAR;
  const roads = Object.keys(ROADS).filter((r) => !far || ROADS[r]! >= 4);
  return `[out:json][timeout:90][bbox:${[a.lat, a.lon, b.lat, b.lon].map((v) => v.toFixed(5)).join(',')}];
    (wr["natural"~"^(water|wetland|${OPEN_NATURAL.join('|')})$"];wr["landuse"~"^(farmland|farmyard|${OPEN_LANDUSE.join('|')})$"];wr["waterway"="riverbank"];
    way["natural"="coastline"];way["highway"~"^(${roads.join('|')})(_link)?$"];way["waterway"~"^(river${far ? '' : '|stream'})$"];way["railway"="rail"];);out geom qt;
    way["building"];out ids center qt;`;
}

/** The own stages loaded on this page, by the name their map goes by. */
const loaded = new Map<string, { points: { x: number; z: number }[]; start: LatLon }>();
export const ownMapName = (id: string) => `egen ${id}`;

/** Places an own stage's map among the game's (STAGE_MAPS), so that its page shows it as theirs. */
export function placeOwnMap(id: string, points: { x: number; z: number }[], start: LatLon) {
  const { cx, cz, size } = reach(points);
  const name = ownMapName(id);
  loaded.set(name, { points, start });
  STAGE_MAPS[name] = [-cx - WEST * size, -cz - UP * size, (WEST + EAST) * size, 2 * UP * size, start.lat, start.lon, 1, 0];
}

/** The lands fetched are kept in the browser, the latest KEEP: a stage never changes, and Overpass is often busy. */
const CACHE = 'own-land-1';
const KEEP = 20;

/** The file with the land around an own stage loaded on this page: from the browser, else from Overpass, tried again while it is busy. */
export async function ownLandUrl(name: string): Promise<string> {
  const { points, start } = loaded.get(name)!;
  const cache = await globalThis.caches?.open(CACHE).catch(() => undefined);
  const key = `/${CACHE}/${encodeURIComponent(name)}`;
  const kept = await cache?.match(key).catch(() => undefined);
  if (kept) return URL.createObjectURL(await kept.blob());
  for (let attempt = 0; ; attempt++) {
    try {
      const { elements } = await overpass(query(points, start));
      const land = new Blob([JSON.stringify(landOf(points, start, elements as OsmElement[]))], { type: 'application/json' });
      try {
        await cache?.put(key, new Response(land));
        for (const old of ((await cache?.keys()) ?? []).slice(0, -KEEP)) await cache!.delete(old);
      } catch {
        // Full or blocked storage: fetched again next time.
      }
      return URL.createObjectURL(land);
    } catch (e) {
      if (!(e instanceof Busy) || attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 5000 * 2 ** attempt));
    }
  }
}
