/**
 * The parts of a stage's landscape that take most of its loading time, computed as plain numbers: the ground by the
 * road, the ground and forest beyond it and the lakes (lakes.ts). stage.ts and landmarks.ts draw them. Only the
 * plain `three` here, no materials or DOM, so landscapeWorker.ts can build them beside the menus.
 */

import * as THREE from 'three';
import { DECK_EDGE, isMeadow, STAGE_CORRIDOR, standHeight, STREAM_STRAIGHT, type Landmark, type Stage, type Stream } from '../physics/stage';
import { rng } from '../physics/rng';
import { smooth } from '../physics/world';
import { bankExposure } from './bankExposure';
import { FAR_FROM, type FarLand } from './farLandData';
import { makeLakes } from './lakes';
import type { Landscape, RingData } from './landscapeData';
import { forestStand } from './standAt';
import { COLORS, TILE, TONES, waterColor } from './terrain';
import type { TreeKind } from './trees';

/** Beside a summer road: dry grass on gravelly earth, out to the ditch's far lip. */
export const VERGE = 0x8a8562;
const FOREST = 0x6f7d4c;
/** Fields in late summer, straw under the meadows' tall grass, mown grass on farm plots, bog sedge and clear-cut slash. */
export const AREA: Record<string, number> = { field: 0xaaa65c, meadow: 0xab9660, farm: 0x86a04e, bog: 0xa09a64, clearcut: 0x8b7a52 };
/** Autumn: stubble fields, withered meadows, yellowed grass on the farm plots, rust-brown bog and slash. */
export const AUTUMN_AREA: Record<string, number> = { field: 0xb9a46a, meadow: 0xa48a62, farm: 0xa49a4e, bog: 0xa9804c, clearcut: 0x8a6a46 };
/** Withered grass and fallen leaves on the forest floor and the verge in autumn. */
const AUTUMN_FOREST = 0x8c7c44;
/**
 * The forest floor in summer (floorColor): moss and needle litter under spruces, heather and pale lichen under pines,
 * grass under birches, and the patches of blueberry and fern that grow in clumps (buildUnderbrush).
 */
export const FLOOR = { moss: 0x5f7648, litter: 0x836f51, heather: 0x6e5c45, lichen: 0xa9ab84, grass: 0x809856, blueberry: 0x506e3b, fern: 0x628b46 };
/** In autumn the blueberry reddens, the grass and ferns wither. */
export const AUTUMN_FLOOR: typeof FLOOR = { moss: 0x66733e, litter: 0x86703f, heather: 0x7a6247, lichen: 0xa6a27e, grass: 0x9a8648, blueberry: 0x8e5a36, fern: 0xa0783a };
export const AUTUMN_VERGE = 0x7a5d38;
/** The bare ground under a bridge's deck. */
const CUTTING = 0x5e5547;
/** Birch, aspen and rowan crowns in autumn: mostly yellow, some orange and red, a few still green-yellow. */
export const AUTUMN_LEAVES = [0xe3b93a, 0xe3b93a, 0xd9a12c, 0xd9a12c, 0xcf7a2a, 0xb9482a, 0xa7a742];
/** Birch and aspen crowns in summer, lighter than the spruces. */
const SUMMER_LEAVES = [0x89a958, 0x659250, 0x94ac62, 0x759f54, 0x618b53];
/** Share of the trees that are deciduous on autumn stages without forest data; the rest stay spruces. */
export const DECIDUOUS = 0.45;
/** Snow-covered forest floor on winter stages. */
const WINTER_FOREST = 0xf2f5f7;
export const BANK_SHADE = 0xd4d8e6;
const STEP = 0.75;
/** The corridor's grid is visited in blocks of this many cells a side, and only the blocks near the road. */
const BLOCK = 32;
/** The corridor's ground is one mesh per tile of this many blocks a side (192 m), so the ones out of sight are culled. */
const TILE_BLOCKS = 8;
/** The coarse scenery terrain beyond the corridor reaches this far from the road, about where the day fog is thick. */
export const RING = 400;
export const RING_STEP = 10;
/** Graphics-only forest beyond the corridor reaches this far from the road, thinning out beyond 150 m. */
export const EDGE_FOREST = 240;
/**
 * Candidate trees per ring cell (10 × 10 m), thinned by the forest density: a far cone's crown covers about 16 m², so
 * at full density the crowns cover the cell, as the corridor's trees do (TREE_SPACING in physics/stage.ts).
 */
const EDGE_PER_CELL = 6;
/** The top of an edge-forest cone at scale 1 (m). */
export const EDGE_TOP = 8;
/**
 * On fine ground the road and its ditches are rows across the road (buildFineEdge) every FINE_ROW m along it, out to
 * FINE_BAND m beyond the road's edge; the grid leaves them a hole out to FINE_HOLE m and covers their outer, sunken
 * edge. The bare earth beside the road ends at the ditch's far lip, at most FINE_LIP m out.
 */
export const FINE_ROW = 0.75;
export const FINE_BAND = 5;
export const FINE_HOLE = 4.5;
export const FINE_LIP = 2.4;
/** On the inside of a hairpin the grid has no hole but lies this far (m) under the fine rows, and shows where they leave a gap. */
const FINE_UNDER = 0.1;
/** How much water stands on the road between its wheel tracks (the `wet` attribute). */
export const ROAD_WATER = 0.55;

/** The key in AREA for an area landmark: meadows get their own colour. */
export function areaKey(lm: Landmark): string {
  return isMeadow(lm) ? 'meadow' : lm.kind;
}

// Bake a little cool occlusion in hollows, warmer exposed mineral soil on
// steep banks. Use the same response on both sides of the fine/grid seam.
export function shadeBank(c: THREE.Color, bank: number, winter: boolean) {
  if (winter) {
    c.r *= 1 + 0.13 * bank;
    c.g *= 1 + 0.09 * bank;
    c.b *= 1 + 0.045 * bank;
  } else {
    c.r *= 1 + 0.16 * bank;
    c.g *= 1 - 0.055 * Math.abs(bank);
    c.b *= 1 + 0.13 * bank;
  }
}

/** The forest floor's colour at (x, z), s m along the road (the corridor's, the fine edge's and the ring's ground). */
export type FloorColor = (x: number, z: number, s: number, out: THREE.Color) => THREE.Color;

/**
 * What the forest floor is made of at (x, z), s m along the road: the trees' shares above it from the forest data,
 * and how far (0–1) it lies in a patch of clumps or of open ground, in patches of a few to fifteen metres.
 */
export function floorAt(stage: Stage, x: number, z: number, s: number) {
  const stand = forestStand(stage, x, z, s);
  const birch = stand?.birch ?? stage.broadleafAt(x, z, s) ?? (stage.def.autumn ? DECIDUOUS : 0);
  const pine = Math.min(1 - birch, stand?.pine ?? stage.pineAt(x, z, s) ?? 0);
  const g =
    0.65 * Math.sin(x * 0.15 + Math.sin(z * 0.11) * 2) * Math.sin(z * 0.17 + Math.sin(x * 0.13) * 2) +
    0.35 * Math.sin(x * 0.53 + Math.sin(z * 0.41) * 1.5) * Math.sin(z * 0.47 + Math.sin(x * 0.37) * 1.5);
  return { birch, pine, spruce: 1 - birch - pine, clump: smooth(0, 0.3, g), open: smooth(-0.1, -0.4, g) };
}

const floorTones = [new THREE.Color(), new THREE.Color()];
/** The floor's colour for `floorAt`: moss or litter under spruces, heather or lichen under pines, grass under birches, and the clumps over them. */
export function floorColor(stage: Stage, f: ReturnType<typeof floorAt>, out: THREE.Color): THREE.Color {
  const P = stage.def.autumn ? AUTUMN_FLOOR : FLOOR;
  const [a, b] = floorTones as [THREE.Color, THREE.Color];
  out.setRGB(0, 0, 0);
  const add = (from: number, to: number, t: number, clump: number, share: number) => {
    a.setHex(from).lerp(b.setHex(to), t).lerp(b.setHex(clump), f.clump);
    out.r += a.r * share;
    out.g += a.g * share;
    out.b += a.b * share;
  };
  add(P.moss, P.litter, f.open, P.blueberry, f.spruce);
  add(P.heather, P.lichen, f.open, P.blueberry, f.pine);
  add(P.grass, P.grass, 0, P.fern, f.birch);
  return out;
}

/** The colour of the ground under the forest far away, where its make-up doesn't show. */
export const forestColor = (stage: Stage) => (stage.def.winter ? WINTER_FOREST : stage.def.autumn ? AUTUMN_FOREST : FOREST);

export const floorOf = (stage: Stage): FloorColor =>
  stage.def.winter ? (_x, _z, _s, out) => out.setHex(WINTER_FOREST) : (x, z, s, out) => floorColor(stage, floorAt(stage, x, z, s), out);

/** Which tree stands at (x, z), at s along the road, for a random number `u` in 0–1: as the forest data's shares. */
export function treeKind(stage: Stage, x: number, z: number, s: number, u: number, stand: ReturnType<typeof forestStand>): TreeKind {
  const birch = stand?.birch ?? stage.broadleafAt(x, z, s) ?? (stage.def.autumn ? DECIDUOUS : 0);
  return u < birch ? 'birch' : u < birch + (stand?.pine ?? stage.pineAt(x, z, s) ?? 0) ? 'pine' : 'spruce';
}

/** The birches' and aspens' crown colours with leaves on. */
export function leafColors(stage: Stage): number[] {
  return stage.def.autumn ? AUTUMN_LEAVES : SUMMER_LEAVES;
}

/** A fixed random number in 0–1 per grid point (i, j), the same in each tile that has the point. */
export function cellNoise(i: number, j: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** The road's curvature over 6 m (1/m), positive to the left: the corner's centre lies 1 / curvature m to that side. */
export function curveAt(stage: Stage, s: number): number {
  const turn = stage.poseAt(Math.min(stage.xs.length - 1, s + 3)).heading - stage.poseAt(Math.max(0, s - 3)).heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn)) / 6;
}

/** Gravel drawn on the grid, where the ground isn't fine (the test track), has a grain of its own (`gravel`, 1 on it). */
export const hasCoarseGravel = (stage: Stage) => !stage.def.winter && stage.surfaces.some((surface, s) => surface === 'gravel' && !stage.onFineGround(s));

/** The road's extent, and the corridor's grid over it: its corner (x0, z0) and its cells of STEP m. */
export function stageGrid(stage: Stage) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < stage.xs.length; i++) {
    minX = Math.min(minX, stage.xs[i]!);
    maxX = Math.max(maxX, stage.xs[i]!);
    minZ = Math.min(minZ, stage.zs[i]!);
    maxZ = Math.max(maxZ, stage.zs[i]!);
  }
  const x0 = minX - STAGE_CORRIDOR;
  const z0 = minZ - STAGE_CORRIDOR;
  const nx = Math.ceil((maxX + STAGE_CORRIDOR - x0) / STEP);
  const nz = Math.ceil((maxZ + STAGE_CORRIDOR - z0) / STEP);
  return { minX, maxX, minZ, maxZ, x0, z0, nx, nz };
}

/** The coarse grid of RING_STEP m round the corridor's, `ring` m wider on each side; with far land it ends where that takes over. */
export function ringGrid(stage: Stage, far: boolean) {
  const { x0, z0, nx, nz } = stageGrid(stage);
  const ring = far ? FAR_FROM : RING;
  return { ring, x0: x0 - ring, z0: z0 - ring, nx: Math.ceil((nx * STEP + 2 * ring) / RING_STEP), nz: Math.ceil((nz * STEP + 2 * ring) / RING_STEP) };
}

/**
 * The corridor's ground in tiles, yielding how far it has come (0–1) between them. `parts`: only near those stretches,
 * and where `keep` says so (buildStage in stage.ts).
 */
export function* makeGround(stage: Stage, keep: (s: number) => boolean, parts?: [number, number][]): Generator<number, THREE.BufferGeometry[]> {
  const ground: THREE.BufferGeometry[] = [];
  const exposureAt = bankExposure(stage);
  const { x0, z0, nx, nz } = stageGrid(stage);
  // Only the cells in blocks near the road are visited: within reach of a road sample (every 5 m). A grid over the
  // whole extent of a long stage would be hundreds of megabytes. Crossing roads beyond it are drawn on the ring.
  const nbx = Math.floor(nx / BLOCK) + 1;
  const nbz = Math.floor(nz / BLOCK) + 1;
  const near = new Uint8Array(nbx * nbz);
  const reach = Math.ceil((STAGE_CORRIDOR + 5) / STEP);
  const mark = (x: number, z: number) => {
    const ci = Math.round((x - x0) / STEP);
    const cj = Math.round((z - z0) / STEP);
    const bi0 = Math.max(0, Math.floor((ci - reach) / BLOCK));
    const bi1 = Math.min(nbx - 1, Math.floor((ci + reach) / BLOCK));
    for (let bj = Math.max(0, Math.floor((cj - reach) / BLOCK)); bj <= Math.min(nbz - 1, Math.floor((cj + reach) / BLOCK)); bj++) near.fill(1, bj * nbx + bi0, bj * nbx + bi1 + 1);
  };
  for (const [a, b] of parts ?? [[0, stage.xs.length - 1]]) {
    for (let k = Math.max(0, Math.floor(a)); k <= Math.min(stage.xs.length - 1, b); k += 5) mark(stage.xs[k]!, stage.zs[k]!);
  }

  const c = new THREE.Color();
  const road = new THREE.Color();
  const side = new THREE.Color();
  const floor = floorOf(stage);
  const areaColors = stage.def.autumn ? AUTUMN_AREA : AREA;
  const coarseGravel = hasCoarseGravel(stage);
  // One mesh per tile, from its own T × T quads plus a ring of one quad around them, so the normals along its edges
  // are the same as in the neighbouring tile's.
  const T = BLOCK * TILE_BLOCKS;
  const W = T + 3;
  const ntx = Math.ceil(nbx / TILE_BLOCKS);
  const tiles = new Set<number>();
  near.forEach((n, v) => n && tiles.add(Math.floor(Math.floor(v / nbx) / TILE_BLOCKS) * ntx + Math.floor((v % nbx) / TILE_BLOCKS)));
  const index = new Int32Array(W * W);
  // The inner side (1 left, -1 right) around a hairpin tighter than the fine rows' band, where they can't cover it all.
  const pinched = new Int8Array(stage.xs.length);
  for (let k = 0; k < pinched.length; k++) {
    const curve = curveAt(stage, k);
    if (Math.abs(curve) * (stage.widths[k]! / 2 + FINE_BAND) > 1) pinched.fill(Math.sign(curve), Math.max(0, k - 10), k + 11);
  }
  let done = 0;
  for (const tile of tiles) {
    yield done++ / tiles.size;
    const i0 = (tile % ntx) * T - 1;
    const j0 = Math.floor(tile / ntx) * T - 1;
    index.fill(-1);
    const positions: number[] = [];
    const colors: number[] = [];
    const wet: number[] = [];
    /** Per vertex, how much of it is the road's gravel (gravelDetail). */
    const gravel: number[] = [];
    // Per vertex, whether it lies in the hole left for the fine rows.
    const inHole: boolean[] = [];
    for (let lj = 0; lj < W; lj++) {
      const j = j0 + lj;
      if (j < 0 || j > nz) continue;
      for (let li = 0; li < W; li++) {
        const i = i0 + li;
        if (i < 0 || i > nx || !near[Math.floor(j / BLOCK) * nbx + Math.floor(i / BLOCK)]) continue;
        const x = x0 + i * STEP;
        const z = z0 + j * STEP;
        const hit = stage.project(x, z, STAGE_CORRIDOR);
        if (hit.d > STAGE_CORRIDOR || !keep(hit.s)) continue;
        const fine = stage.onFineGround(hit.s);
        // Beside a bridge's deck the rows leave the ground to the grid, and near its ends the two overlap.
        const span = stage.underBridge(x, z, 2 * FINE_ROW);
        // Not behind the start or past the end, where the nearest point is the end itself and no row reaches.
        const hole = fine && !(span && stage.underBridge(x, z)) && hit.d < hit.width / 2 + stage.landingWidth(hit.s, hit.side) + FINE_HOLE && hit.s > FINE_ROW && hit.s < stage.xs.length - 1 - FINE_ROW;
        const onDeck = hit.d <= hit.width / 2 + DECK_EDGE;
        // Not the paved roads, drawn on top (buildPavedWays): the ground and the stage's edge run on under them.
        const { d, width, surface, s, side: lr } = stage.withWays(hit, x, z, false);
        const hw = width / 2;
        const area = stage.def.winter ? null : stage.areaAt(s, lr);
        road.setHex(COLORS[surface]!);
        const bare = fine && !stage.def.winter ? smooth(hw + FINE_LIP + 0.2, hw + FINE_LIP + 0.5, d) : smooth(hw + 2, hw + 6, d);
        side.setHex(stage.def.winter ? COLORS.snowbank! : surface === 'snow' ? COLORS.snow! : stage.def.autumn ? AUTUMN_VERGE : VERGE).lerp(floor(x, z, s, c), bare);
        if (area && area.lm.kind !== 'lake') side.lerp(c.setHex(areaColors[areaKey(area.lm)]!), area.t * smooth(hw + 3, hw + 7, d));
        c.copy(road).lerp(side, smooth(hw - 0.2, hw + 0.4, d)).multiplyScalar(0.93 + cellNoise(i, j) * 0.14);
        // The inside of the snowbank facing the road lies in blue shadow, as in low winter sunlight.
        if (stage.def.winter) c.lerp(side.setHex(BANK_SHADE), 0.9 * smooth(hw + 0.1, hw + 0.7, d) * (1 - smooth(hw + 1.3, hw + 1.9, d)));
        // Under a bridge the ground drops to the cutting or stream the deck spans (render/landmarks.ts draws the deck).
        const gap = onDeck ? stage.underBridge(x, z) : null;
        if (gap) c.setHex(CUTTING);
        else if (!hole && d > hw) shadeBank(c, exposureAt(hit), !!stage.def.winter);
        index[lj * W + li] = positions.length / 3;
        const under = hole && (span !== null || pinched[Math.round(hit.s)] === Math.sign(hit.side));
        inHole.push(hole && !under);
        // Past a bridge's end, where the rows have taken over, the grid's last cells dive under them, or they show through.
        const dive = hole && !stage.underBridge(x, z, FINE_ROW) && stage.underBridge(x, z, 4 * FINE_ROW);
        positions.push(x, (gap ? gap.y : stage.heightAt(x, z)) - (dive ? 0.5 : under ? FINE_UNDER : 0), z);
        colors.push(c.r, c.g, c.b);
        // Snow lies only on winter stages, which get water only in thaw.
        wet.push(gap ? 0 : ROAD_WATER * (1 - smooth(hw - 0.2, hw + 0.4, d)));
        if (coarseGravel) gravel.push(surface === 'gravel' ? 1 - smooth(hw - 0.2, hw + 0.4, d) : 0);
      }
    }
    const own: number[] = [];
    const ring: number[] = [];
    for (let lj = 0; lj + 1 < W; lj++) {
      for (let li = 0; li + 1 < W; li++) {
        const a = index[lj * W + li]!;
        const b = index[lj * W + li + 1]!;
        const d = index[(lj + 1) * W + li]!;
        const e = index[(lj + 1) * W + li + 1]!;
        if (a < 0 || b < 0 || d < 0 || e < 0) continue;
        // A quad in the fine rows' hole isn't drawn, but still evens out the normals around it, as the ring does.
        const drawn = li && lj && li <= T && lj <= T && !(inHole[a] && inHole[b] && inHole[d] && inHole[e]);
        (drawn ? own : ring).push(a, d, b, b, d, e);
      }
    }
    if (!own.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
    if (coarseGravel) geo.setAttribute('gravel', new THREE.Float32BufferAttribute(gravel, 1));
    geo.setIndex(own.concat(ring));
    geo.computeVertexNormals();
    geo.setIndex(own);
    geo.computeBoundingSphere();
    ground.push(geo);
  }
  return ground;
}

export const ringSpecies: TreeKind[] = ['spruce', 'pine', 'birch'];

/** The ring (buildRing in stage.ts), its ground and trees. Keep the original precision for crossing road heights, tile bounds and sky shading. */
export function makeRing(stage: Stage, keep: (s: number) => boolean, far: FarLand | null, lap?: (name: string) => void): RingData {
  const { ring, x0, z0, nx, nz } = ringGrid(stage, !!far);
  const floor = floorOf(stage);
  const winter = !!stage.def.winter;
  // Distance to the nearest road sample (every 4 m) per vertex: cheaper than a nearest-point search for each.
  const dist = new Float32Array((nx + 1) * (nz + 1)).fill(Infinity);
  const near = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
  const reach = Math.ceil(ring / RING_STEP);
  for (let k = 0; k < stage.xs.length; k += 4) {
    const ci = Math.round((stage.xs[k]! - x0) / RING_STEP);
    const cj = Math.round((stage.zs[k]! - z0) / RING_STEP);
    for (let j = Math.max(0, cj - reach); j <= Math.min(nz, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(nx, ci + reach); i++) {
        const d = Math.hypot(x0 + i * RING_STEP - stage.xs[k]!, z0 + j * RING_STEP - stage.zs[k]!);
        const v = j * (nx + 1) + i;
        if (d < dist[v]!) {
          dist[v] = d;
          near[v] = k;
        }
      }
    }
  }
  /** Height beyond (or, sunk, inside) the corridor at (x, z), `d` m from road sample k; also the area there, and whether trees grow. */
  const roadEdge = offRoadDistance(stage);
  const bed = roadBed(stage);
  const heightOut = (x: number, z: number, k: number, d: number) => {
    const { y: raw, edge, area: a } = stage.outerHeight(x, z, k, d);
    // The real ground's 20 m grid hands over to the far land's coarser one before it ends.
    const beyond = far ? far.ground(x, z) : NaN;
    const y = Math.min(Number.isNaN(beyond) ? raw : THREE.MathUtils.lerp(raw, beyond, smooth(FAR_FROM - 40, FAR_FROM - 10, d)), bed(x, z));
    return { y, a, wooded: !a && stage.wooded(edge.s, edge.side, d - STAGE_CORRIDOR) && !stage.clearAt(x, z) && roadEdge(x, z) > 3 };
  };
  const index = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
  const positions: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  const area = new THREE.Color();
  const wooded = new Uint8Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const v = j * (nx + 1) + i;
      const d = dist[v]!;
      if (d > ring + RING_STEP || !keep(near[v]!)) continue; // near[v] is a road sample, one per metre
      const x = x0 + i * RING_STEP;
      const z = z0 + j * RING_STEP;
      const { y, a, wooded: w } = heightOut(x, z, near[v]!, d);
      wooded[v] = w ? 1 : 0;
      floor(x, z, near[v]!, c);
      if (!stage.def.winter && a && a.lm.kind !== 'lake') c.lerp(area.setHex((stage.def.autumn ? AUTUMN_AREA : AREA)[areaKey(a.lm)]!), a.t);
      positions.push(x, y, z);
      colors.push(c.r, c.g, c.b);
      index[v] = positions.length / 3 - 1;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const v = j * (nx + 1) + i;
      const q = [v, v + 1, v + nx + 1, v + nx + 2];
      if (q.some((u) => index[u]! < 0) || q.every((u) => dist[u]! <= STAGE_CORRIDOR)) continue;
      const [a, b, d, e] = q.map((u) => index[u]!) as [number, number, number, number];
      idx.push(a, d, b, b, d, e);
    }
  }
  lap?.('ringGround');
  // The forest goes on beyond the corridor: graphics-only cones (no collision, no shadows) on the wooded ring,
  // in tiles so the ones behind the camera are culled.
  const tiles = new Map<string, number[]>();
  const leaves = leafColors(stage);
  const r = rng(71);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const v = j * (nx + 1) + i;
      const q = [v, v + 1, v + nx + 1, v + nx + 2];
      if (dist[v]! > EDGE_FOREST || q.some((u) => index[u]! < 0 || !wooded[u] || dist[u]! < STAGE_CORRIDOR - RING_STEP * 1.5)) continue;
      for (let n = 0; n < EDGE_PER_CELL; n++) {
        const x = x0 + (i + r()) * RING_STEP;
        const z = z0 + (j + r()) * RING_STEP;
        // The nearest of the corners' road samples, so a tree never lands inside another part of the corridor.
        let k = -1;
        let d = Infinity;
        for (const u of q) {
          const dk = Math.hypot(stage.xs[near[u]!]! - x, stage.zs[near[u]!]! - z);
          if (dk < d) [d, k] = [dk, near[u]!];
        }
        const keep = stage.forestAt(x, z, k, d) * (1 - 0.6 * smooth(150, EDGE_FOREST, d));
        if (d < STAGE_CORRIDOR + 0.5 || r() > keep || stage.clearAt(x, z) || roadEdge(x, z) < 2.5) continue;
        const stand = forestStand(stage, x, z, k);
        const kind = treeKind(stage, x, z, k, r(), stand);
        const colors = kind === 'birch' && !winter ? leaves : winter ? TONES.slice(0, 3) : TONES;
        const color = colors[Math.floor(r() * colors.length)]!;
        const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
        let tile = tiles.get(key);
        if (!tile) tiles.set(key, (tile = []));
        // As tall as the laser data's tallest trees where there is data, most a little lower, as along the road.
        const thick = 0.8 + r() * 0.8;
        const h = stage.treeHeightAt(x, z, k);
        const tall = h === null ? thick : Math.max(0.4, (h / EDGE_TOP) * (stand?.heightScale ?? 1) * (0.7 + r() * 0.35));
        const ground = heightOut(x, z, k, d);
        // Not out on a lake: inside a map lake's shoreline, or under the water of one along the road (render/landmarks.ts).
        if (stage.lakes ? stage.lakeAt(x, z) && ground.y < stage.lakeAt(x, z)!.y : ground.a?.lm.kind === 'lake' && ground.y < stage.lakeSurface.get(ground.a.lm)! + 0.3) continue;
        tile.push(x, ground.y - 0.4, z, Math.min(thick, tall), tall * standHeight(x, z), color, ringSpecies.indexOf(kind));
      }
    }
  }
  lap?.('ringTrees');
  return {
    far: !!far, index, positions: new Float64Array(positions), colors: new Float32Array(colors), idx: new Uint32Array(idx),
    trees: Array.from(tiles.values(), (tile) => new Float64Array(tile)),
  };
}

/** The roads on the map and the streams, as lines of points with a width and a colour. */
export const ribbons = (stage: Stage) => [
  ...stage.streams.flatMap((r) => (r.course ? [] : [-1, 1].map((side) => ({ points: streamCourse(stage, r, side), width: 9, color: waterColor(stage), water: 1, way: -1 })))),
  ...stage.courses.map(({ points }) => ({ points, width: 9, color: waterColor(stage), water: 1, way: -1 })),
  ...stage.ways.map(({ points, width, surface }, n) => ({ points, width, color: COLORS[surface]!, water: 0, way: n })),
];

/**
 * How high the coarse ground may lie at (x, z) beside the map's roads: under each road's height (Stage.wayProfile) over its
 * ribbon and a ring cell beyond, so no triangle of the ring pokes through the road, then rising 1:1 as the side of a
 * cutting. Infinity away from them.
 */
function roadBed(stage: Stage): (x: number, z: number) => number {
  const CELL = 40;
  const cells = new Map<string, { x: number; z: number; y: number; flat: number }[]>();
  stage.ways.forEach((w, n) => {
    const ys = stage.wayProfile(n);
    const flat = w.width / 2 + 1.3 + RING_STEP;
    w.points.forEach((p, i) => {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      let list = cells.get(key);
      if (!list) cells.set(key, (list = []));
      list.push({ x: p.x, z: p.z, y: ys[i]! - BED_SINK, flat });
    });
  });
  return (x, z) => {
    let cap = Infinity;
    const [ci, cj] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const p of cells.get(`${i},${j}`) ?? []) cap = Math.min(cap, p.y + Math.max(0, Math.hypot(x - p.x, z - p.z) - p.flat));
      }
    }
    return cap;
  };
}

/** How far (m) the ground beside a map road beyond the corridor lies under the road at most. */
const BED_SINK = 0.2;

/**
 * Where a stream without a real course runs beyond the corridor on one side of the road (1 left, -1 right), as far as
 * the ring reaches: on from its channel, turning a little at a time towards the lowest ground ahead, so it follows its valley.
 */
function streamCourse(stage: Stage, r: Stream, side: number): { x: number; z: number }[] {
  const bend = r.bend[side < 0 ? 0 : 1];
  // Along the channel, `d` m out from the road: n is across the road, (-nz, nx) along it.
  const out = (d: number) => {
    const along = bend * (d - STREAM_STRAIGHT);
    return { x: r.x + r.nx * side * d - r.nz * along, z: r.z + r.nz * side * d + r.nx * along };
  };
  const points = [out(STAGE_CORRIDOR - 5), out(STAGE_CORRIDOR + 3)];
  const ahead = Math.atan2(points[1]!.x - points[0]!.x, points[1]!.z - points[0]!.z);
  let a = ahead;
  for (let n = 0; n < RING / 8; n++) {
    const { x, z } = points[points.length - 1]!;
    let best = Infinity;
    let turn = 0;
    for (const t of [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3]) {
      if (Math.abs(a + t - ahead) > 1.2) continue;
      const y = stage.sceneryHeightAt(x + Math.sin(a + t) * 25, z + Math.cos(a + t) * 25) + Math.abs(t);
      if (y < best) [best, turn] = [y, t];
    }
    a += turn;
    const next = { x: x + Math.sin(a) * 8, z: z + Math.cos(a) * 8 };
    if (stage.project(next.x, next.z).d < STAGE_CORRIDOR) break; // another stretch of the road
    if (stage.sceneryHeightAt(next.x, next.z) - stage.sceneryHeightAt(x, z) > 0.8) break; // its valley ends at a hillside
    points.push(next);
  }
  return points;
}

/** Distance (m) from (x, z) to the edge of the nearest road on the map or stream, by their bounding boxes first. */
function offRoadDistance(stage: Stage): (x: number, z: number) => number {
  const roads = ribbons(stage).map((r) => ({
    ...r,
    box: [Math.min(...r.points.map((p) => p.x)), Math.min(...r.points.map((p) => p.z)), Math.max(...r.points.map((p) => p.x)), Math.max(...r.points.map((p) => p.z))],
  }));
  return (x, z) => {
    let best = Infinity;
    for (const { points: p, width, box } of roads) {
      const m = Math.min(best, 50) + width;
      if (x < box[0]! - m || z < box[1]! - m || x > box[2]! + m || z > box[3]! + m) continue;
      for (let i = 0; i + 1 < p.length; i++) {
        const ex = p[i + 1]!.x - p[i]!.x;
        const ez = p[i + 1]!.z - p[i]!.z;
        const t = Math.min(1, Math.max(0, ((x - p[i]!.x) * ex + (z - p[i]!.z) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(p[i]!.x + ex * t - x, p[i]!.z + ez * t - z) - width / 2);
      }
    }
    return best;
  };
}

/** Everything that is kept between visits (groundCache.ts) for a whole stage, yielding how far it has come (0–1). */
export function* makeLandscape(stage: Stage, far: FarLand | null, lap?: (name: string) => void): Generator<number, Required<Landscape>> {
  const all = () => true;
  const making = makeGround(stage, all);
  let r;
  // The shares of the time are about those on Grinsbol.
  while (!(r = making.next()).done) yield 0.5 * r.value;
  const ground = r.value;
  lap?.('ground');
  yield 0.5;
  const ring = makeRing(stage, all, far, lap);
  yield 0.7;
  const lakes = makeLakes(stage, all);
  lap?.('lakes');
  return { ground, ring, lakes };
}
