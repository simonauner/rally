/** The lakes' water as triangles, with the treeline each point of it mirrors; landmarks.ts draws it (computed apart, see landscape.ts). */

import * as THREE from 'three';
import { STAGE_CORRIDOR, type Stage } from '../physics/stage';
import { TREE_TOP } from '../physics/world';

/**
 * A lake's treeline, per point of its water: as high as the trees behind it stand seen from there, looking away from
 * the road, averaged over the view; low across open water or an open shore. Those are the corridor's trees and the
 * forest beyond the corridor of other parts of the road (render/stage.ts), which grows none on a lake's own side: as
 * tall as the laser data's tallest trees, most a little lower, or this tall (m) without data, out to EDGE_FOREST m from
 * the road.
 */
const SHORE_TREES = 10;
const EDGE_FOREST = 240;
const LOW_TREELINE = 0.03;
/**
 * How far a lake's water sees trees (m), in how many directions across its view it looks for them, how far to either
 * side (rad), and from how far back along the road (m) it is seen: by a driver looking ahead and out over it.
 */
const SHORE_SIGHT = 300;
const SHORE_VIEWS = 6;
const SHORE_SPREAD = 0.6;
const SHORE_SEEN_FROM = 30;
/** How far out from the road the lake band's columns lie (m) beyond its near edge: denser near, where trees are. */
const LAKE_COLUMNS = [STAGE_CORRIDOR + 10, 80, 110, 150, 200, 270, 400];
/** How far out from the road a lake's water reaches (m): to the edge of the outer terrain (render/stage.ts). */
const LAKE_REACH = 1600;
/** How long a map lake's triangles are at most (m) where they lie within LAKE_FINE_NEAR m of the road. */
const LAKE_FINE = 40;
const LAKE_FINE_NEAR = 600;

/**
 * A triangle of the points in `v` (x, y, z each) wound to face up: where a strip of water folds over itself inside a
 * tight bend, a back face would light black.
 */
export const facingUp = (v: number[], [a, b, c]: [number, number, number]): [number, number, number] =>
  (v[3 * b + 2]! - v[3 * a + 2]!) * (v[3 * c]! - v[3 * a]!) > (v[3 * b]! - v[3 * a]!) * (v[3 * c + 2]! - v[3 * a + 2]!) ? [a, b, c] : [a, c, b];

/** The water of the lakes along the stage where `keep` says the ground is built. */
export function makeLakes(stage: Stage, keep: (s: number) => boolean): THREE.BufferGeometry[] {
  const hwAt = (s: number) => stage.widths[Math.min(stage.xs.length - 1, Math.max(0, Math.round(s)))]! / 2;
  const beside = (s: number, off: number) => {
    const p = stage.poseAt(s);
    return { x: p.x + Math.cos(p.heading) * off, z: p.z - Math.sin(p.heading) * off, heading: p.heading };
  };

  /**
   * The trees round water at `level` within the box, as tops (x, z, height of the top above the water): the corridor's
   * trunks, and the forest beyond the corridor on a 10 m grid where it grows thick. Gives the tree line seen across the
   * water from a point on it: from (x, z), the way a driver sees it from (vx, vz) and SHORE_SPREAD to either side, the
   * highest tree in each direction, averaged over the view. Only trees across the water count, further out from the
   * road (along (nx, nz) from (rx, rz)) than the point itself: not those on the near shore or across the road.
   */
  const shoreView = (minX: number, maxX: number, minZ: number, maxZ: number, level: number) => {
    const tops: [number, number, number][] = [];
    for (const t of stage.trunks)
      if (!t.hidden && t.top === undefined && t.x > minX && t.x < maxX && t.z > minZ && t.z < maxZ) tops.push([t.x, t.z, t.y + TREE_TOP * (t.tall ?? t.scale) - level]);
    for (let x = minX; x < maxX; x += 10)
      for (let z = minZ; z < maxZ; z += 10) {
        const hit = stage.roadAt(x, z, EDGE_FOREST);
        if (hit.d < STAGE_CORRIDOR || hit.d > EDGE_FOREST) continue;
        const k = Math.min(stage.xs.length - 1, Math.max(0, Math.round(hit.s)));
        const { edge, area } = stage.outerHeight(x, z, k, hit.d);
        if (area || !stage.wooded(edge.s, edge.side, hit.d - STAGE_CORRIDOR) || stage.clearAt(x, z) || (stage.lakeAt(x, z) && stage.waterAt(x, z) !== null) || stage.forestAt(x, z, k, hit.d) < 0.35) continue;
        tops.push([x, z, stage.sceneryHeightAt(x, z) - level + 0.85 * (stage.treeHeightAt(x, z, k) ?? SHORE_TREES)]);
      }
    return (x: number, z: number, vx: number, vz: number, rx: number, rz: number, nx: number, nz: number) => {
      const out = (x - rx) * nx + (z - rz) * nz;
      const len = Math.hypot(x - vx, z - vz);
      const [ax, az] = [(x - vx) / len, (z - vz) / len];
      const views = new Array<number>(SHORE_VIEWS).fill(0);
      for (const [tx, tz, top] of tops) {
        const [dx, dz] = [tx - x, tz - z];
        const d = Math.hypot(dx, dz);
        const ahead = dx * ax + dz * az;
        if (d < 1 || d > SHORE_SIGHT || ahead < d * Math.cos(SHORE_SPREAD) || (tx - rx) * nx + (tz - rz) * nz < out + 5) continue;
        const view = Math.min(SHORE_VIEWS - 1, Math.floor(((Math.atan2(dx * az - dz * ax, ahead) / SHORE_SPREAD + 1) / 2) * SHORE_VIEWS));
        views[view] = Math.max(views[view]!, top / d);
      }
      return Math.min(0.3, Math.max(LOW_TREELINE, views.reduce((a, b) => a + b, 0) / SHORE_VIEWS));
    };
  };
  const lakes: THREE.BufferGeometry[] = [];
  // Map lakes: the water inside the shoreline at the lake's level, the bed dug below it (physics/stage.ts). Near the
  // road the triangles are split to LAKE_FINE m so the tree line mirrored in the water follows the shore.
  for (const lake of stage.lakes ?? []) {
    const ring = lake.rings[0]!;
    const reach = (x: number, z: number) => {
      const { s, d, side } = stage.project(x, z, LAKE_FINE_NEAR);
      return { s, d, side };
    };
    if (!ring.some((p, i) => i % 2 === 0 && (({ s, d }) => d < LAKE_FINE_NEAR && keep(s))(reach(p.x, p.z)))) continue;
    const flat = (r: { x: number; z: number }[]) => r.slice(0, -1).map((p) => new THREE.Vector2(p.x, p.z));
    const contour = flat(ring);
    const holes = lake.rings.slice(1).map(flat);
    const pts = [contour, ...holes].flat().map((p) => [p.x, p.y] as [number, number]);
    const halves = new Map<number, number>();
    const half = (a: number, b: number) => {
      const key = Math.min(a, b) * 1e7 + Math.max(a, b);
      let m = halves.get(key);
      if (m === undefined) halves.set(key, (m = pts.push([(pts[a]![0] + pts[b]![0]) / 2, (pts[a]![1] + pts[b]![1]) / 2]) - 1));
      return m;
    };
    const tris: number[] = [];
    const split = (a: number, b: number, c: number) => {
      const len = (i: number, j: number) => Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1]);
      const [ab, bc, ca] = [len(a, b), len(b, c), len(c, a)];
      const top = Math.max(ab, bc, ca);
      if (top <= LAKE_FINE || reach((pts[a]![0] + pts[b]![0] + pts[c]![0]) / 3, (pts[a]![1] + pts[b]![1] + pts[c]![1]) / 3).d >= LAKE_FINE_NEAR) return void tris.push(a, b, c);
      if (top === ab) [split(a, half(a, b), c), split(half(a, b), b, c)];
      else if (top === bc) [split(a, b, half(b, c)), split(a, half(b, c), c)];
      else [split(a, b, half(c, a)), split(half(c, a), b, c)];
    };
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, holes)) split(a!, b!, c!);
    // The tree line where the water is near the road; out beyond, the lowest.
    const near = pts.map(([x, z]) => reach(x, z));
    const seenPts = pts.filter((_, i) => near[i]!.d < LAKE_FINE_NEAR);
    const view = seenPts.length
      ? shoreView(
          Math.min(...seenPts.map((p) => p[0])) - SHORE_SIGHT,
          Math.max(...seenPts.map((p) => p[0])) + SHORE_SIGHT,
          Math.min(...seenPts.map((p) => p[1])) - SHORE_SIGHT,
          Math.max(...seenPts.map((p) => p[1])) + SHORE_SIGHT,
          lake.y,
        )
      : null;
    const v: number[] = [];
    const lines: number[] = [];
    pts.forEach(([x, z], i) => {
      v.push(x, lake.y, z);
      const hit = near[i]!;
      if (!view || hit.d >= LAKE_FINE_NEAR) return void lines.push(LOW_TREELINE);
      const road = stage.poseAt(hit.s);
      const seen = stage.poseAt(Math.max(0, hit.s - SHORE_SEEN_FROM));
      const [rx, rz] = [Math.cos(road.heading) * hit.side, -Math.sin(road.heading) * hit.side];
      lines.push(view(x, z, seen.x, seen.z, road.x, road.z, rx, rz));
    });
    const idx: number[] = [];
    for (let i = 0; i < tris.length; i += 3) idx.push(...facingUp(v, [tris[i]!, tris[i + 1]!, tris[i + 2]!]));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('treeline', new THREE.Float32BufferAttribute(lines, 1));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    lakes.push(geo);
  }

  // Lakes along the road where there are no map lakes (an own stage): a band of water along the road out to the
  // horizon, as far as the lake bed is dug (the outer terrain); the terrain above the water hides the edge.
  for (const lm of stage.lakes ? [] : stage.landmarks) {
    if (lm.kind !== 'lake') continue;
    // At the lake's level by the road, rising to its real surface beyond the corridor.
    const y = stage.lakeLevel.get(lm)!;
    const out = Math.max(y, stage.lakeSurface.get(lm)! + 0.05);
    const ends = [lm.from, lm.to].map((s) => beside(s, lm.side * 150));
    const treelineAt = shoreView(
      Math.min(...ends.map((p) => p.x)) - 2 * SHORE_SIGHT,
      Math.max(...ends.map((p) => p.x)) + 2 * SHORE_SIGHT,
      Math.min(...ends.map((p) => p.z)) - 2 * SHORE_SIGHT,
      Math.max(...ends.map((p) => p.z)) + 2 * SHORE_SIGHT,
      out,
    );
    const v: number[] = [];
    const lines: number[] = [];
    const idx: number[] = [];
    const row = LAKE_COLUMNS.length + 2;
    for (let s = lm.from; s <= lm.to + 0.1; s += 4) {
      if (!keep(s)) continue;
      const seen = stage.poseAt(Math.max(0, s - SHORE_SEEN_FROM));
      const road = stage.poseAt(s);
      const [nx, nz] = [Math.cos(road.heading) * lm.side, -Math.sin(road.heading) * lm.side];
      // A lake beyond the corridor from its shore, at its real surface.
      for (const [off, h] of [lm.shore ? [lm.shore, out] : [hwAt(s) + 5, y], ...LAKE_COLUMNS.map((c) => [c, out]), [LAKE_REACH, out]] as const) {
        const p = beside(s, lm.side * off);
        v.push(p.x, h, p.z);
        lines.push(treelineAt(p.x, p.z, seen.x, seen.z, road.x, road.z, nx, nz));
      }
      const n = v.length / 3;
      // Between this row and the last, a quad per column: last row's a, b and this row's c, d.
      if (n >= 2 * row && keep(s - 4))
        for (let col = 0; col < row - 1; col++) {
          const [a, b, c, d] = [n - 2 * row + col, n - 2 * row + col + 1, n - row + col, n - row + col + 1];
          idx.push(a, c, b, b, c, d);
        }
    }
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('treeline', new THREE.Float32BufferAttribute(lines, 1));
    // On the inside of a bend the band's outer edge folds back over itself, and the folded triangles would show their
    // back face, which lights black. Wound to face up, the folds are just more water at the same level.
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
      if ((v[b + 2]! - v[a + 2]!) * (v[c]! - v[a]!) - (v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
    }
    geo.setIndex(idx);
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    lakes.push(geo);
  }
  return lakes;
}
