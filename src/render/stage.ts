import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, BRDF_Lambert, cameraPosition, cameraViewMatrix, color, cos, diffuseColor, float, If, luminance, materialColor, max, mix, mx_cell_noise_float, normalView, normalViewGeometry, normalWorldGeometry, positionLocal, positionView, positionViewDirection, positionWorld, reflect, sin, smoothstep, step, uniform, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { sceneTime } from './sceneTime';
import { DECK_EDGE, FENCE_OFFSET, isMeadow, RING_SINK, STAGE_CORRIDOR, standHeight, START_S, STREAM_STRAIGHT, type Landmark, type Stage, type Stream } from '../physics/stage';
import { bankExposure, type BankExposure } from './bankExposure';
import { forestStand } from '../physics/forestStand';
import type { Landscape, RingData } from './groundCache';
import type { StageProfile } from './stageProfile';
import { lite } from '../quality';
import { rng } from '../physics/rng';
import { smooth, TREE_TOP } from '../physics/world';
import { POLE_HEIGHT, POLE_RADIUS, snapSpeed } from '../physics/barriers';
import { poleColor } from './barriers';
import { COLORS } from './terrain';
import { BARE_BOUGHS, bareCrown, CROWN_STRETCHES, TONES, edgeLooks, fernPatch, forestPlant, groundCover, leafClump, leafyCrown, pine, spruce, SPRUCE_REACH, stick, TintMaterial, towards, trunk, treeGeometry, treeMaterial, type TreeKind, type TreePart } from './trees';
import { buildTimber } from './timber';
import { buildLandmarks, facingUp, wallSection, WATER_F0, waterColor, waterMaterial } from './landmarks';
import { buildSponsorSigns } from './sponsorSigns';
import { buildCrestSigns, buildTestSigns } from './testSigns';
import { BIRCH_WOOD, cardMaterial, drawnTile, grassOffsets, groundPlantMaterial, herbOffsets, HERB_ROWS } from './foliage';
import { outsideCabin, outsideCar } from './plantMask';
import { CONIFER_SWAY, swayed, type Sway } from './wind';
import { bumped, lowLighting, mirroredRoundCar, schlick, skyTone } from './lighting';
import { stone, stoned } from './stones';
import { ContactShade } from './contactShade';
import { trunkShade, woodland } from './forestFloor';
import { forestGrain, photographed, photoSurfaces, takingTurns } from './photoSurfaces';
import { ASPHALT_LUMPS, ASPHALT_POND_LEVEL, ASPHALT_RUT, GRAVEL_RIDGE, GRAVEL_RUT, LOOSE_BODY, LOOSE_RIDGE, LUMPS, PACKED_HALF, POND_LEVEL, RIDGE_HALF, SWELLS, TRACK_DRIFT, TRACK_MID, TWO_LANES, roadNoise, unpavedLaneMiddle } from './roadShape';
import { mirrorAmount, mirrorLean } from './realLook';
import { raining, slush, sunlit, wetness } from './weather';
import type { SkyTree } from './skyLight';
import { TILE, TILE_NAME, tiled } from './tiles';
import { buildFarLand, FAR_FROM, type FarLand } from './farLand';
import { detailTexture } from './detailTexture';
import { groundNoise } from './groundNoise';

/** Beside a summer road: dry grass on gravelly earth, out to the ditch's far lip. */
const VERGE = 0x8a8562;
const FOREST = 0x6f7d4c;
/** Fields in late summer, straw under the meadows' tall grass, mown grass on farm plots, bog sedge and clear-cut slash. */
const AREA: Record<string, number> = { field: 0xaaa65c, meadow: 0xab9660, farm: 0x86a04e, bog: 0xa09a64, clearcut: 0x8b7a52 };
/** Autumn: stubble fields, withered meadows, yellowed grass on the farm plots, rust-brown bog and slash. */
const AUTUMN_AREA: Record<string, number> = { field: 0xb9a46a, meadow: 0xa48a62, farm: 0xa49a4e, bog: 0xa9804c, clearcut: 0x8a6a46 };
/** The meadows' tall grass: straw in late summer with green patches, paler and browner in autumn. */
const STRAW = [0xd6b97e, 0xcaa86c, 0xe0c894];
const AUTUMN_STRAW = [0xc4a474, 0xb49268, 0xcdb48e];
const MEADOW_GREEN = 0x80a04c;
/** Metres between the meadows' grass tufts, along the road and out from it. */
const TUFT_STEP = lite ? 1.4 : 0.85;
/** Withered grass and fallen leaves on the forest floor and the verge in autumn. */
const AUTUMN_FOREST = 0x8c7c44;
/**
 * The forest floor in summer (floorColor): moss and needle litter under spruces, heather and pale lichen under pines,
 * grass under birches, and the patches of blueberry and fern that grow in clumps (buildUnderbrush).
 */
const FLOOR = { moss: 0x5f7648, litter: 0x836f51, heather: 0x6e5c45, lichen: 0xa9ab84, grass: 0x809856, blueberry: 0x506e3b, fern: 0x628b46 };
/** In autumn the blueberry reddens, the grass and ferns wither. */
const AUTUMN_FLOOR: typeof FLOOR = { moss: 0x66733e, litter: 0x86703f, heather: 0x7a6247, lichen: 0xa6a27e, grass: 0x9a8648, blueberry: 0x8e5a36, fern: 0xa0783a };
/** How much lighter than the floor beneath them the clumps' tips are; their foot is half as light. */
const TIPS = 1.35;
/** Metres between the forest floor's clumps, along the road and out from it, from UNDER_NEAR to UNDER_FAR past the road's edge. */
const UNDER_STEP = lite ? 1.1 : 0.6;
const UNDER_NEAR = 0.65;
const UNDER_FAR = 16;
const AUTUMN_VERGE = 0x7a5d38;
/** The bare ground under a bridge's deck. */
const CUTTING = 0x5e5547;
/** Birch, aspen and rowan crowns in autumn: mostly yellow, some orange and red, a few still green-yellow. */
export const AUTUMN_LEAVES = [0xe3b93a, 0xe3b93a, 0xd9a12c, 0xd9a12c, 0xcf7a2a, 0xb9482a, 0xa7a742];
/** Birch and aspen crowns in summer, lighter than the spruces. */
const SUMMER_LEAVES = [0x89a958, 0x659250, 0x94ac62, 0x759f54, 0x618b53];
/**
 * Trees within this of the road's edge (m) are drawn with all their boughs; the ones behind them, three in four
 * and mostly hidden, with a quarter as many. Nobody drives there, so it needn't follow the camera.
 */
const FINE_TREES = 9;
// A smaller footprint keeps whole stands outside the near shadow cameras when only the road is in view.
const TREE_TILE = 128;
// Low plants are visible for 125 m. Smaller batches keep those behind the
// camera or beyond that range out of the main pass without thinning the verge.
const GROUND_TILE = 64;
/** Humps of snow and the plough's clods, as the snow they lie on. */
const SNOW_LUMP = 0xf4f6f8;
/** Share of the trees that are deciduous on autumn stages without forest data; the rest stay spruces. */
export const DECIDUOUS = 0.45;
/** Snow-covered forest floor on winter stages. */
const WINTER_FOREST = 0xf2f5f7;
const BANK_SHADE = 0xd4d8e6;
/** How far from a road's edge its snowbank starts to rise (m), as snowbankHeight in the physics. */
const BANK_FOOT = 0.3;
const STEP = 0.75;
/** The share of `stageSteps`' time spent on the corridor's ground (measured on Grinsbol), for its progress. */
const GROUND = 0.9;
/** The corridor's grid is visited in blocks of this many cells a side, and only the blocks near the road. */
const BLOCK = 32;
/** The corridor's ground is one mesh per tile of this many blocks a side (192 m), so the ones out of sight are culled. */
const TILE_BLOCKS = 8;
/** The coarse scenery terrain beyond the corridor reaches this far from the road, about where the day fog is thick. */
const RING = 400;
const RING_STEP = 10;
/** How far the corridor's outer edge is folded straight down (m), to below the ring sunk under it: else one looks in under the edge from lower ground, at the sky. */
export const SKIRT = 6;
/** The ground beyond the ring reaches this far past the stage's extent, beyond the camera's far plane (1500 m). */
const OUTER = 1600;
const OUTER_STEP = 50;
/** How far the ground beyond the ring lies under the ring's height, so the ring covers it where they meet. */
const OUTER_SINK = 4;
/** The steepest rise between its vertices that the ground beyond the ring keeps near the ring; steeper is cut down. */
const OUTER_GRADE = 0.1;
/** Graphics-only forest beyond the corridor reaches this far from the road, thinning out beyond 150 m. */
const EDGE_FOREST = 240;
/**
 * Candidate trees per ring cell (10 × 10 m), thinned by the forest density: a far cone's crown covers about 16 m², so
 * at full density the crowns cover the cell, as the corridor's trees do (TREE_SPACING in physics/stage.ts).
 */
const EDGE_PER_CELL = 6;
/** The top of an edge-forest cone at scale 1 (m). */
const EDGE_TOP = 8;
/**
 * On fine ground the road and its ditches are rows across the road (buildFineEdge) every FINE_ROW m along it, out to
 * FINE_BAND m beyond the road's edge; the grid leaves them a hole out to FINE_HOLE m and covers their outer, sunken
 * edge. The bare earth beside the road ends at the ditch's far lip, at most FINE_LIP m out.
 */
const FINE_ROW = 0.75;
const FINE_BAND = 5;
const FINE_HOLE = 4.5;
const FINE_LIP = 2.4;
const FINE_SINK = 0.08;
/** How far from the camera the wheel tracks' relief shows (m), fading over the last 45 m: farther, the lumps would glitter from pixel to pixel as it moves. */
const TRACK_REACH = 70;
/** On the inside of a hairpin the grid has no hole but lies this far (m) under the fine rows, and shows where they leave a gap. */
const FINE_UNDER = 0.1;
/** The fine rows' columns beyond the road's edge (m): close together over the ditch, wider beyond it. */
const FINE_BEYOND = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 4.5, FINE_BAND];
/**
 * Terrain for a stage: a grid over the stage's extent where only vertices near the road are kept, in tiles that
 * `tileCuller` and frustum culling skip when out of sight, as are the trees and bushes along the road.
 * `parts` limits the corridor, its trees, landmarks and roadside to those stretches ([from, to] in metres along the road),
 * for a backdrop that only shows a few places; building the whole corridor takes seconds on a long stage.
 * `trackReach`: how far from the camera the wheel tracks' relief shows (m); a backdrop's still camera can see farther.
 * shortcut: roads that come closer to themselves than 2 × STAGE_CORRIDOR give overlapping meshes;
 * switch to a band along the spline if stages start getting hairpins.
 */
export function buildStage(stage: Stage, parts?: [number, number][], trackReach = TRACK_REACH): THREE.Group {
  const steps = stageSteps(stage, parts, trackReach);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * `buildStage` in steps, yielding how far it has come (0–1) between them so a loading screen can show it. `far`: the real
 * land beyond the real ground (farLand.ts), instead of made-up hills. For a full stage, pass cached landscape data
 * or collect it here before any runtime changes.
 */
export function* stageSteps(stage: Stage, parts?: [number, number][], trackReach = TRACK_REACH, far: FarLand | null = null, landscape: Landscape = { ground: [] }, profile?: StageProfile): Generator<number, THREE.Group> {
  const groundTiles = landscape.ground;
  const exposureAt = bankExposure(stage);
  const keep = (s: number) => !parts || parts.some(([a, b]) => s >= a && s <= b);
  const group = new THREE.Group();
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
  const forest = stage.def.winter ? WINTER_FOREST : stage.def.autumn ? AUTUMN_FOREST : FOREST;
  const contacts = !stage.def.winter && !lite ? new ContactShade() : undefined;
  const shade = stage.def.winter ? null : trunkShade(stage);
  const floor = (x: number, z: number, s: number, out: THREE.Color) =>
    shade ? floorColor(stage, floorAt(stage, x, z, s), out).multiplyScalar(shade(x, z)) : out.setHex(forest);
  const areaColors = stage.def.autumn ? AUTUMN_AREA : AREA;
  // Gravel drawn on the grid, where the ground isn't fine (the test track), has a grain of its own (`gravel`, 1 on it).
  const coarseGravel = !stage.def.winter && stage.surfaces.some((surface, s) => surface === 'gravel' && !stage.onFineGround(s));
  const fields = hasFields(stage);
  const groundMat = stage.def.winter ? outsideCabin(new WetMaterial()) : floored(new WetMaterial(), coarseGravel, fields);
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
  for (const tile of groundTiles.length ? [] : tiles) {
    yield GROUND * (done++ / tiles.size);
    const i0 = (tile % ntx) * T - 1;
    const j0 = Math.floor(tile / ntx) * T - 1;
    index.fill(-1);
    const positions: number[] = [];
    const colors: number[] = [];
    const wet: number[] = [];
    /** Per vertex, how much of it is the road's gravel (gravelDetail). */
    const gravel: number[] = [];
    const field: number[] = [];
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
        if (area?.lm.kind === 'field' && d > hw + 4) fieldTone(side, x, z, area.t);
        // Short gravel drives at the cottage and the barn entrance.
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
        if (fields) field.push(area?.lm.kind === 'field' ? area.t * smooth(hw + 3, hw + 7, d) : 0);
        if (coarseGravel) gravel.push(surface === 'gravel' ? 1 - smooth(hw - 0.2, hw + 0.4, d) : 0);
      }
    }
    const own: number[] = [];
    const ring: number[] = [];
    // The edges (from, to) where the corridor ends, with the ground on their left.
    const rim: number[] = [];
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
        if (!drawn) continue;
        for (const [p, q, ni, nj] of [[a, d, li - 1, lj], [d, e, li, lj + 1], [e, b, li + 1, lj], [b, a, li, lj - 1]] as const) {
          const v = nj * W + ni;
          if (index[v]! < 0 || index[v + 1]! < 0 || index[v + W]! < 0 || index[v + W + 1]! < 0) rim.push(p, q);
        }
      }
    }
    if (!own.length) continue;
    // The skirt's lower vertices, each a copy of the one above it.
    const above = [...new Set(rim)];
    const below = new Map(above.map((v, n) => [v, positions.length / 3 + n]));
    for (const v of above) {
      positions.push(positions[v * 3]!, positions[v * 3 + 1]! - SKIRT, positions[v * 3 + 2]!);
      colors.push(colors[v * 3]!, colors[v * 3 + 1]!, colors[v * 3 + 2]!);
      wet.push(wet[v]!);
      if (coarseGravel) gravel.push(gravel[v]!);
      if (fields) field.push(field[v]!);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
    if (fields) geo.setAttribute('fieldWeight', new THREE.Float32BufferAttribute(field, 1));
    if (coarseGravel) geo.setAttribute('gravel', new THREE.Float32BufferAttribute(gravel, 1));
    geo.setIndex(own.concat(ring));
    geo.computeVertexNormals();
    // Lit as the ground above it, so the skirt shows no wall.
    const normals = geo.getAttribute('normal');
    for (const [v, w] of below) normals.setXYZ(w, normals.getX(v), normals.getY(v), normals.getZ(v));
    for (let n = 0; n < rim.length; n += 2) {
      const [p, q] = [rim[n]!, rim[n + 1]!];
      own.push(q, p, below.get(p)!, q, below.get(p)!, below.get(q)!);
    }
    geo.setIndex(own);
    geo.computeBoundingSphere();
    groundTiles.push(geo);
  }
  for (const geo of groundTiles) {
    const ground = new THREE.Mesh(geo, groundMat);
    ground.receiveShadow = true;
    ground.name = TILE_NAME;
    group.add(ground);
  }

  yield GROUND;
  profile?.start(group);
  const edges = buildFineEdge(stage, keep, exposureAt, floor, areaColors, stage.def.winter ? COLORS.snowbank! : stage.def.autumn ? AUTUMN_VERGE : VERGE, trackReach);
  for (const m of edges) group.add(m);
  profile?.lap('fineEdge', group);
  for (const m of buildTracks(stage, keep)) group.add(m);
  profile?.lap('tracks', group);
  const ring = buildRing(stage, x0, z0, nx * STEP, nz * STEP, floor, keep, trackReach, far, landscape, profile);
  group.add(ring);
  profile?.start(group);

  const horizon = far ? buildFarLand(stage, far) : buildOuter(stage, minX, maxX, minZ, maxZ, forest, keep);
  horizon.userData.horizon = true;
  group.add(horizon);

  profile?.lap(far ? 'farLand' : 'outerHills', group);
  group.add(buildWater(stage, keep));
  profile?.lap('fords', group);
  group.add(buildLandmarks(stage, keep, profile, landscape));

  const sideOf = (s: number) => {
    const p = stage.poseAt(s);
    // Left of the direction of travel: heading 0 = +Z, left = +X.
    return { ...p, lx: Math.cos(p.heading), lz: -Math.sin(p.heading) };
  };
  // Edge posts every 25 metres; each tile names its stage poles (`fallIds`), so buildBarriers can knock them over.
  const mat = new THREE.Matrix4();
  const poleGeo = new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS, POLE_HEIGHT, 6);
  const poleIds = stage.poles.flatMap((p, i) => (keep(p.s) ? [i] : []));
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshToonMaterial({ color: poleColor(stage) }), Math.max(1, poleIds.length));
  poleIds.forEach((id, n) => {
    const p = stage.poles[id]!;
    poles.setMatrixAt(n, mat.makeTranslation(p.x, p.y + POLE_HEIGHT / 2, p.z));
  });
  poles.count = poleIds.length;
  poles.castShadow = true;
  for (const t of tiled(poles)) {
    t.userData.fallKind = 'pole';
    t.userData.fallIds = (t.userData.source as number[]).map((n) => poleIds[n]!);
    group.add(t);
  }

  if (stage.timberStacks.length) group.add(buildTimber(stage, keep));

  // Start and finish gantry (graphics only, no collision)
  const postMat = new THREE.MeshToonMaterial({ color: 0x2b2b2b });
  const bannerMats = GATE_COLORS.map((color) => new THREE.MeshToonMaterial({ color }));
  for (const line of gateLines) line.at.value.w = -1;
  (stage.def.loop ? [] : [START_S, stage.finish]).forEach((s, n) => {
    const p = sideOf(s);
    const hw = stage.project(p.x, p.z).width / 2 + 0.8;
    const y = stage.heightAt(p.x, p.z);
    const gate = new THREE.Group();
    for (const k of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, 5, 0.25), postMat);
      post.position.set(hw * k, 2.5, 0);
      gate.add(post);
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.25, 0.9, 0.15), bannerMats[n]);
    banner.position.y = 4.6;
    gate.add(banner);
    gateLines[n]!.at.value.set(p.x, p.z, p.heading, hw - 0.7);
    // White wouldn't show on snow: there the line is dyed in the gantry's colour.
    gateLines[n]!.paint.value.setHex(stage.def.winter ? GATE_COLORS[n]! : LINE_COLOR);
    gate.position.set(p.x, y, p.z);
    gate.rotation.y = p.heading;
    gate.traverse((o) => (o.castShadow = true));
    if (stage.def.light && stage.def.light !== 'day') floodlights(gate, hw, !!stage.def.winter);
    group.add(gate);
  });

  if (stage.def.loop) group.add(buildTestSigns(stage));
  group.add(buildCrestSigns(stage, keep));
  group.add(buildSponsorSigns(stage, keep));

  profile?.lap('landmarksAndProps', group);
  // Forest along the road (placed in the physics, where the trunks collide). Some of the trees are birches,
  // aspens and pines, as many as the forest data says: the same trunks in the physics, only drawn differently.
  // `fall`: the index in stage.trunks of a young tree that can snap, else -1.
  const all = stage.trunks.flatMap((t, i) => {
    if (t.hidden) return [];
    const hit = stage.roadAt(t.x, t.z);
    const stand = forestStand(stage, t.x, t.z, hit.s);
    return [{ ...t, stand, side: hit.side, s: hit.s, room: hit.d - hit.width / 2, fall: snapSpeed(t) < Infinity ? i : -1 }];
  }).filter((t) => !parts || keep(t.s));
  // Every tree that hides the sky, for the light under them (SkyLight.shadeBy).
  group.userData.trees = [...all.map((t): SkyTree => ({ x: t.x, y: t.y, z: t.z, scale: t.scale, height: (t.tall ?? t.scale) * TREE_TOP })), ...(ring.userData.trees as SkyTree[])];
  const winter = !!stage.def.winter;
  // Keep the species of a standing tree stable when a different stand is thinned.
  const species = all.map((t) => treeKind(stage, t.x, t.z, t.s,
    cellNoise(Math.round(t.x * 10), Math.round(t.z * 10)), t.stand));
  const trees = all.filter((_, i) => species[i] === 'spruce');
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tr = rng(47);
  const tones = rng(59);
  const tone = new THREE.Color();
  /** The trees by the road and the ones behind them. */
  const split = (list: typeof all) => [list.filter((t) => t.room < FINE_TREES), list.filter((t) => t.room >= FINE_TREES)] as const;
  // Break up the first row in stands, leaving glimpses of trunks against the darker trees behind.
  const [nearSpruces, distant] = split(trees);
  let farSpruces = distant;
  // A lone spruce across a clearing still fills the frame. Decide once at build
  // time and reuse the existing detailed batch, including its shadow and sway.
  if (!lite) {
    const exposed = exposedSpruces(all, distant);
    nearSpruces.push(...exposed);
    farSpruces = distant.filter((t) => !exposed.has(t));
  }
  // Short, isolated spruces retain lower branches. Tall spruces in pine
  // stands expose more trunk, keeping the view between the pines open.
  const mature = (t: typeof all[number]) => (t.tall ?? t.scale) > (winter ? 1.45 : 1.75) &&
    Math.sin(t.x * 0.18) + Math.sin(t.z * 0.21) + 1.4 * (t.stand?.competition ?? 0) > (winter ? 0.32 : 0.12 - 1.25 * (t.stand?.pine ?? 0));
  const stands = [
    { some: nearSpruces.filter((t) => !mature(t)), fine: true, high: false },
    { some: nearSpruces.filter(mature), fine: true, high: true },
    { some: farSpruces, fine: false, high: false },
  ];
  for (const { some, fine, high } of stands) {
    if (!some.length) continue;
    const spruces = new THREE.InstancedMesh(spruce(fine, winter, high, !winter), treeMaterial(winter && fine, !winter), some.length);
    some.forEach((t, i) => {
      // The boughs reach out over the verge, but not over the road.
      const wide = Math.min(t.scale, (t.room - 0.3) / SPRUCE_REACH);
      // Vary crown width within the available clearance, keeping the trunk centred.
      const breadth = wide * (1 - 0.22 * (t.stand?.competition ?? 0)) * (1 - (winter ? 0.09 : 0.05) * (1 - Math.sin(t.x * 2.7 + t.z)));
      const spread = winter ? 1 : 1.02 - 0.23 * (t.stand?.pine ?? 0);
      scale.set(breadth * spread, t.tall ?? t.scale, wide * spread);
      q.setFromAxisAngle(up, tr() * Math.PI * 2);
      spruces.setMatrixAt(i, mat.compose(pos.set(t.x, t.y, t.z), q, scale));
      // Not the snow on them.
      if (!winter) spruces.setColorAt(i, tone.setHex(TONES[Math.floor(tones() * TONES.length)]!));
    });
    spruces.castShadow = true;
    spruces.receiveShadow = true;
    // One at a time: any of these lists can be empty, and three.js logs an error for an add() of nothing.
    for (const m of swayedTrees(fellable(tiled(spruces, TREE_TILE), some), fine, CONIFER_SWAY)) group.add(m);
  }
  const broadleaf = all.filter((_, i) => species[i] === 'birch');
  split(broadleaf).forEach((some, behind) => {
    if (some.length) group.add(buildBroadleaf(some, leafColors(stage), winter, !behind));
  });
  const pines = all.filter((_, i) => species[i] === 'pine');
  // Keep the low live crown on saplings. Short suppressed trees inside a
  // taller stand lose the lowest limbs sooner than open-grown ones.
  const juvenile = (t: typeof all[number]) =>
    (t.tall ?? t.scale) * TREE_TOP < 7 + 4 * (t.stand?.young ?? 0) - 2 * (t.stand?.competition ?? 0);
  split(pines).forEach((some, behind) => {
    for (const young of [false, true]) {
      const batch = some.filter(t => juvenile(t) === young);
      if (batch.length) group.add(buildPines(batch, pine(!behind, winter, !winter, young), !behind, winter, !winter));
    }
  });
  profile?.lap('trees', group);
  // Low plants disappear into the ground colour at distance and in the car's blurred reflections.
  const plantsToShade: THREE.InstancedMesh[] = [];
  const groundDetail = (m: THREE.InstancedMesh) => {
    if (contacts && m.instanceColor) plantsToShade.push(m);
    m.userData.groundDetail = true;
    group.add(m);
  };
  if (!winter) {
    if (contacts) {
      // Only fixed objects can leave a permanent mark in the contact map.
      for (const t of all) if (t.fall < 0 && t.room < 17 && t.room > 0.3) {
        contacts.add(t.x, t.z, Math.min(t.room, 0.82 * t.scale), 0.72);
      }
      for (const p of stage.props) if ((p.kind === 'rock' || p.kind === 'stump') && p.trunk) {
        contacts.add(p.x, p.z, 1.75 * p.trunk.r, 0.78);
      }
    }
    for (const m of buildMeadows(stage, keep)) groundDetail(m);
    profile?.lap('meadows', group);
    for (const m of buildUnderbrush(stage, keep, exposureAt)) groundDetail(m);
    profile?.lap('underbrush', group);
    if (!lite) for (const m of woodland(stage, all, contacts)) groundDetail(m);
    profile?.lap('woodland', group);
    for (const m of buildBushes(stage, keep, exposureAt, contacts)) group.add(m);
    profile?.lap('bushes', group);
  }

  // Bushes, tussocks and rocks near the road edge that whizz past (graphics only, no collision).
  const autumn = !!stage.def.autumn;
  // In winter what lies there is under the snow: humps of it, bare twigs sticking up, and clods off the plough on the bank.
  const kinds: { geo: THREE.BufferGeometry; color: number; every: number; near: number; far: number; size: number[]; youngSpruce?: boolean; twigs?: boolean; clods?: boolean; tufts?: boolean; grass?: boolean; mossy?: boolean }[] = winter
    ? [
        { geo: snowLump(0.7, 0.5), color: SNOW_LUMP, every: 3, near: 2.8, far: 7, size: [0.6, 1.4] },
        { geo: twigs(), twigs: true, color: BARE_BOUGHS, every: 1.6, near: 1.8, far: 6.8, size: [0.45, 1.65] },
        { geo: snowLump(0.14, 0.8, true), clods: true, color: SNOW_LUMP, every: 0.8, near: 0.24, far: 0.62, size: [0.36, 1.3] },
        // Use the distant spruce geometry for knee-high to head-high growth.
        { geo: spruce(false, true), youngSpruce: true, color: 0xffffff, every: lite ? 5 : 1.35, near: 2.7, far: 8.5, size: [0.11, 0.36] },
      ]
    : [
        // Mats of blueberry, as in the forest beyond (buildUnderbrush).
        { geo: groundCover(autumn ? 0xbd8349 : 0x829b54, true), color: 0xffffff, every: lite ? 2 : 0.8, near: 1.0, far: 6.5, size: [1.1, 1.85], tufts: true },
        { geo: groundCover(autumn ? 0xd3b878 : 0xa5ad70), color: 0xffffff, every: lite ? 0.5 : 0.23, near: 0.18, far: 5, size: [0.7, 1.5], tufts: true, grass: true },
        { geo: stone(0.35, 41), color: 0x8a857c, every: 7, near: 0.6, far: 4, size: [0.4, 1.2], mossy: true },
      ];
  if (!winter && !lite) {
    // Fallen branch litter at the edge of the woods and on the cut bank.
    kinds.push({ geo: twigs(), twigs: true, color: 0x826b51, every: 1.35, near: 1.15, far: 5.8, size: [0.55, 1.65] });
  }
  // Coarse shelter map built once. Keep the vegetation seed independent
  // of the one that places stones and of the tree collision geometry.
  const shelter = new Set<string>();
  const cell = (x: number, z: number) => Math.floor(x / 2) + ',' + Math.floor(z / 2);
  if (!winter) {
    for (const t of all) if (t.room < 9) shelter.add(cell(t.x, t.z));
    for (const p of stage.props) if (p.kind === 'rock' || p.kind === 'stump') shelter.add(cell(p.x, p.z));
  }
  const plants = rng(293);
  const shadeTint = new THREE.Color(autumn ? 0xf3d49e : 0xd7e9be);
  const r = rng(23);
  const blade = new THREE.Color();
  const straw = new THREE.Color(autumn ? 0xffce8e : 0xffe6b7);
  for (const k of kinds) {
    const n = Math.floor(stage.length / k.every) * 2;
    // Tufts as the meadows' and the forest floor's.
    const ground = () => (k.mossy ? stoned(new THREE.MeshToonNodeMaterial({ color: k.color }), (autumn ? AUTUMN_FLOOR : FLOOR).moss) : outsideCabin(new THREE.MeshToonNodeMaterial({ color: k.color })));
    // swayed() applies the car mask to the grass.
    const variants = k.grass ? new Uint8Array(n) : null;
    const material = k.grass ? groundPlantMaterial(true)
      : k.tufts ? outsideCar(groundPlantMaterial())
      : k.youngSpruce ? outsideCar(cardMaterial())
      : k.twigs ? outsideCar(new THREE.MeshToonNodeMaterial({ color: k.color })) : ground();
    const inst = new THREE.InstancedMesh(k.geo, material, n);
    let ki = 0;
    for (let s = 0; s < stage.length && ki < n - 1; s += k.every) {
      if (!keep(s)) continue;
      const p = sideOf(s + r() * k.every);
      const hw = stage.project(p.x, p.z).width / 2;
      for (const side of [-1, 1]) {
        const distance = k.grass ? r() ** 2.2 : r();
        const off = (hw + k.near + distance * (k.far - k.near)) * side;
        const x = p.x + p.lx * off;
        const z = p.z + p.lz * off;
        const road = stage.roadAt(x, z);
        if (road.d < road.width / 2 + k.near - 0.1 || stage.inStream(x, z) || stage.waterAt(x, z) !== null) continue; // not on a crossing road, however wide, or in a stream
        scale.set(1, 0.6 + r() * 0.5, 1).multiplyScalar(k.size[0]! + r() * (k.size[1]! - k.size[0]!));
        q.setFromAxisAngle(pos.set(0, 1, 0), r() * Math.PI * 2);
        const bank = exposureAt(road);
        // Keep snow in low pockets, exposing more twig tips on the shoulders.
        if (winter && !k.clods) {
          if (k.twigs || k.youngSpruce) scale.y *= 1 + 0.28 * bank;
          else {
            scale.x *= 1 - 0.23 * bank;
            scale.z *= 1 - 0.23 * bank;
            scale.y *= 1 - 0.55 * bank;
          }
        }
        // The maintained verges here have scattered stones, not rows of boulders.
        if (k.mossy) scale.multiplyScalar(0.24 + 0.45 * bank);
        // Embed the plough debris in the bank and break up the even spacing of the scrub.
        if (k.youngSpruce) {
          const edge = road.d - road.width / 2;
          if (!stage.wooded(road.s, road.side, edge) || stage.clearAt(x, z)) continue;
          const growth = vergeGrowth(x, z);
          // A road can run through open land without a mapped clearing.
          const stand = forestStand(stage, x, z, road.s);
          const forest = stand?.cover ?? stage.forestAt(x, z, road.s, road.d);
          if (forest < 0.15 || growth + 0.44 * forest + 0.2 * (stand?.young ?? 0) < 0.55) continue;
          scale.y *= 0.75 + growth * 0.65;
        }
        if (k.twigs && !winter) {
          const cut = stage.areaAt(road.s, road.side)?.lm.kind === 'clearcut';
          if (stage.clearAt(x, z) || (!cut && stage.forestAt(x, z, road.s, road.d) < 0.15)) continue;
          if (!cut && !stage.wooded(road.s, road.side, road.d - road.width / 2)) continue;
          scale.y *= 0.18;
          if (cut) {
            scale.x *= 2.4;
            scale.y *= 1.8;
          }
        } else if (k.twigs) {
          scale.multiplyScalar(0.73 + 0.36 * Math.sin(s * 0.34 + side) + 0.25 * Math.cos(s * 0.15));
          // The snowbank tapers to ground level 4.5 m beyond the road edge.
          const edge = road.d - road.width / 2;
          if (edge < 4.5) continue;
          if (stage.wooded(road.s, road.side, edge)) {
            const spread = 1 + 0.6 * vergeGrowth(x, z);
            scale.x *= spread;
            scale.z *= spread;
          }
        }
        if (k.clods) scale.multiplyScalar(0.68 + 0.32 * Math.sin(s * 0.8 + side) + 0.2 * Math.sin(s * 0.25));
        if (k.tufts) {
          const growth = vergeGrowth(x, z, bank);
          const edge = road.d - road.width / 2;
          const fringe = smooth(0.28, 1.75, edge);
          const wood = stage.forestAt(x, z, road.s, road.d);
          // Keep the low strip by the gravel. The same patches colour the
          // soil beneath the grass, with more straw on exposed banks.
          const patch = 0.5 + 0.5 * Math.sin(x * 0.075 + z * 0.12 + Math.cos(z * 0.21));
          const dry = THREE.MathUtils.clamp((1 - growth) * 0.4 + (1 - wood) * 0.4 + patch * 0.2 + bank * 0.34, 0, 1);
          const spread = 0.93 + growth * 0.61;
          const clearance = Math.max(0.25, edge - 0.1) / 0.66;
          scale.x = Math.min(clearance, scale.x * spread);
          scale.z = Math.min(clearance, scale.z * spread * (0.63 + 0.34 * patch));
          scale.y *= (0.32 + fringe * 0.86) * (0.32 + growth * 0.82 + dry * 0.33);
          scale.y *= 1 - bank * 0.43;
          if (k.grass) {
            scale.y *= 1.18 - wood * 0.38;
            scale.y *= 0.68 + 0.55 * patch;
          }
          // Match the sunlit field at the edge, including the short blades
          // whose tips barely clear the ground. Keep real tree shadows.
          const sun = 1 - wood;
          blade.setRGB(1, 1, 1).lerp(straw, dry).multiplyScalar(0.85 + fringe * 0.29 + dry * 0.35 + sun * 0.12);
          const shaded = shelter.has(cell(x, z));
          if (shaded) {
            blade.multiplyScalar(0.95 - wood * 0.07);
            scale.y *= 1.23;
          }
          if (!k.grass) {
            // Three crossed leaf cards per patch. Concentrate the taller
            // layer where the canopy and the moist verge overlap. Reuse
            // the ground tiles, without another material or shadow caster.
            const cover = smooth(0.14, 0.65, wood) * smooth(1.2, 3.2, edge);
            const scrub = cover * (0.26 + 0.74 * growth) * (1 - 0.5 * bank) * (1 - 0.6 * (stage.pineAt(x, z, road.s) ?? 0));
            if (plants() > 0.25 + scrub * 1.4) continue;
            if (stage.wooded(road.s, road.side, edge) && !stage.clearAt(x, z)) {
              scale.x = Math.min(clearance, scale.x * (1 + scrub * 1.65));
              scale.z = Math.min(clearance, scale.z * (1 + scrub * 1.65));
              scale.y *= 1 + (1.9 + patch) * scrub;
            }
          }
          if (variants) {
            const draw = plants();
            const bed = Math.sin(x * 0.34 + Math.sin(z * 0.47)) * Math.cos(z * 0.31);
            const leafy = (bank < -0.36 && wood > 0.25 && draw > 0.3) || (shaded && draw > 0.2) || (wood > 0.42 && growth + 0.32 * draw > 1.01);
            const flowering = !autumn && !leafy && edge > 1 && wood < 0.53 && bed + draw * 0.28 > 0.93;
            variants[ki] = leafy ? 1 : flowering ? (patch > 0.5 ? 2 : 3) : 0;
            if (leafy) {
              blade.multiply(shadeTint);
              scale.y *= 0.92;
            } else if (flowering) {
              blade.setRGB(1.16, 1.14, 1.56);
              scale.y *= 0.71;
            }
          }
          inst.setColorAt(ki, blade);
        }
        const lift = winter ? (k.twigs || k.clods || k.youngSpruce ? -0.02 : 0.015) : k.tufts ? -0.03 : 0.1 * scale.y;
        const y = stage.heightAt(x, z);
        mat.compose(pos.set(x, y + lift, z), q, scale);
        // Shear the roots along the bank while leaving the blades upright.
        // Sample only wide patches, once at build time.
        if (k.tufts && !lite && scale.x > 0.8) {
          const step = Math.min(1, scale.x * 0.52);
          const left = stage.heightAt(x + step * p.lx, z + step * p.lz);
          const right = stage.heightAt(x - step * p.lx, z - step * p.lz);
          const slope = THREE.MathUtils.clamp((left - right) / (2 * step), -0.85, 0.85);
          const m = mat.elements;
          // Sink the base at convex breaks and vary the exposed blade length.
          const dip = Math.max(0, y - (left + right) * 0.5);
          m[13] -= Math.min(scale.y * 0.3, dip + 0.035 + 0.08 * cellNoise(Math.round(x * 8), Math.round(z * 8)));
          m[1] = slope * (p.lx * m[0] + p.lz * m[2]);
          m[9] = slope * (p.lx * m[8] + p.lz * m[10]);
        }
        if (k.mossy) contacts?.add(x, z, scale.x * 0.7, 0.76);
        inst.setMatrixAt(ki++, mat);
      }
    }
    inst.count = ki;
    // The humps of snow take the trees' shadows, but in a low sun they would lie wholly in their own.
    inst.castShadow = !winter && k.every > 2 && !k.tufts;
    inst.receiveShadow = winter || !!k.tufts;
    const nearby = !winter && !lite && (k.tufts || k.twigs);
    const tiles = tiled(inst, nearby ? 56 : TILE);
    for (const m of k.grass ? swayed(tiles, { height: 0.8, tremble: 0, fade: nearby ? 68 : undefined }) : tiles) {
      if (nearby) m.userData.detailRange = k.twigs ? 38 : k.grass ? 68 : 82;
      if (variants) m.userData.grassOffset = grassOffsets(m.userData.source, variants);
      if (k.color === SNOW_LUMP) m.userData.snowLumps = true; // for SnowDents
      if (k.tufts || k.twigs || k.clods || k.youngSpruce) groundDetail(m);
      else group.add(m);
    }
  }
  const contact = contacts?.bake();
  if (contact) {
    // Share one map across the fine ditch and the cached landscape without
    // modifying the cached geometry or adding a draw call.
    groundMat.contact = contact.shade;
    groundMat.aoNode = contact.shade.mul(0.76).oneMinus();
    for (const m of edges) if (m.material instanceof FineEdgeMaterial) m.material.contact = contact.shade;
    groundMat.addEventListener('dispose', () => {
      contact.lookup.dispose();
      contact.atlas.dispose();
    });
    for (const m of plantsToShade) {
      const matrices = m.instanceMatrix.array, colors = m.instanceColor!.array;
      for (let i = 0; i < m.count; i++) {
        const shade = contact.at(matrices[16 * i + 12]!, matrices[16 * i + 14]!);
        if (!shade) continue;
        for (let k = 0; k < 3; k++) colors[i * 3 + k]! *= 1 - 0.54 * shade;
      }
    }
  }
  profile?.lap('roadsideDetails', group);
  return group;
}

/** A hump of snow of this radius and flatness, lit nearly as the ground it lies on, or it looks like a stone in low sunlight. */
function snowLump(radius: number, flat: number, broken = false): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 1).scale(1, flat, 1);
  if (broken) {
    // Sheared chunks with a chipped, flat top. Shared vertices move together.
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x * 1.3 + y * 0.35, Math.min(y, radius * 0.4 + x * 0.14 - z * 0.17), z * 0.82);
    }
    geo.computeVertexNormals();
  }
  const normal = geo.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, ...n.fromBufferAttribute(normal, i).multiplyScalar(0.8).setY(1).normalize().toArray());
  return geo;
}

/** A low bush without leaves: a few twigs out of the snow, from one foot. */
function twigs(): THREE.BufferGeometry {
  const r = rng(29);
  const stems: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const yaw = i * 2.4;
    const dir = towards(yaw, 0.2 + r() * 0.74);
    const length = 0.55 + r() * 0.48;
    const foot = new THREE.Vector3(i * 0.04, -0.09, 0);
    stems.push(stick(foot, dir, length, 0.015, 3));
    if (i < 3) stems.push(stick(foot.addScaledVector(dir, length * 0.47), towards(yaw + 1.1, 0.85), length * 0.42, 0.009, 3));
  }
  return mergeGeometries(stems)!;
}

/** The key in AREA for an area landmark: meadows get their own colour. */
function areaKey(lm: Landmark): string {
  return isMeadow(lm) ? 'meadow' : lm.kind;
}

/**
 * A tuft of `blades` blades leaning out from their foot, `h0` to `h0 + dh` tall, `half` wide either side at the foot,
 * reaching out `lean0` to `lean0 + dlean` of their height: dark at the foot (vertex colour 0.5), full at the tip.
 */
function tuft(r: () => number, blades: number, h0: number, dh: number, half: number, lean0: number, dlean: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const up: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = ((b + r() * 0.8) / blades) * Math.PI * 2;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const h = h0 + r() * dh;
    const foot = 0.04 + r() * 0.12;
    const out = foot + (lean0 + r() * dlean) * h;
    // Both sides share the upward normal in tuftMaterial.
    const [l, rt, tip] = [[ca * foot - sa * half, 0, sa * foot + ca * half], [ca * foot + sa * half, 0, sa * foot - ca * half], [ca * out, h, sa * out]];
    pos.push(...l, ...rt, ...tip);
    col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1);
    // Lit as the ground is, so the tufts don't flicker light and dark as they turn.
    for (let v = 0; v < 3; v++) up.push(0, 1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
  return geo;
}

function tuftMaterial() {
  const mat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.normalNode = normalViewGeometry;
  mat.setupLightingModel = lowLighting;
  return mat;
}

/** Green runs interrupted by patches of exposed soil. Sample the same pattern
 * for the ground and plants, in world space so the two verges vary independently. */
function vergeGrowth(x: number, z: number, bank = 0) {
  const long = Math.sin(x * 0.21 + Math.sin(z * 0.17) * 2) * Math.sin(z * 0.25 - x * 0.09);
  return smooth(-0.57, 0.52, long + 0.28 * Math.sin(z * 0.84 + x * 0.72) - 0.35 * bank);
}

// Bake a little cool occlusion in hollows, warmer exposed mineral soil on
// steep banks. Use the same response on both sides of the fine/grid seam.
function shadeBank(c: THREE.Color, bank: number, winter: boolean) {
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
type FloorColor = (x: number, z: number, s: number, out: THREE.Color) => THREE.Color;

/**
 * What the forest floor is made of at (x, z), s m along the road: the trees' shares above it from the forest data,
 * and how far (0–1) it lies in a patch of clumps or of open ground, in patches of a few to fifteen metres.
 */
function floorAt(stage: Stage, x: number, z: number, s: number) {
  const stand = forestStand(stage, x, z, s);
  const birch = stand?.birch ?? stage.broadleafAt(x, z, s) ?? (stage.def.autumn ? DECIDUOUS : 0);
  const pine = Math.min(1 - birch, stand?.pine ?? stage.pineAt(x, z, s) ?? 0);
  // The same two noise samples as floorDetail. A dry patch shows litter
  // through the gaps in the shrubs, even after the ground plants fade out.
  const dry = roadNoise(x * 0.07 + 13.1, z * 0.07 + 13.1) * 0.4 + roadNoise(x * 0.33 + 4.7, z * 0.33 + 4.7) * 0.6;
  return { birch, pine, spruce: 1 - birch - pine, clump: smooth(0.13, -0.21, dry) * (1 - 0.4 * (stand?.maturePine ?? 0)), open: smooth(0.02, 0.31, dry) };
}

const floorTones = [new THREE.Color(), new THREE.Color()];
/** The floor's colour for `floorAt`: moss or litter under spruces, heather or lichen under pines, grass under birches, and the clumps over them. */
function floorColor(stage: Stage, f: ReturnType<typeof floorAt>, out: THREE.Color): THREE.Color {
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
  add(P.grass, P.litter, f.open, P.fern, f.birch);
  return out;
}

/**
 * The forest floor's clumps in the first rows of the forest, from UNDER_NEAR to UNDER_FAR past the road's edge (graphics
 * only): blueberry under spruces and pines, ferns and grass under birches, where floorAt's patches put them. Each is the
 * floor's colour beneath it, darker at the foot and lighter at the tips, so the patches end without a seam.
 */
function buildUnderbrush(stage: Stage, keep: (s: number) => boolean, exposureAt: BankExposure): THREE.InstancedMesh[] {
  const r = rng(83);
  const palette = stage.def.autumn ? AUTUMN_FLOOR : FLOOR;
  const fernColor = new THREE.Color(palette.fern);
  const grassColor = new THREE.Color(palette.grass);
  const heather = new THREE.Color(palette.heather);
  // Blueberry: low and leafy. Grass: thin blades. Fern: a few broad fronds arching far out.
  const rows: number[][] = [[], [], []];
  const geos = lite ? [groundCover(0xffffff, true), groundCover(0xffffff), fernPatch(true)] : [0, 1, 2].map(forestPlant);
  const lists: { m: THREE.Matrix4; c: THREE.Color }[][] = geos.map(() => []);
  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (let s = 0; s < stage.length; s += UNDER_STEP) {
    if (!keep(s)) continue;
    const p = stage.poseAt(s);
    const hw = stage.widths[Math.min(stage.widths.length - 1, Math.round(s))]! / 2;
    for (const side of [-1, 1]) {
      const [lx, lz] = [Math.cos(p.heading) * side, -Math.sin(p.heading) * side];
      for (let off = hw + UNDER_NEAR + r() * UNDER_STEP; off < hw + UNDER_FAR; off += off > hw + 9 ? UNDER_STEP * 2 : UNDER_STEP) {
        const x = p.x + lx * off + (r() - 0.5) * UNDER_STEP;
        const z = p.z + lz * off + (r() - 0.5) * UNDER_STEP;
        const hit = stage.roadAt(x, z);
        const edge = hit.d - hit.width / 2;
        if (edge < UNDER_NEAR || !stage.wooded(hit.s, hit.side, edge) || stage.clearAt(x, z) > 0 || stage.inStream(x, z) || stage.waterAt(x, z) !== null) continue;
        const f = floorAt(stage, x, z, hit.s);
        const u = r();
        // Taller banks of fern reach the light at the verge, even under conifers.
        const fringe = smooth(7, UNDER_NEAR, edge);
        const bank = exposureAt(hit);
        const fern = THREE.MathUtils.clamp(0.65 * f.birch + (1 - f.pine) * fringe * 0.48 - 0.4 * bank, 0, 1);
        // Short grass on the verge and scattered tufts between the mats.
        const verge = smooth(2.4, UNDER_NEAR, edge);
        const cover = (0.09 + 0.91 * f.clump) * (1 - verge);
        const grass = verge * (0.22 + 0.64 * vergeGrowth(x, z, bank)) + (1 - verge) * (0.12 + f.birch * 0.38 + fringe * 0.25);
        const kind = u < cover ? (u < cover * fern ? 2 : 0) : u < cover + (1 - cover) * grass ? 1 : -1;
        if (kind < 0) continue;
        // Blueberry spreads in mats, wider than it is tall.
        const k = (kind ? 0.8 : 0.85 + f.clump * 0.56) + r() * 0.8;
        const height = kind === 0 ? 0.58 + f.clump * 0.55 - 0.28 * f.pine
          : kind === 2 ? 0.72 + 0.64 * fringe * f.clump : 1;
        scale.set(k, height * (0.65 + r() * 0.85), k);
        q.setFromAxisAngle(axis, r() * Math.PI * 2);
        const c = floorColor(stage, f, new THREE.Color());
        if (kind === 1) {
          // Keep the crossed blades low and narrow enough for a bare shoulder.
          scale.multiplyScalar(0.61);
          c.lerp(grassColor, 0.48);
        } else if (kind === 0) {
          c.multiplyScalar(0.89 + 0.45 * f.clump + 0.22 * (k - 1.4));
        } else if (kind === 2) {
          c.lerp(fernColor, 0.65);
          scale.y *= 0.78 + 0.32 * f.birch;
        }
        scale.y *= (1 - 0.36 * bank) * (1 - 0.56 * verge);
        if (!lite) {
          const variant = cellNoise(Math.floor(x * 13), Math.floor(z * 13));
          const dry = kind === 2 ? f.birch < 0.35 : f.pine * 0.82 + bank * 0.36 + f.open * 0.23 > 0.47;
          rows[kind]!.push(Math.floor(variant * HERB_ROWS / 2) + (dry ? HERB_ROWS / 2 : 0));
          if (dry && kind !== 2) {
            scale.y *= kind ? 1.24 : 0.88;
            c.lerp(heather, kind ? 0.55 : 0.24);
          }
        }
        at.set(x, stage.heightAt(x, z) - 0.015, z);
        lists[kind]!.push({ m: new THREE.Matrix4().compose(at, q, scale), c: c.multiplyScalar(TIPS) });
      }
    }
  }
  const plants = lite ? outsideCar(groundPlantMaterial()) : groundPlantMaterial(false, true);
  return lists.flatMap((list, kind) => {
    if (!list.length) return [];
    const inst = new THREE.InstancedMesh(geos[kind], plants, list.length);
    list.forEach((t, i) => {
      inst.setMatrixAt(i, t.m);
      inst.setColorAt(i, t.c);
    });
    inst.receiveShadow = true;
    if (lite) return tiled(inst, GROUND_TILE);
    const tiles = tiled(inst, 40);
    for (const m of tiles) {
      m.userData.detailRange = 62;
      m.userData.grassOffset = herbOffsets(m.userData.source, rows[kind]!);
    }
    return swayed(tiles, { height: 1, flexibility: 0.36, tremble: 0, fade: 62 });
  });
}

/** How far apart along the road, and how far from its edge, the bushes under the trees stand. */
const BUSH_STEP = lite ? 4 : 1.5;
const BUSH_NEAR = 2.6;
const BUSH_FAR = 15;

/**
 * The bushes under the trees (graphics only): low leafy bushes, saplings a couple of metres tall and
 * young spruces, thickest where the forest floor's own clumps are.
 */
function buildBushes(stage: Stage, keep: (s: number) => boolean, exposureAt: BankExposure, contacts?: ContactShade): THREE.InstancedMesh[] {
  const r = rng(89);
  const up = new THREE.Vector3(0, 1, 0);
  const wood = 0x7d7468;
  const bush: TreePart[] = [[0, 0.45, 0, 0.6], [0.45, 0.35, 0.2, 0.5], [-0.3, 0.4, -0.4, 0.5], [-0.1, 0.75, 0.3, 0.45]].flatMap(([x, y, z, radius]) => [
    { geo: stick(new THREE.Vector3(), new THREE.Vector3(x, y, z).normalize(), Math.hypot(x!, y!, z!), 0.02, 3), color: wood },
    leafClump(new THREE.Vector3(x, y, z), radius!, r, 5),
  ]);
  const sapling: TreePart[] = [
    { geo: stick(new THREE.Vector3(), up, 2.1, 0.03, 4), color: wood },
    ...[[0.25, 1.0, 0.1, 0.5], [-0.2, 1.45, -0.2, 0.5], [0.05, 1.95, 0.15, 0.45], [0, 2.4, 0, 0.35]].map(([x, y, z, radius]) => leafClump(new THREE.Vector3(x, y, z), radius!, r, 5)),
  ];
  const kinds = [
    { geo: treeGeometry(bush), mat: new TintMaterial() as THREE.Material, size: [0.8, 1.7], sway: { height: 1.8 } },
    { geo: treeGeometry(sapling), mat: new TintMaterial() as THREE.Material, size: [0.7, 1.5], sway: { height: 4 } },
    { geo: spruce(false, false), mat: treeMaterial(), size: [0.12, 0.3], sway: { ...CONIFER_SWAY, height: 3 } },
  ];
  const lists: { m: THREE.Matrix4; c: THREE.Color }[][] = kinds.map(() => []);
  const colors = leafColors(stage);
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (let s = 0; s < stage.length; s += BUSH_STEP) {
    if (!keep(s)) continue;
    const p = stage.poseAt(s);
    const hw = stage.widths[Math.min(stage.widths.length - 1, Math.round(s))]! / 2;
    for (const side of [-1, 1]) {
      // More of them near the road than far in, where the trees hide them.
      const off = hw + BUSH_NEAR + (BUSH_FAR - BUSH_NEAR) * r() ** 2.25;
      const x = p.x + Math.cos(p.heading) * side * off + (r() - 0.5) * BUSH_STEP;
      const z = p.z - Math.sin(p.heading) * side * off + (r() - 0.5) * BUSH_STEP;
      const hit = stage.roadAt(x, z);
      const edge = hit.d - hit.width / 2;
      const u = r();
      if (edge < BUSH_NEAR || !stage.wooded(hit.s, hit.side, edge) || stage.clearAt(x, z) > 0 || stage.inStream(x, z) || stage.waterAt(x, z) !== null) continue;
      const f = floorAt(stage, x, z, hit.s);
      // Leave more space below the high crowns of pine stands.
      if (u > (0.28 + 0.72 * f.clump - 0.22 * f.open) * (1 - 0.46 * f.pine)) continue;
      // Leafy where the birches are, young spruces under the conifers.
      const kind = r() < 0.25 + 0.6 * f.birch ? (r() < 0.6 ? 0 : 1) : r() < 0.7 ? 2 : 0;
      const k = kinds[kind]!.size[0]! + r() * (kinds[kind]!.size[1]! - kinds[kind]!.size[0]!);
      // Broad, uneven thickets in the lush patches, with low growth at their margins.
      const thicket = smooth(8, 3, edge) * f.clump;
      const spread = kind === 0 ? 0.95 + f.clump * 0.65 + 0.48 * thicket : 1;
      const height = kind === 0 ? 0.43 + 0.37 * thicket + (0.42 * thicket - 0.16) * f.pine : 1;
      scale.set(k * spread, height * k * (0.75 + r() * 0.55), k);
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const c = new THREE.Color(colors[Math.floor(r() * colors.length)]!).multiplyScalar(0.7 + r() * 0.25);
      // Bring the low, non-colliding bushes forward in leafy patches. Keep
      // saplings and their collision positions independent of this dressing.
      at.set(x, 0, z);
      if (kind === 0 && edge < 6 && hit.way < 0) {
        const reach = Math.min(edge - 1.45, 2.6) * vergeGrowth(x, z);
        const bx = x - Math.cos(p.heading) * side * reach;
        const bz = z + Math.sin(p.heading) * side * reach;
        const bank = stage.roadAt(bx, bz);
        if (bank.way < 0 && bank.d > bank.width / 2 + 1.4 && !stage.clearAt(bx, bz) && !stage.inStream(bx, bz)
            && stage.waterAt(bx, bz) === null) {
          at.set(bx, 0, bz);
          scale.x = Math.min(scale.x, bank.d - bank.width / 2);
          scale.z = Math.min(scale.z, bank.d - bank.width / 2);
        }
      }
      if (kind === 0) {
        const bank = stage.roadAt(at.x, at.z);
        scale.z = Math.min(k * (1 + 0.38 * thicket), bank.d - bank.width / 2);
        scale.y *= (1 + 0.32 * thicket) * (1 - 0.3 * exposureAt(bank));
      }
      at.y = stage.heightAt(at.x, at.z) - 0.05;
      lists[kind]!.push({ m: new THREE.Matrix4().compose(at, q, scale), c });
    }
  }
  // All shrubs share the existing leaf batch.
  const shade = rng(131);
  const shrub = (x: number, z: number, size: number) => {
    const hit = stage.roadAt(x, z);
    if (!keep(hit.s) || hit.d < hit.width / 2 + size || stage.inHouse(x, z, size)) return;
    at.set(x, stage.sceneryHeightAt(x, z) - 0.12, z);
    scale.set(size, size * 0.9, size);
    q.setFromAxisAngle(up, shade() * 6.28);
    lists[0]!.push({ m: new THREE.Matrix4().compose(at, q, scale), c: new THREE.Color(0x91af58).multiplyScalar(0.65 + shade() * 0.3) });
  };
  // Seed by position so thinning a stand does not move neighbouring shrubs.
  // Keep pine floors more open than mixed woodland.
  if (!lite) for (const t of stage.trunks) {
    if (t.hidden) continue;
    const x = Math.round(t.x * 10), z = Math.round(t.z * 10);
    const draw = cellNoise(x + 73, z);
    if (draw > 0.43) continue;
    const hit = stage.project(t.x, t.z);
    if (hit.d > 14) continue;
    const f = floorAt(stage, t.x, t.z, hit.s);
    if (draw > (0.25 + 0.18 * f.clump) * (1 - 0.62 * f.pine)) continue;
    const bx = t.x + 2 * cellNoise(x, z + 29) - 1;
    const bz = t.z + 2 * cellNoise(x + 31, z) - 1;
    if (stage.waterAt(bx, bz) !== null || stage.inStream(bx, bz) || stage.clearAt(bx, bz)) continue;
    shrub(bx, bz, 0.48 + cellNoise(x, z + 53) * (1.05 + 0.48 * (1 - f.pine)));
  }
  // Clip only decorative shrubs after sampling, so a wall never changes
  // the random sequence or the positions of collidable saplings.
  const walls = stage.props.flatMap(p => p.wall ? [{
    x: p.x, z: p.z, half: p.wall.length / 2, c: Math.cos(p.yaw), sn: Math.sin(p.yaw),
  }] : []);
  if (walls.length) lists[0] = lists[0]!.filter(({ m }) => {
    scale.setFromMatrixScale(m);
    const radius = 0.3 + 0.85 * Math.max(scale.x, scale.z);
    return !walls.some(w => {
      const dx = m.elements[12] - w.x, dz = m.elements[14] - w.z;
      const beyond = Math.max(0, Math.abs(dx * w.sn + dz * w.c) - w.half);
      return (dx * w.c - dz * w.sn) ** 2 + beyond ** 2 < radius ** 2;
    });
  });
  return lists.flatMap((list, kind) => {
    if (!list.length) return [];
    const inst = new THREE.InstancedMesh(kinds[kind]!.geo, kinds[kind]!.mat, list.length);
    list.forEach((t, i) => {
      inst.setMatrixAt(i, t.m);
      if (kind < 2) inst.setColorAt(i, t.c);
      if (contacts && kind === 0) {
        const e = t.m.elements;
        const radius = Math.hypot(e[0], e[2]);
        contacts.add(e[12], e[14], 1.23 * radius, 0.52);
        contacts.add(e[12] + 0.45 * e[0] + 0.2 * e[8], e[14] + 0.45 * e[2] + 0.2 * e[10], 0.74 * radius, 0.41);
      }
    });
    inst.castShadow = inst.receiveShadow = true;
    const tiles = swayed(tiled(inst), kinds[kind]!.sway);
    // The bushes let the car through; the saplings and young spruces fall to the car (buildBarriers).
    if (kind > 0) for (const m of tiles) m.userData.sapling = true;
    return tiles;
  });
}

/**
 * Tall uncut grass on the meadows, from the fence out to the corridor's edge (graphics only): tufts of blades leaning out from their
 * foot, straw-coloured with green patches, darker at the foot. The ground under them is the meadow colour beyond.
 */
function buildMeadows(stage: Stage, keep: (s: number) => boolean): THREE.InstancedMesh[] {
  const r = rng(71);
  const geo = tuft(r, 14, 0.5, 0.5, 0.05, 0.2, 0.3);

  const straw = stage.def.autumn ? AUTUMN_STRAW : STRAW;
  const green = new THREE.Color(MEADOW_GREEN);
  const tufts: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (const lm of stage.landmarks.filter(isMeadow)) {
    for (let s = lm.from; s < lm.to; s += TUFT_STEP) {
      if (!keep(s)) continue;
      const p = stage.poseAt(s);
      const [lx, lz] = [Math.cos(p.heading) * lm.side, -Math.sin(p.heading) * lm.side];
      const hw = stage.widths[Math.min(stage.widths.length - 1, Math.round(s))]! / 2;
      // Only beyond the fence, seen from the road: the verge inside it is mown.
      const fringe = FENCE_OFFSET + 1;
      for (let off = hw + fringe + r() * TUFT_STEP; off < STAGE_CORRIDOR; off += TUFT_STEP) {
        const x = p.x + lx * off + (r() - 0.5) * TUFT_STEP;
        const z = p.z + lz * off + (r() - 0.5) * TUFT_STEP;
        // Thinning out where the meadow begins and ends and towards the corridor's edge, where the ring's meadow colour
        // takes over, and none on the stage's own road, crossing roads or water.
        if (r() > (stage.areaAt(s, lm.side)?.t ?? 0) * (1 - 0.8 * smooth(25, STAGE_CORRIDOR, off))) continue;
        const hit = stage.roadAt(x, z);
        if (hit.d < hit.width / 2 + 2 || stage.waterAt(x, z) !== null) continue;
        const k = 0.9 + r() * 0.5;
        scale.set(k, 0.8 + r() * 0.5, k);
        q.setFromAxisAngle(axis, r() * Math.PI * 2);
        const c = new THREE.Color(straw[Math.floor(r() * straw.length)]!);
        // Green patches a few tens of metres across, in late summer only.
        const patch = Math.sin(x * 0.07 + Math.sin(z * 0.05) * 2) * Math.sin(z * 0.09 + Math.sin(x * 0.04) * 2);
        if (!stage.def.autumn) c.lerp(green, smooth(0.35, 0.7, patch) * (0.6 + r() * 0.4));
        tufts.push({ m: new THREE.Matrix4().compose(at.set(x, stage.heightAt(x, z) - 0.05, z), q, scale), c });
      }
    }
  }
  // Broken clumps rooted in the soil behind the top course. Share the
  // meadow batch and leave its random sequence independent of the walls.
  const sprout = rng(329);
  for (const p of stage.props) {
    if (!p.wall || p.wall.dry || !keep(stage.project(p.x, p.z).s)) continue;
    const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
    for (let a = -p.wall.length / 2; a < p.wall.length / 2; a += 0.12) {
      const { x, z, crown } = wallSection(stage, p, a);
      if (sprout() > 0.56 + 0.38 * Math.sin(3 * x + z)) continue;
      // Keep the blade roots clear of the stones even where the bank drops.
      const depth = 0.33 + sprout() * 0.11;
      at.set(x - depth * c, crown - 0.09, z + depth * sn);
      at.y = Math.min(at.y, stage.heightAt(at.x, at.z) - 0.035);
      scale.set(0.7, 0.17 + sprout() * 0.28, 0.7);
      q.setFromAxisAngle(axis, sprout() * Math.PI * 2);
      tufts.push({ m: new THREE.Matrix4().compose(at, q, scale), c: green.clone().multiplyScalar(0.62 + sprout() * 0.55) });
    }
  }
  if (!tufts.length) return [];
  // With the normals up it shades evenly.
  const inst = new THREE.InstancedMesh(geo, tuftMaterial(), tufts.length);
  tufts.forEach((t, i) => {
    inst.setMatrixAt(i, t.m);
    inst.setColorAt(i, t.c);
  });
  inst.receiveShadow = true;
  return swayed(tiled(inst, GROUND_TILE), { height: 0.8, tremble: 0 });
}

/** Which tree stands at (x, z), at s along the road, for a random number `u` in 0–1: as the forest data's shares. */
function treeKind(stage: Stage, x: number, z: number, s: number, u: number, stand: ReturnType<typeof forestStand>): TreeKind {
  const birch = stand?.birch ?? stage.broadleafAt(x, z, s) ?? (stage.def.autumn ? DECIDUOUS : 0);
  return u < birch ? 'birch' : u < birch + (stand?.pine ?? stage.pineAt(x, z, s) ?? 0) ? 'pine' : 'spruce';
}

/** A tree along the road as drawn, and `fall`: its index in stage.trunks if it is a young one that can snap, else -1. */
type Tree = { x: number; y: number; z: number; scale: number; tall?: number; stand?: ReturnType<typeof forestStand>; fall: number };

/** Only index the strip that can shelter a candidate, including the trees of other species. */
function exposedSpruces<T extends Tree & { room: number }>(all: T[], candidates: T[]) {
  const radius = 7;
  const reach = 25;
  const cells = new Map<string, T[]>();
  for (const t of all) {
    if (t.room < FINE_TREES - radius || t.room > reach + radius) continue;
    const key = Math.floor(t.x / radius) + ',' + Math.floor(t.z / radius);
    const cell = cells.get(key);
    if (cell) cell.push(t);
    else cells.set(key, [t]);
  }
  return new Set(candidates.filter((t) => {
    if (t.room > reach) return false;
    const x = Math.floor(t.x / radius), z = Math.floor(t.z / radius);
    let neighbours = 0;
    for (let i = x - 1; i <= x + 1; i++) for (let j = z - 1; j <= z + 1; j++) {
      const cell = cells.get(i + ',' + j);
      if (!cell) continue;
      for (const other of cell) {
        if (other === t || (other.x - t.x) ** 2 + (other.z - t.z) ** 2 >= radius ** 2) continue;
        if (++neighbours >= 3) return false;
      }
    }
    return true;
  }));
}

/** The trees by the road (`fine`) sway in the wind; the ones behind them stand still. A felled one (barriers.ts) wears `userData.still`. */
function swayedTrees(meshes: THREE.InstancedMesh[], fine: boolean, sway?: Sway, bare = false): THREE.InstancedMesh[] {
  if (!meshes.length) return meshes;
  if (!fine) {
    outsideCar(meshes[0]!.material as THREE.NodeMaterial);
    return meshes;
  }
  const still = meshes[0]!.material instanceof TintMaterial ? new TintMaterial() : cardMaterial(false, bare);
  outsideCar(still as THREE.NodeMaterial);
  for (const m of meshes) m.userData.still = still;
  return swayed(meshes, sway);
}

/** Names on each tile the young trees in it that can snap (`fallIds`, -1 for the rest), so buildBarriers can fell them. */
function fellable(meshes: THREE.InstancedMesh[], trees: { fall: number }[]): THREE.InstancedMesh[] {
  for (const m of meshes) {
    m.userData.fallKind = 'tree';
    m.userData.fallIds = (m.userData.source as number[]).map((n) => trees[n]!.fall);
  }
  return meshes;
}

/** Pines in the shape `geo`, as tall as the spruces around them. */
function buildPines(trees: (Tree & { room: number })[], geo: THREE.BufferGeometry, fine: boolean, winter: boolean, local: boolean): THREE.Group {
  const group = new THREE.Group();
  const pines = new THREE.InstancedMesh(geo, treeMaterial(winter && fine, local), trees.length);
  const mat = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  trees.forEach((t, i) => {
    // Keep variation tied to the stem when another tree changes age class.
    const phase = cellNoise(Math.floor(t.x * 13), Math.floor(t.z * 13));
    const spread = 0.96 - 0.18 * (t.stand?.competition ?? 0);
    const width = Math.min(t.scale * spread, (t.room - 0.25) / 2.2);
    const height = t.tall ?? t.scale;
    scale.set(width, t.stand ? height : height * (0.95 + phase * 0.15), width * (0.83 + 0.17 * phase));
    q.setFromAxisAngle(up, phase * Math.PI * 2);
    pines.setMatrixAt(i, mat.compose(pos.set(t.x, t.y - 0.2, t.z), q, scale));
  });
  pines.castShadow = true;
  pines.receiveShadow = true;
  group.add(...swayedTrees(fellable(tiled(pines, TREE_TILE), trees), fine, CONIFER_SWAY));
  return group;
}

/** The birches' and aspens' crown colours with leaves on. */
function leafColors(stage: Stage): number[] {
  return stage.def.autumn ? AUTUMN_LEAVES : SUMMER_LEAVES;
}

/**
 * Birches and aspens: a slim white trunk and, by the road (`fine`), a forked crown of leafy clumps; behind them a rounded
 * crown of three sprays; or the `bare` boughs of winter. One colour per tree from `colors`.
 */
function buildBroadleaf(trees: Tree[], colors: number[], bare: boolean, fine: boolean): THREE.Group {
  const group = new THREE.Group();
  // The leaves are white and take the tree's colour per instance; the trunk and boughs keep their own.
  const leafy = !bare && fine && !lite;
  // Keep the ten distant cards but break the outline on both sides.
  const clumps = rng(71);
  const far: TreePart[] = [
    leafClump(new THREE.Vector3(-0.15, 5.43, 0.18), 1.69, clumps, 5, 0.73),
    leafClump(new THREE.Vector3(0.86, 4.28, 0.26), 1.26, clumps, 3, 0.36),
    leafClump(new THREE.Vector3(-0.81, 4.05, -0.46), 1.07, clumps, 2, 0.42),
  ];
  const crown: TreePart[] = bare ? bareCrown(fine && !lite, fine) : leafy ? [] : far;
  // Older, fissured bark gives way to white paper above the root flare.
  const birchShade = (x: number, y: number, z: number) => y < 0.1 ? 0.15 : y < 1 ? 0.56 + 0.26 * Math.sin(x * 23 + z * 14) : 1;
  const parts: TreePart[] = [{ geo: trunk('birch', fine, bare), color: 0xfffdf7, shade: birchShade, card: BIRCH_WOOD }, ...crown];
  const broadleaf = new THREE.InstancedMesh(treeGeometry(parts), bare ? cardMaterial(false, true) : new TintMaterial(), trees.length);
  // The leafy crowns are their own meshes, one per stretch, not stretched upwards with the trunk, or their round
  // clumps would turn into tall ovals.
  const crowns = leafy ? CROWN_STRETCHES.map(() => [] as { m: THREE.Matrix4; c: THREE.Color; fall: number }[]) : null;
  const mat = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const r = rng(61);
  trees.forEach((t, i) => {
    // Birches are slimmer and taller than the spruces they stand among.
    scale.set(t.scale * 0.9, t.stand && t.tall ? t.tall : (t.tall ?? t.scale) * (0.95 + r() * 0.3), t.scale * 0.9);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    pos.set(t.x, t.y - 0.2, t.z);
    mat.compose(pos, q, scale);
    broadleaf.setMatrixAt(i, mat);
    if (bare) return;
    color.setHex(colors[Math.floor(r() * colors.length)]!).multiplyScalar(0.9 + r() * 0.15);
    // Small local groups of cooler and warmer trees. Keep the same random
    // sequence so the next tree retains its existing height and rotation.
    const warmth = 0.065 * Math.sin(t.x * 0.17 + t.z * 0.08) + 0.04 * Math.sin(t.z * 2.3);
    color.r *= 1 + warmth;
    color.b *= 1 - warmth;
    broadleaf.setColorAt(i, color);
    if (!crowns) return;
    // The nearest stretch, and what is left of the tree's own stretched upwards: a little at most.
    const stretch = scale.y / scale.x;
    const v = CROWN_STRETCHES.reduce((best, s, k) => (Math.abs(s - stretch) < Math.abs(CROWN_STRETCHES[best]! - stretch) ? k : best), 0);
    // Vary the oval independently of the trunk. Keep the same height and
    // orientation so the branch sockets follow the bend of the parent stem.
    const oval = cellNoise(Math.round(t.x * 11), Math.round(t.z * 11)) - 0.5;
    scale.set(scale.x * (0.93 + 0.14 * oval), scale.y / CROWN_STRETCHES[v]!, scale.z * (0.93 - 0.14 * oval));
    crowns[v]!.push({ m: new THREE.Matrix4().compose(pos, q, scale), c: color.clone(), fall: t.fall });
  });
  broadleaf.castShadow = true;
  broadleaf.receiveShadow = true;
  group.add(...swayedTrees(fellable(tiled(broadleaf), trees), fine, undefined, bare));
  crowns?.forEach((list, v) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(treeGeometry(leafyCrown(CROWN_STRETCHES[v]!)), new TintMaterial(), list.length);
    list.forEach((c, i) => {
      inst.setMatrixAt(i, c.m);
      inst.setColorAt(i, c.c);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    group.add(...swayedTrees(fellable(tiled(inst, TREE_TILE), list), fine));
  });
  return group;
}

/**
 * The water surface in each ford: a rectangle across the road, a little above the stone bed, so the wheels
 * sink into the water. The stream bed outside the road is the same dip in the terrain.
 */
function buildWater(stage: Stage, keep: (s: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  const mat = waterMaterial(stage, { color: 0x4f8fa8, transparent: true, opacity: 0.78 });
  for (let i = 0; i < stage.surfaces.length; i++) {
    if (stage.surfaces[i] !== 'water' || stage.surfaces[i - 1] === 'water' || !keep(i)) continue;
    let j = i;
    let y = Infinity;
    while (stage.surfaces[j + 1] === 'water') y = Math.min(y, stage.ys[j++]!);
    const mid = stage.poseAt((i + j) / 2);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(18, j - i + 12).rotateX(-Math.PI / 2), mat);
    plane.position.set(mid.x, Math.min(y, stage.ys[j]!) + 0.3, mid.z);
    plane.rotation.y = mid.heading;
    plane.receiveShadow = true;
    group.add(plane);
    i = j;
  }
  return group;
}

/**
 * The ground beyond the ring, out past the camera's reach: the ring's heights carried on, a little lower so the
 * ring covers it. A flat plane there left the ring of a higher stretch hanging over it as a cut-off plateau.
 */
function buildOuter(stage: Stage, minX: number, maxX: number, minZ: number, maxZ: number, forest: number, keep: (s: number) => boolean): THREE.Mesh {
  const x0 = minX - OUTER;
  const z0 = minZ - OUTER;
  const nx = Math.ceil((maxX - minX + 2 * OUTER) / OUTER_STEP);
  const nz = Math.ceil((maxZ - minZ + 2 * OUTER) / OUTER_STEP);
  const count = (nx + 1) * (nz + 1);
  const near = new Int32Array(count).fill(-1);
  const dist = new Float32Array(count).fill(Infinity);
  const offer = (v: number, k: number) => {
    const d = Math.hypot(x0 + (v % (nx + 1)) * OUTER_STEP - stage.xs[k]!, z0 + Math.floor(v / (nx + 1)) * OUTER_STEP - stage.zs[k]!);
    if (d < dist[v]!) [dist[v], near[v]] = [d, k];
  };
  // Out to past the ring, the nearest road sample as the ring finds it, so their heights agree where they meet.
  const reach = Math.ceil(RING / OUTER_STEP) + 2;
  for (let k = 0; k < stage.xs.length; k += 4) {
    const ci = Math.round((stage.xs[k]! - x0) / OUTER_STEP);
    const cj = Math.round((stage.zs[k]! - z0) / OUTER_STEP);
    for (let j = Math.max(0, cj - reach); j <= Math.min(nz, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(nx, ci + reach); i++) offer(j * (nx + 1) + i, k);
    }
  }
  // Beyond, two sweeps hand each vertex's nearest road sample on to its neighbours (a chamfer distance transform).
  for (const dir of [1, -1]) {
    for (let n = 0; n < count; n++) {
      const v = dir > 0 ? n : count - 1 - n;
      const i = v % (nx + 1);
      for (const [di, dj] of [[-1, 0], [-1, -1], [0, -1], [1, -1]] as const) {
        const [ui, uj] = [i + di * dir, Math.floor(v / (nx + 1)) + dj * dir];
        if (ui < 0 || ui > nx || uj < 0 || uj > nz) continue;
        const k = near[uj * (nx + 1) + ui]!;
        if (k >= 0) offer(v, k);
      }
    }
  }
  const ys = new Float32Array(count);
  for (let v = 0; v < count; v++) ys[v] = stage.outerHeight(x0 + (v % (nx + 1)) * OUTER_STEP, z0 + Math.floor(v / (nx + 1)) * OUTER_STEP, near[v]!, dist[v]!).y;
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const [i, j] = [v % (nx + 1), Math.floor(v / (nx + 1))];
    let y = ys[v]!;
    // Under and along the ring, no steeper than OUTER_GRADE up from the neighbours: where two stretches of road meet
    // the scenery steps by tens of metres, and a cell across the step would rise through the ring's steeper slope.
    if (dist[v]! < RING + 1.5 * OUTER_STEP) {
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          if (i + di >= 0 && i + di <= nx && j + dj >= 0 && j + dj <= nz) y = Math.min(y, ys[v + dj * (nx + 1) + di]! + OUTER_GRADE * OUTER_STEP * Math.hypot(di, dj));
        }
      }
    }
    // Deep where every cell around lies under the ring, so it never shows through a crest; just under it elsewhere.
    const sink = dist[v]! < RING - 1.5 * OUTER_STEP && keep(near[v]!) ? 30 : OUTER_SINK;
    positions.set([x0 + i * OUTER_STEP, y - sink, z0 + j * OUTER_STEP], v * 3);
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const v = j * (nx + 1) + i;
      idx.push(v, v + nx + 1, v + 1, v + 1, v + nx + 1, v + nx + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const outer = new THREE.Mesh(geo, forestFloor(stage, { color: forest }));
  outer.receiveShadow = true;
  return outer;
}

/**
 * Coarse terrain from the corridor's edge out to RING, finer than the ground beyond it (buildOuter), which it
 * covers. Beyond the corridor the height continues from the corridor's edge: the bank slope levels
 * out and the hills go on, but lakes stay flat. Only quads reaching outside the corridor are kept. With far land the
 * ring ends where that takes over.
 */
function buildRing(stage: Stage, cx0: number, cz0: number, w: number, h: number, floor: FloorColor, keep: (s: number) => boolean, trackReach: number, far: FarLand | null, landscape: Landscape, profile?: StageProfile): THREE.Group {
  const ring = far ? FAR_FROM : RING;
  const x0 = cx0 - ring;
  const z0 = cz0 - ring;
  const nx = Math.ceil((w + 2 * ring) / RING_STEP);
  const nz = Math.ceil((h + 2 * ring) / RING_STEP);
  const group = new THREE.Group();
  const data = landscape.ring ??= makeRing(stage, x0, z0, nx, nz, ring, floor, keep, far, group, profile);
  const { positions, colors, index, idx } = data;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (data.field) geo.setAttribute('fieldWeight', new THREE.BufferAttribute(data.field, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  // One mesh per tile, sharing the vertices, so the ones out of sight are culled.
  const quads = new Map<string, number[]>();
  for (let q = 0; q < idx.length; q += 6) {
    const v = idx[q]! * 3;
    const key = `${Math.floor(positions[v]! / TILE)},${Math.floor(positions[v + 2]! / TILE)}`;
    let tile = quads.get(key);
    if (!tile) quads.set(key, (tile = []));
    tile.push(...idx.slice(q, q + 6));
  }
  const ringMat = forestFloor(stage, { vertexColors: true });
  const meshes = [...quads.values()].map((tile) => {
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
    g.setIndex(tile);
    // Its own vertices only: computeBoundingSphere would take every vertex of the shared buffer.
    g.boundingSphere = new THREE.Sphere().setFromPoints(tile.map((v) => new THREE.Vector3().fromArray(positions, v * 3)));
    const mesh = new THREE.Mesh(g, ringMat);
    mesh.receiveShadow = true;
    mesh.name = TILE_NAME;
    return mesh;
  });

  group.add(...meshes);
  profile?.lap('ringGround', group);
  const tiles = data.trees.map((tile) => {
    const trees = [];
    for (let i = 0; i < tile.length; i += 7) {
      trees.push({ x: tile[i], y: tile[i + 1], z: tile[i + 2], scale: tile[i + 3], tall: tile[i + 4], color: tile[i + 5], kind: ringSpecies[tile[i + 6]] });
    }
    return trees;
  });
  group.userData.trees = tiles.flat().map((t): SkyTree => ({ x: t.x, y: t.y, z: t.z, scale: t.scale, height: t.tall * EDGE_TOP }));
  profile?.lap('ringTrees', group);
  /** The ring's surface at (x, z), interpolated as its triangles are; null outside it. */
  const ringY = (x: number, z: number) => {
    const fx = (x - x0) / RING_STEP;
    const fz = (z - z0) / RING_STEP;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return null;
    const v = j * (nx + 1) + i;
    const [a, b, d, e] = [v, v + 1, v + nx + 1, v + nx + 2].map((u) => (index[u]! < 0 ? NaN : positions[index[u]! * 3 + 1]!)) as [number, number, number, number];
    const u = fx - i;
    const w = fz - j;
    const y = u + w <= 1 ? a + (b - a) * u + (d - a) * w : e + (d - e) * (1 - u) + (b - e) * (1 - w);
    return Number.isNaN(y) ? null : y;
  };
  group.add(buildRibbons(stage, ringY, keep));
  const unpaved = buildUnpavedWays(stage, ringY, keep, trackReach);
  if (unpaved) group.add(unpaved);
  const paved = buildPavedWays(stage, ringY, keep);
  if (paved) group.add(paved);
  profile?.lap('crossingRoadsAndStreams', group);
  const looks = edgeLooks(!!stage.def.winter, !lite);
  const m = new THREE.Matrix4();
  const tc = new THREE.Color();
  for (const tile of tiles) {
    for (const { kind, geo, mat } of looks) {
      const trees = tile.filter((t) => t.kind === kind);
      if (!trees.length) continue;
      const inst = new THREE.InstancedMesh(geo, mat, trees.length);
      trees.forEach((t, i) => {
        const breadth = 1.46 + 0.41 * Math.sin(t.x + t.z);
        m.makeScale(t.scale * breadth, t.tall, t.scale * breadth);
        // A slight, varying lean breaks up the identical edge silhouettes.
        m.elements[4] = t.tall * 0.055 * Math.sin(t.z);
        m.elements[6] = t.tall * 0.055 * Math.cos(t.x);
        inst.setMatrixAt(i, m.setPosition(t.x, t.y, t.z));
        inst.setColorAt(i, tc.setHex(t.color));
      });
      inst.computeBoundingSphere();
      inst.name = TILE_NAME;
      group.add(inst);
    }
  }
  profile?.lap('ringTrees', group);
  return group;
}

const ringSpecies: TreeKind[] = ['spruce', 'pine', 'birch'];

/** Keep the original precision for crossing road heights, tile bounds and sky shading. */
function makeRing(stage: Stage, x0: number, z0: number, nx: number, nz: number, ring: number, floor: FloorColor, keep: (s: number) => boolean, far: FarLand | null, group: THREE.Group, profile?: StageProfile): RingData {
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
    return { y, a, wooded: (!a || a.lm.kind === 'lake') && stage.wooded(edge.s, edge.side, d - STAGE_CORRIDOR, d) && !stage.clearAt(x, z) && roadEdge(x, z) > 3 };
  };
  const index = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
  const positions: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  const area = new THREE.Color();
  const field = hasFields(stage) ? [] as number[] : undefined;
  const wooded = new Uint8Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const v = j * (nx + 1) + i;
      const d = dist[v]!;
      if (d > ring + RING_STEP || !keep(near[v]!)) continue; // near[v] is a road sample, one per metre
      const x = x0 + i * RING_STEP;
      const z = z0 + j * RING_STEP;
      const { y: out, a, wooded: w } = heightOut(x, z, near[v]!, d);
      const y = d <= STAGE_CORRIDOR ? Math.min(stage.heightAt(x, z), bed(x, z)) : out;
      wooded[v] = w ? 1 : 0;
      field?.push(a?.lm.kind === 'field' ? a.t : 0);
      floor(x, z, near[v]!, c);
      if (!stage.def.winter && a && a.lm.kind !== 'lake') c.lerp(area.setHex((stage.def.autumn ? AUTUMN_AREA : AREA)[areaKey(a.lm)]!), a.t);
      if (!stage.def.winter && a?.lm.kind === 'field') fieldTone(c, x, z, a.t);
      positions.push(x, y, z);
      colors.push(c.r, c.g, c.b);
      index[v] = positions.length / 3 - 1;
    }
  }
  // How far each vertex inside the corridor is sunk: only as much as keeps the ring's triangles under its finer ground, so
  // that no step shows where the corridor ends.
  const sink = new Float32Array((nx + 1) * (nz + 1));
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const v = j * (nx + 1) + i;
      const q = [v, v + 1, v + nx + 1, v + nx + 2];
      if (q.some((u) => index[u]! < 0) || q.every((u) => dist[u]! <= STAGE_CORRIDOR - RING_STEP)) continue;
      const inside = q.filter((u) => dist[u]! <= STAGE_CORRIDOR);
      let open = inside.length < 4;
      for (let n = inside.length ? 0 : 25; n < 25; n++) {
        const [fx, fz] = [(n % 5) / 4, Math.floor(n / 5) / 4];
        const [x, z] = [x0 + (i + fx) * RING_STEP, z0 + (j + fz) * RING_STEP];
        const { d } = stage.project(x, z);
        // The corridor can end between four corners that all lie inside it: within a sample's reach and a grid cell of here.
        if (d > STAGE_CORRIDOR - 3) open = true;
        if (d > STAGE_CORRIDOR) continue;
        const share = fx + fz <= 1 ? [1 - fx - fz, fx, fz, 0] : [0, 1 - fz, 1 - fx, fx + fz - 1];
        const y = q.reduce((sum, u, k) => sum + share[k]! * positions[index[u]! * 3 + 1]!, 0);
        const held = q.reduce((sum, u, k) => sum + (dist[u]! <= STAGE_CORRIDOR ? share[k]! : 0), 0);
        const need = Math.min(RING_SINK, (y - stage.heightAt(x, z) + 0.1) / Math.max(held, 0.25));
        for (const u of inside) sink[u] = Math.max(sink[u]!, need);
      }
      if (!open) continue;
      const [a, b, d, e] = q.map((u) => index[u]!) as [number, number, number, number];
      idx.push(a, d, b, b, d, e);
    }
  }
  sink.forEach((s, v) => s && (positions[index[v]! * 3 + 1] -= s));
  profile?.lap('ringGround', group);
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
        if (d < STAGE_CORRIDOR + 0.5) continue;
        const stand = forestStand(stage, x, z, k);
        const keep = (stand?.cover ?? stage.forestAt(x, z, k, d)) * (1 - 0.6 * smooth(150, EDGE_FOREST, d));
        if (r() > keep || stage.clearAt(x, z) || roadEdge(x, z) < 2.5) continue;
        const kind = treeKind(stage, x, z, k, r(), stand);
        const colors = kind === 'birch' && !winter ? leaves : winter ? TONES.slice(0, 3) : TONES;
        const color = colors[Math.floor(r() * colors.length)]!;
        const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
        let tile = tiles.get(key);
        if (!tile) tiles.set(key, (tile = []));
        // As tall as the laser data's tallest trees where there is data, most a little lower, as along the road.
        const thick = 0.8 + r() * 0.8;
        const h = stand?.height ?? stage.treeHeightAt(x, z, k);
        const tall = h === null ? thick : Math.max(0.4, (h / EDGE_TOP) * (0.7 + r() * 0.35));
        const ground = heightOut(x, z, k, d);
        // Not out on a lake: inside a map lake's shoreline, or under the water of one along the road (render/landmarks.ts).
        if (stage.lakes ? stage.lakeAt(x, z) && ground.y < stage.lakeAt(x, z)!.y : ground.a?.lm.kind === 'lake' && ground.y < stage.lakeSurface.get(ground.a.lm)! + 0.3) continue;
        tile.push(x, ground.y - 0.4, z, Math.min(thick, tall), tall * standHeight(x, z), color, ringSpecies.indexOf(kind));
      }
    }
  }
  profile?.lap('ringTrees', group);
  return {
    field: field && new Float32Array(field),
    far: !!far, index, positions: new Float64Array(positions), colors: new Float32Array(colors), idx: new Uint32Array(idx),
    trees: Array.from(tiles.values(), (tile) => new Float64Array(tile)),
  };
}

/** The roads on the map and the streams, as lines of points with a width and a colour. */
const ribbons = (stage: Stage) => [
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
/** A way's road height `f` of the way from its point i to the next. */
const profile = (ys: Float32Array, i: number, f: number) => ys[Math.min(i, ys.length - 1)]! + ((ys[Math.min(i + 1, ys.length - 1)]! - ys[Math.min(i, ys.length - 1)]!) * f);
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

/**
 * The crossing roads and streams beyond the corridor, and the roads that carry on from them, where the coarse ring is
 * the ground: a ribbon a little above the ring's surface (or the scenery's exact height where that is higher), so they
 * go on into the distance.
 */
function buildRibbons(stage: Stage, ringY: (x: number, z: number) => number | null, keep: (s: number) => boolean): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const water: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const verge = new THREE.Color(stage.def.winter ? COLORS.snowbank! : stage.def.autumn ? AUTUMN_VERGE : VERGE);
  for (const sp of ribbons(stage)) {
    c.setHex(sp.color);
    /** The previous row's first vertex, or -1 where the ribbon breaks. */
    let prev = -1;
    const p = sp.points;
    for (let i = 0; i + 1 < p.length; i++) {
      const len = Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z);
      const n = Math.max(1, Math.ceil(len / 2));
      const dx = (p[i + 1]!.x - p[i]!.x) / len;
      const dz = (p[i + 1]!.z - p[i]!.z) / len;
      for (let k = i ? 1 : 0; k <= n; k++) {
        const x = p[i]!.x + dx * len * (k / n);
        const z = p[i]!.z + dz * len * (k / n);
        const hit = stage.project(x, z);
        // From a little inside the corridor, on its ground, so the ribbon covers the corridor's stepped edge.
        if (hit.d < STAGE_CORRIDOR - 4 || !keep(hit.s) || (hit.d >= STAGE_CORRIDOR && ringY(x, z) === null)) {
          prev = -1;
          continue;
        }
        // Across the road from its left: the verge, the road's edge, its middle, its edge, the verge, the verges' outer
        // edges a little lower. Each vertex on whichever ground is higher there and halfway to its neighbours, so the
        // ground never shows through where it slopes or folds across the road.
        const row = [[sp.width / 2 + 1.3, -0.05, verge], [sp.width / 2, 0, c], [0, 0, c], [-sp.width / 2, 0, c], [-sp.width / 2 - 1.3, -0.05, verge]] as const;
        const ground = (off: number) => {
          const gx = x + dz * off;
          const gz = z - dx * off;
          return Math.max(ringY(gx, gz) ?? -Infinity, stage.sceneryHeightAt(gx, gz));
        };
        // A map road lies level across at its own height along (the ring is sunk under it, roadBed), its verges sloping
        // down to the ground where that lies lower.
        const roadY = sp.way >= 0 ? profile(stage.wayProfile(sp.way), i, k / n) : null;
        row.forEach(([off, lift, col], n) => {
          const y =
            roadY !== null
              ? col === verge ? Math.min(roadY, ringY(x + dz * off, z - dx * off) ?? stage.sceneryHeightAt(x + dz * off, z - dx * off)) : roadY
              : Math.max(ground(off), ...[row[n - 1], row[n + 1]].filter((o) => o).map((o) => ground((off + o![0]) / 2)));
          positions.push(x + dz * off, y + 0.08 + lift, z - dx * off);
          colors.push(col.r, col.g, col.b);
          water.push(col === c ? sp.water : 0);
        });
        const v = positions.length / 3 - 5;
        // A stream's real course bends tighter than the ribbon is wide.
        if (prev >= 0) for (let k = 0; k < 4; k++) idx.push(...facingUp(positions, [prev + k, prev + 1 + k, v + k]), ...facingUp(positions, [v + k, prev + 1 + k, v + 1 + k]));
        prev = v;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('water', new THREE.Float32BufferAttribute(water, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  water.forEach((w, v) => w && geo.getAttribute('normal').setXYZ(v, 0, 1, 0)); // flat, as WaterMaterial needs
  const mesh = new THREE.Mesh(geo, waterMaterial(stage, { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, attribute('water', 'float')));
  mesh.receiveShadow = true;
  return mesh;
}

/** A fixed random number in 0–1 per grid point (i, j), the same in each tile that has the point. */
function cellNoise(i: number, j: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function fieldTone(c: THREE.Color, x: number, z: number, weight: number) {
  const furrow = 0.95 + 0.12 * Math.cos(0.65 * z + 0.18 * x + Math.sin(0.15 * x))
    + 0.08 * Math.cos(0.18 * z - 0.21 * x);
  c.multiplyScalar(1 + (furrow - 1) * weight);
}

/** Wheel-track colour per surface: packed snow a shade darker than the rest of the road, gravel and mud darker where the stones are swept away. */
const TRACK: Record<string, (c: THREE.Color) => THREE.Color> = {
  snow: (c) => c.setHex(0xdad9d6),
  gravel: (c) => c.setHex(COLORS.gravel!).multiplyScalar(0.82),
  mud: (c) => c.setHex(COLORS.mud!).multiplyScalar(0.78),
  asphalt: (c) => c.setHex(COLORS.asphalt!).multiplyScalar(0.88),
  water: (c) => c.setHex(COLORS.water!).multiplyScalar(0.85),
};

/** The road's curvature over 6 m (1/m), positive to the left: the corner's centre lies 1 / curvature m to that side. */
function curveAt(stage: Stage, s: number): number {
  const turn = stage.poseAt(Math.min(stage.xs.length - 1, s + 3)).heading - stage.poseAt(Math.max(0, s - 3)).heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn)) / 6;
}

/**
 * A pair entering a narrow snow road cuts in sooner than the one leaving it.
 * Sample the approach and departure separately. Only the baked lane coordinates
 * change, so the two paths still share the same road mesh and shader.
 */
function snowPaths(stage: Stage, s: number, hw: number, bend: number) {
  const centre = unpavedLaneMiddle(hw);
  const approach = (at: number) => unpavedLaneMiddle(stage.widths[Math.max(0, Math.min(stage.widths.length - 1, Math.round(at)))]! / 2);
  const before = approach(s - 7);
  const after = approach(s + 7);
  const split = smooth(0.12, 1.35, Math.abs(after - before));
  const turn = smooth(0.025, 0.095, Math.abs(bend)) * smooth(0, 1, centre);
  const crossing = Math.max(split, turn);
  const stagger = (before - after) * 0.29 * split;
  const cut = Math.sign(bend) * turn * 0.42;
  const wander = 0.13 * Math.sin(s * 0.43) + 0.08 * Math.sin(s * 0.78);
  const middle = stagger + cut + crossing * wander;
  const spacing = centre + split * (before + after - 2 * centre) * 0.32 - turn * 0.21;
  return { middle, spacing: Math.max(0, Math.min(spacing, hw - 1.08 - Math.abs(middle))), crossing };
}

/**
 * The road and its ditches where the stage has fine ground, sharper than the grid can draw them: rows across the road
 * every FINE_ROW m, with close columns over the ditch. FineEdgeMaterial draws the borders between the gravel, the bare
 * earth and the grass from each vertex's distance to them, frayed by a noise: the earth runs from the road's edge to the
 * ditch's far lip, past its lowest point where the ground levels out (at least 0.5 m and at most FINE_LIP m from the
 * edge, smoothed along the road). On winter stages there is no earth: the snowbank runs out into the snow.
 * On the inside of a hairpin tighter than the band the rows end at the corner's centre, like a fan, instead of crossing,
 * and the grid under them fills what they miss.
 */
function buildFineEdge(stage: Stage, keep: (s: number) => boolean, exposureAt: BankExposure, floor: FloorColor, areaColors: Record<string, number>, verge: number, trackReach: number): THREE.Mesh[] {
  // Signed offsets across as [beyond the edge (m) or -1 on the road, fraction of the half width, side]: left ditch
  // (outside in), the road (edge to edge), right ditch (inside out).
  const beyond = FINE_BEYOND.slice(1);
  const n = FINE_BEYOND.length;
  const cols: [number, number, number][] = [
    ...beyond.map((b) => [b, 1, 1] as [number, number, number]).reverse(),
    ...[1, 0.5, 0, -0.5, -1].map((f) => [-1, f, f >= 0 ? 1 : -1] as [number, number, number]),
    ...beyond.map((b) => [b, 1, -1] as [number, number, number]),
  ];
  type Row = { s: number; curve: number; x: number[]; y: number[]; z: number[]; hw: number; lip: [number, number]; bridge: { paved: boolean } | null };
  const winter = !!stage.def.winter;
  const walls = stage.props.flatMap(p => p.wall && !p.wall.dry ? [{
    p, half: p.wall.length / 2, at: stage.project(p.x, p.z).s, c: Math.cos(p.yaw), sn: Math.sin(p.yaw),
  }] : []);
  const runs: Row[][] = [];
  let run: Row[] = [];
  for (let s = 0; s <= stage.xs.length - 1; s += FINE_ROW) {
    if (!keep(s) || !stage.onFineGround(s)) {
      if (run.length > 1) runs.push(run);
      run = [];
      continue;
    }
    const p = stage.poseAt(s);
    const lx = Math.cos(p.heading);
    const lz = -Math.sin(p.heading);
    const hw = stage.project(p.x, p.z).width / 2;
    const curve = curveAt(stage, s);
    const row: Row = { s, curve, x: [], y: [], z: [], hw, lip: [0, 0], bridge: stage.underBridge(p.x, p.z) };
    const nearby = walls.length ? walls.filter(w => Math.abs(w.at - s) < w.half + 2) : null;
    for (const [col, f, side] of cols) {
      const edge = hw + stage.landingWidth(s, side);
      const wide = col < 0 ? f * edge : side * (edge + col);
      const o = wide * curve > 1 ? 1 / curve : wide;
      const b = col < 0 ? col : Math.abs(o) - edge;
      const x = p.x + lx * o;
      const z = p.z + lz * o;
      // Shape the visible cut from the smooth collision bank. Keep the foot and
      // the outer slope fixed, and fade the cut away at crossings and bridges.
      let inset = 0;
      let lift = 0;
      if (winter && b > BANK_FOOT && b < 3 && !row.bridge && o === wide) {
        const near = stage.withWays(stage.project(x, z), x, z, false);
        const clear = smooth(BANK_FOOT, b, near.d - near.width / 2);
        // Rows sharing a pose must agree, including across chunk boundaries.
        const m = Math.round(s);
        const pile = Math.sin(m * 0.18 + side * 2) * 0.07 + Math.sin(m * 0.51 + side) * 0.04;
        const cut = 0.5 + 0.28 * Math.sin(m * 0.29 + side * 2) + 0.22 * (2 * cellNoise(m, side) - 1);
        // Leave at least 3 cm between columns so the steep face still winds upwards.
        inset = clear * (0.01 + 0.21 * cut) * smooth(0.7, 1, b) * (1 - smooth(1, 1.5, b));
        const broken = cellNoise(m, Math.round(b * 4) * side);
        const crest = smooth(0.75, 1.2, b) * (1 - smooth(1.4, 2.8, b));
        lift = clear * (crest * (0.01 + pile + 0.25 * broken)
          + (0.13 * broken - 0.07 * cut) * (1 - smooth(0, 0.5, Math.abs(b - 0.75))));
      }
      // The measured summer ditch is already part of heightAt, including its outer lip.
      row.x.push(x - lx * side * inset);
      row.z.push(z - lz * side * inset);
      let y = stage.heightAt(x, z);
      // Pull the existing turf up to the rear of the coping. The steep
      // transition is inside the stones, with the road and verge untouched.
      if (nearby && b > 0) for (const w of nearby) {
        const dx = x - w.p.x, dz = z - w.p.z;
        const along = dx * w.sn + dz * w.c;
        const depth = dz * w.sn - dx * w.c;
        if (Math.abs(along) > w.half || depth < -0.1 || depth > 0.8) continue;
        const { crown } = wallSection(stage, w.p, along);
        const blend = smooth(-0.1, 0.10, depth) * (1 - smooth(0.28, 0.8, depth));
        y += (crown - 0.04 - y) * blend;
      }
      row.y.push(y + lift - FINE_SINK * smooth(FINE_HOLE - 1.1, FINE_BAND, Math.max(b, 0)) - (row.bridge && b > DECK_EDGE ? 0.5 : 0));
    }
    // The far lip on each side: from the lowest point within FINE_LIP m, out to where the ground levels out. Column m
    // beyond the edge (FINE_BEYOND[m]; 0 is the road's edge) on the left lies at n - 1 - m, on the right at n + 3 + m.
    for (const [k, side] of [[0, 1], [1, -1]] as const) {
      const y = (m: number) => row.y[side > 0 ? n - 1 - m : n + 3 + m]!;
      let low = 0;
      for (let m = 1; FINE_BEYOND[m]! <= FINE_LIP; m++) if (y(m) < y(low)) low = m;
      let m = low;
      while (FINE_BEYOND[m + 1]! <= FINE_LIP && Math.abs(y(m + 1) - y(m)) / (FINE_BEYOND[m + 1]! - FINE_BEYOND[m]!) > 0.15) m++;
      row.lip[k] = Math.min(FINE_LIP, Math.max(0.5, FINE_BEYOND[m]!));
    }
    run.push(row);
  }
  if (run.length > 1) runs.push(run);

  const meshes: THREE.Mesh[] = [];
  const fineGravel = !winter;
  const unpaved = new FineEdgeMaterial(verge, winter, trackReach, false, false, fineGravel);
  const paved = new FineEdgeMaterial(verge, winter, trackReach, false, true, fineGravel);
  const c = new THREE.Color();
  const snow = new THREE.Color(verge);
  const turf = new THREE.Color(stage.def.autumn ? AUTUMN_FLOOR.grass : FLOOR.grass);
  const litter = new THREE.Color(stage.def.autumn ? AUTUMN_FLOOR.litter : FLOOR.litter);
  // A mesh per 256 rows (192 m), each starting on the previous one's last row, so the ones out of sight are culled.
  for (const rows of runs) {
    for (let r0 = 0; r0 + 1 < rows.length; r0 += 256) {
      const chunk = rows.slice(r0, r0 + 257);
      const positions: number[] = [];
      const colors: number[] = [];
      const sides: number[] = [];
      const edges: number[] = [];
      const lips: number[] = [];
      const lanes: number[] = [];
      const wet: number[] = [];
      const idx: number[] = [];
      let asphalt = false;
      chunk.forEach((row, r) => {
        const at = r0 + r;
        // The lip smoothed over 7 rows, so the earth's edge doesn't zigzag.
        const near = rows.slice(Math.max(0, at - 3), at + 4);
        // Smooth the corner over the tile boundary too. Its sign puts the worn line on the inside.
        const bend = near.reduce((sum, q) => sum + q.curve, 0) / near.length;
        // Tyres scour the approach to a tight bend. Average the next 33 m of
        // curvature across chunk boundaries, with most weight 15 m ahead.
        let braking = 0;
        if (!winter) {
          for (let i = 1; i < 44 && at + i < rows.length; i++) {
            braking += Math.abs(rows[at + i]!.curve) * Math.min(i, 44 - i);
          }
          braking = smooth(0.006, 0.029, braking / (22 * 22));
        }
        const paths = winter ? snowPaths(stage, row.s, row.hw, bend) : null;
        const lip = [0, 1].map((k) => near.reduce((sum, q) => sum + q.lip[k]!, 0) / near.length);
        cols.forEach(([b, f, sd], k) => {
          const x = row.x[k]!;
          const z = row.z[k]!;
          const hit = stage.withWays(stage.project(x, z), x, z, false);
          const noise = 0.93 + cellNoise(Math.round(row.s / FINE_ROW), k) * 0.14;
          // The nearest road's surface (this one or an unpaved crossing road), and the ground beside it past the earth.
          c.setHex(COLORS[hit.surface]!).multiplyScalar(noise);
          colors.push(c.r, c.g, c.b);
          floor(x, z, hit.s, c);
          if (winter) c.lerpColors(snow, c, smooth(hit.width / 2 + 2, hit.width / 2 + 6, hit.d));
          const area = winter ? null : stage.areaAt(hit.s, hit.side);
          if (area && area.lm.kind !== 'lake') c.lerp(new THREE.Color(areaColors[areaKey(area.lm)]!), area.t * smooth(row.hw + 3, row.hw + 7, row.hw + Math.max(b, 0)));
          const bank = b > 0 && !row.bridge ? exposureAt(hit) : 0;
          let bareWidth = lip[sd > 0 ? 0 : 1]!;
          if (!winter && b > 0 && b < 5 && hit.way < 0) {
            const growth = vergeGrowth(x, z, bank);
            const weight = 1 - smooth(2, 5, b);
            const open = 1 - stage.forestAt(x, z, hit.s, hit.d);
            c.lerp(litter, (1 - growth) * weight * 0.92).lerp(turf, growth * weight * 0.72);
            c.r *= 1 + weight * open * 0.22;
            c.b *= 1 - weight * open * 0.09;
            // Reuse the lip attribute to carry changing widths of exposed soil.
            bareWidth = Math.max(0.22, bareWidth * (1.3 - growth) + 0.34 - growth * 0.45);
          }
          if (fineGravel) {
            bareWidth = 0.09 + 0.14 * Math.sin(x * 0.86 + z * 0.76) + 0.12 * Math.cos(z * 0.45 - x * 0.27);
            c.lerp(turf, 0.45 * smooth(3, 0, b));
          }
          shadeBank(c, bank, winter);
          c.multiplyScalar(noise);
          sides.push(c.r, c.g, c.b);
          // How far past the nearest road's edge, and past the lip on the stage's side.
          edges.push(hit.d - hit.width / 2, bend);
          // A snowbank has no lip: there it is how packed the snow is (0–1), which SnowDents raises where a car presses it down.
          lips.push(winter ? 0 : (b < 0 ? (Math.abs(f) - 1) * row.hw : b) - bareWidth);
          // Where on the stage's own road: m left of its middle and m along it, for the wheel tracks and the grader's streaks,
          // and where FineEdgeMaterial draws the wheel tracks: on gravel 1 more, on a winter road's snow 2 more and on
          // asphalt -1 less how far each lane's pair of tracks lies from the middle (on a road wide enough for two lanes).
          // In one attribute: with it the mesh has WebGPU's limit of 8 vertex buffers.
          const pair = paths?.spacing ?? unpavedLaneMiddle(row.hw);
          const tracks = winter ? (hit.surface === 'snow' ? 2 + pair : 0) : hit.surface === 'gravel' ? 1 + pair : hit.surface === 'asphalt' ? -1 - (row.hw >= TWO_LANES / 2 ? row.hw / 2 : 0) : 0;
          // The fourth: 0 where a paved road draws the asphalt and its lines along its own road, not the stage's.
          const edge = row.hw + stage.landingWidth(row.s, sd);
          const across = b < 0 ? f * edge : sd * (edge + b);
          // Reuse lane.w for the approach on gravel. Keep snow crossings and asphalt markings independent.
          const definition = paths ? 1 - 0.68 * paths.crossing
            : hit.surface === 'gravel' && hit.way < 0 ? 1 - braking
            // Single-lane asphalt carries the distance to its dashed edge, encoded above 1.
            : hit.surface === 'asphalt' && hit.way < 0 && row.hw <= 2.5 && stage.ways[stage.wayOwning(row.s)]?.surface === 'asphalt' ? 1 + row.hw - 0.2
            : hit.surface === 'asphalt' && linedByWay(stage, x, z) ? 0 : 1;
          asphalt ||= tracks < 0;
          lanes.push(across - (paths?.middle ?? 0), row.s, tracks, definition);
          positions.push(x, row.y[k]!, z);
          wet.push(hit.d < hit.width / 2 ? ROAD_WATER : 0);
        });
        if (r === 0) return;
        const a = (r - 1) * cols.length;
        const e = r * cols.length;
        // Left of the travel direction comes first, so this winding faces up.
        const bridges = [row.bridge, chunk[r - 1]!.bridge].filter((b) => b);
        for (let k = 0; k + 1 < cols.length; k++) {
          // On a bridge the rows end at the deck's edge, past one last row that dives into the ground; a paved deck is
          // drawn without them.
          if (bridges.some((b) => b!.paved) || (bridges.length === 2 && Math.max(cols[k]![0], cols[k + 1]![0]) > DECK_EDGE)) continue;
          for (const [p, q, t] of [[a + k, a + k + 1, e + k], [e + k, a + k + 1, e + k + 1]] as const) {
            const at = (v: number, d: number) => positions[v * 3 + d]! - positions[p * 3 + d]!;
            // Where a hairpin's rows cross, the triangles turn face down.
            if (at(q, 2) * at(t, 0) - at(q, 0) * at(t, 2) > 0) idx.push(p, q, t);
          }
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('side', new THREE.Float32BufferAttribute(sides, 3));
      geo.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 2));
      geo.setAttribute('lip', new THREE.Float32BufferAttribute(lips, 1));
      geo.setAttribute('lane', new THREE.Float32BufferAttribute(lanes, 4));
      geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, asphalt ? paved : unpaved);
      mesh.receiveShadow = true;
      mesh.name = TILE_NAME;
      if (winter) mesh.userData.snowbank = cols.length; // for SnowDents
      meshes.push(mesh);
    }
  }
  return meshes;
}

/** Half the width of the rut in the middle of a wheel track (m), where the water stands. */
const RUT_HALF = 0.17;
/** Half the width of the strip a wheel track in gravel is drawn on (m), wide enough for its widest place and frayed edge. */
const LOOSE_HALF = 0.42;
/** What sets the pieces of track on gravel apart (buildTracks). */
const LOOSE = 'loose ';

/**
 * Two wheel tracks along the middle of the stage, wandering a little sideways and varying in width and tone. Their edges
 * are sharp, but in snow they fade out into the road, and in gravel LooseTrackMaterial wears them unevenly. On fine ground, gravel, asphalt and a winter road's snow have none: FineEdgeMaterial draws their tracks.
 */
function buildTracks(stage: Stage, keep: (s: number) => boolean): THREE.Mesh[] {
  const positions: number[] = [];
  const colors: number[] = [];
  const wet: number[] = [];
  /** Per vertex, metres from the middle of its track, for LooseTrackMaterial. */
  const off: number[] = [];
  /** The triangles per TILE metres of the stage, one mesh each, so the stretches out of sight are culled; those on gravel (and a dry road) apart, for their own material. */
  const pieces = new Map<string, number[]>();
  const c = new THREE.Color();
  const road = new THREE.Color(COLORS.snow);
  // Across each track, in its half widths, and how much of the track's colour and water is there.
  const across = stage.def.winter ? [[-1.5, 0], [-0.5, 1], [0.5, 1], [1.5, 0]] : [[-1, 1], [1, 1]];
  const r = rng(31);
  const STEP_S = 1.5;
  let rows = 0;
  const surfaceAt = (s: number) => stage.surfaces[Math.min(stage.xs.length - 1, Math.max(0, Math.round(s)))]!;
  const inShader = (surface: string) => (stage.def.winter ? surface === 'snow' : surface === 'gravel' || surface === 'asphalt');
  const looseAt = (s: number) => surfaceAt(s) === 'gravel' && !stage.def.winter;
  const drawn = (s: number) => keep(s) && !(inShader(surfaceAt(s)) && stage.onFineGround(s));
  for (let s = 0; s <= stage.length; s += STEP_S) {
    if (!drawn(s)) continue;
    const p = stage.poseAt(s);
    const lx = Math.cos(p.heading);
    const lz = -Math.sin(p.heading);
    const drift = TRACK_DRIFT.reduce((sum, [a, f, ph]) => sum + a * Math.sin(s * f + ph), 0);
    const half = looseAt(s) ? LOOSE_HALF : RUT_HALF + 0.04 * Math.sin(s * 0.09);
    TRACK[surfaceAt(s)]!(c).multiplyScalar(0.95 + r() * 0.1);
    for (const side of [-1, 1]) {
      const mid = drift + side * (TRACK_MID + 0.04 * Math.sin(s * 0.07 + side));
      for (const [at, full] of across as [number, number][]) {
        const o = mid + at * half;
        positions.push(p.x + lx * o, stage.heightAt(p.x + lx * o, p.z + lz * o) + 0.02, p.z + lz * o);
        colors.push(road.r + (c.r - road.r) * full, road.g + (c.g - road.g) * full, road.b + (c.b - road.b) * full);
        wet.push(ROAD_WATER + (TRACK_WATER - ROAD_WATER) * full);
        off.push(at * half);
      }
    }
    if (rows > 0 && drawn(s - STEP_S)) {
      const w = across.length;
      const a = (rows - 1) * 2 * w;
      const b = rows * 2 * w;
      const key = `${looseAt(s) || looseAt(s - STEP_S) ? LOOSE : ''}${Math.floor(s / TILE)}`;
      const piece = pieces.get(key) ?? [];
      pieces.set(key, piece);
      for (let k = 0; k < 2 * w; k++) if (k % w < w - 1) piece.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
    rows++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  geo.setAttribute('off', new THREE.Float32BufferAttribute(off, 1));
  // The normals from every piece at once, so they match where two pieces meet.
  geo.setIndex([...pieces.values()].flat());
  geo.computeVertexNormals();
  const over = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const material = Object.assign(new WetMaterial(), over);
  const looseMaterial = Object.assign(new LooseTrackMaterial(), over);
  return [...pieces].map(([key, piece]) => {
    const loose = key.startsWith(LOOSE);
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'color', 'wet', 'normal', ...(loose ? ['off'] : [])]) g.setAttribute(name, geo.getAttribute(name));
    g.setIndex(piece);
    // Its own vertices only: computeBoundingSphere would take every vertex of the shared buffer.
    g.boundingSphere = new THREE.Sphere().setFromPoints(piece.map((v) => new THREE.Vector3().fromArray(positions, v * 3)));
    const mesh = new THREE.Mesh(g, loose ? looseMaterial : material);
    mesh.receiveShadow = true;
    mesh.name = TILE_NAME;
    return mesh;
  });
}

/** Road markings on a paved crossing road (m): dash and gap of the centre line and of the edge lines, as on a Swedish 80 road. */
const CENTRE_DASH = [3, 9] as const;
const EDGE_DASH = [1, 2] as const;
/** The edge lines' distance from the middle (m), a lane's width: on a wider road the shoulder outside them is wider. */
const LANE = 3.5;
const LINE_WIDTH = [0.15, 0.1] as const;
const LINE_COLOR = 0xe8e6dc;
/**
 * Whether a paved road draws the asphalt at (x, z) with its own lines (buildPavedWays), along its own road: where the
 * stage runs along it or turns on or off it, the stage's own strip of asphalt must not paint its lines as well, along the
 * stage's bends, over the road that runs on.
 */
function linedByWay(stage: Stage, x: number, z: number): boolean {
  const h = stage.withWays(stage.project(x, z), x, z);
  const way = stage.ways[h.way >= 0 ? h.way : stage.wayOwning(h.s)];
  return way?.surface === 'asphalt' && way.width / 2 >= LANE + 0.3;
}

/** The gravel edge outside a paved crossing road's asphalt, out to its frayed rim in the ground beside it (m). */
const PAVED_EDGE = 1.4;
/** How far either side of its edge a paved crossing road's asphalt crumbles into the gravel (m). */
const ASPHALT_FRAY = 0.4;
/** The gravel between a side road's asphalt and the gravel stage it meets (m). */
const JUNCTION_GRAVEL = 1;
/** How far a side road's gravel edge reaches over the gravel stage's own loose edge, so the two run together (m). */
const JUNCTION_OVERLAP = 0.8;

/**
 * The paved roads, on top of the ground with straight edges and a frayed gravel edge, and where the road is wide enough
 * for a shoulder its lines (PavedMaterial paints them): a dashed centre line through the junction, and dashed edge lines
 * a lane out from it, broken at the stage's mouth. Beyond the corridor on over buildRibbons' ribbons, as far as the ring reaches.
 */
function buildPavedWays(stage: Stage, ringY: (x: number, z: number) => number | null, keep: (s: number) => boolean): THREE.Mesh | null {
  if (stage.def.winter) return null;
  const positions: number[] = [];
  const colors: number[] = [];
  const wet: number[] = [];
  /** Per vertex, 1 in the gravel edge, and how far out across it toward its frayed rim (0 to 1). */
  const loose: number[] = [];
  const fray: number[] = [];
  const wear: number[] = [];
  /** Per vertex, m left of the road's middle and m along it, and 0 or 1 for the centre line and the edge line on its side. */
  const lanes: number[] = [];
  const idx: number[] = [];
  const asphalt = new THREE.Color(COLORS.asphalt!);
  const edgeGravel = new THREE.Color(COLORS.gravel!);
  // Inside the corridor on whichever ground is highest within a metre, so the grid's triangles don't poke through; from
  // a little inside it at least the ribbon's height (buildRibbons), which lies level across. Set per sample along the road.
  // Where the stage runs along the road, so lower that the asphalt lies about on the road the wheels stand on.
  let road = -Infinity;
  let inside = true;
  let sink = 0;
  const y = (x: number, z: number) => Math.max(road, inside ? Math.max(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([a, b]) => stage.heightAt(x + a!, z + b!))) + 0.04 - sink : -Infinity);
  stage.ways.forEach((sp, n) => {
    if (sp.surface !== 'asphalt') return;
    // Where the stage runs along this road it is the same road: its edge doesn't meet the stage's there.
    const along = (s: number) => stage.wayAlong[n]!.some(([a, b]) => s >= a - 2 && s <= b + 2);
    const hw = sp.width / 2;
    const across = Math.max(2, Math.ceil(sp.width / 1.5));
    const edges = hw >= LANE + 0.3;
    // The stage ribbon already follows the varying single-lane width here.
    const shared = stage.wayState[n]!;
    const ys = stage.wayProfile(n);
    let walked = 0, prev = -1, prevA = -1;
    const p = sp.points;
    // A road running on through the junction runs across the stage. A side road stops at the stage's edge, each vertex
    // pushed out along the road till it leaves the stage's road: its gravel edge over the stage's loose edge, its asphalt
    // JUNCTION_GRAVEL m out, so it starts from the gravel road with a gravel strip.
    // Where the stage is asphalt too, the road runs straight onto it.
    const first = stage.project(p[0]!.x, p[0]!.z);
    const last = stage.project(p[p.length - 1]!.x, p[p.length - 1]!.z);
    // The map draws the road either toward the stage or away from it.
    const away = last.d < first.d ? -1 : 1;
    const through = stage.wayThrough[n]! || (away < 0 ? last : first).surface === 'asphalt';
    let pushed = false;
    const out = (x: number, z: number, dx: number, dz: number, margin = 0): [number, number] => {
      pushed = false;
      for (let k = 0; !through && k < 80; k++) {
        const h = stage.project(x, z);
        // A short shared stretch can end one sample before the mapped
        // endpoint. Stop on the shared asphalt instead of pushing a row
        // lengthwise down the stage and stretching it across the gravel.
        if (h.surface === 'asphalt' && stage.wayAlong[n]!.length) break;
        if (h.d >= h.width / 2 + margin) break;
        [x, z] = [x + dx * 0.25 * away, z + dz * 0.25 * away];
        pushed = true;
      }
      return [x, z];
    };
    for (let i = 0; i + 1 < p.length; i++) {
      const len = Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z);
      if (len < 0.01) continue;
      const [dx, dz] = [(p[i + 1]!.x - p[i]!.x) / len, (p[i + 1]!.z - p[i]!.z) / len];
      for (let t = 0; t < len; t += 1) {
        const [x, z] = [p[i]!.x + dx * t, p[i]!.z + dz * t];
        const hit = stage.project(x, z);
        const s = walked + t;
        if (sp.width <= 5 && shared[i] === 1 && shared[i + 1] === 1 && hit.surface === 'asphalt') {
          prev = prevA = -1;
          continue;
        }
        if (!keep(hit.s) || (hit.d >= STAGE_CORRIDOR && ringY(x, z) === null)) {
          prev = prevA = -1;
          continue;
        }
        road = hit.d > STAGE_CORRIDOR - 4 ? profile(ys, i, t / len) + 0.08 : -Infinity;
        inside = hit.d < STAGE_CORRIDOR;
        // Keep the continuous asphalt on top as the stage peels away onto gravel.
        sink = along(hit.s) && hit.d < hit.width / 2 ? 0.06 : 0;
        // The lines (PavedMaterial paints them), 0 or 1 per vertex. A road too narrow for a shoulder outside its lanes is
        // unmarked, as a minor road is. The edge lines are broken where another road meets it: the stage's, where it isn't
        // this one, or another way's. Right then left.
        const centre = edges ? 1 : 0;
        const edgeOn = [-1, 1].map((side) => {
          const [ex, ez] = [x + dz * side * LANE, z - dx * side * LANE];
          const at = stage.withWays(stage.project(ex, ez), ex, ez, true, n);
          return edges && (at.d > at.width / 2 + 1.5 || (at.way < 0 && along(at.s))) ? 1 : 0;
        });
        // A mapped road can run against the stage direction. Keep the inside of a bend on the same side.
        const heading = stage.poseAt(hit.s).heading;
        const direction = dx * Math.sin(heading) + dz * Math.cos(heading);
        const bend = along(hit.s) ? direction * (curveAt(stage, Math.max(0, hit.s - 4)) + curveAt(stage, hit.s) + curveAt(stage, Math.min(stage.length, hit.s + 4))) / 3 : 0;
        // The road across, left to right: the gravel edge, a little wider, under the asphalt.
        const offs = Array.from({ length: across + 1 }, (_, k) => hw - (2 * hw * k) / across);
        const strip = (at: number[], col: THREE.Color, lift: number, edge: boolean, last: number) => {
          const row = positions.length / 3;
          for (const off of at) {
            const [vx, vz] = out(x + dz * off, z - dx * off, dx, dz, edge ? -JUNCTION_OVERLAP : JUNCTION_GRAVEL);
            positions.push(vx, y(vx, vz) + lift, vz);
            colors.push(col.r, col.g, col.b);
            wet.push(ROAD_WATER);
            loose.push(edge ? 1 : 0);
            wear.push(hw, bend);
            // The gravel thins out over its width; the asphalt crumbles into it over the last ASPHALT_FRAY m either side of its edge.
            // Where the junction pushed it out, the asphalt crumbles toward the gravel road too. Where it meets the stage's
            // own asphalt, asphalt runs into asphalt with no gravel between.
            const own = stage.project(vx, vz);
            // Nor where the stage's own asphalt, which turns onto this road, still reaches out past its edge.
            const tarmac = own.surface === 'asphalt' && own.d < own.width / 2 + (along(own.s) ? -0.3 : PAVED_EDGE);
            fray.push(edge ? (tarmac ? 1 : Math.max(0, Math.abs(off) - hw) / PAVED_EDGE) : tarmac ? 0 : pushed ? 1 : Math.max(0, Math.abs(off) - hw + ASPHALT_FRAY) / (2 * ASPHALT_FRAY));
            // Where the junction pushed the road out its lines would run bunched, and the gravel has none.
            const marked = !edge && !pushed;
            lanes.push(off, s, marked ? centre : 0, marked && off !== 0 ? edgeOn[off > 0 ? 1 : 0]! : 0);
          }
          if (last >= 0) for (let k = 0; k + 1 < at.length; k++) idx.push(...facingUp(positions, [last + k, row + k, last + k + 1]), ...facingUp(positions, [last + k + 1, row + k, row + k + 1]));
          return row;
        };
        prev = strip([hw + PAVED_EDGE, ...offs, -hw - PAVED_EDGE], edgeGravel, 0, true, prev);
        const a = hw - ASPHALT_FRAY;
        prevA = strip([hw + ASPHALT_FRAY, a, ...offs.filter((o) => Math.abs(o) < a), -a, -hw - ASPHALT_FRAY], asphalt, 0.03, false, prevA);
      }
      walked += len;
    }
  });
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  geo.setAttribute('loose', new THREE.Float32BufferAttribute(loose, 1));
  geo.setAttribute('fray', new THREE.Float32BufferAttribute(fray, 1));
  geo.setAttribute('wear', new THREE.Float32BufferAttribute(wear, 2));
  geo.setAttribute('lane', new THREE.Float32BufferAttribute(lanes, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, Object.assign(new PavedMaterial(), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The gravel roads on the map off the route, and a winter stage's snow roads, inside the corridor and on over
 * buildRibbons' ribbons beyond it, as the stage's own road (FineEdgeMaterial): wheel tracks, stones and a loose edge, or
 * packed snow with the snowbank's shaded face, frayed out into the ground beside them. Broken where they meet the stage's road.
 */
function buildUnpavedWays(stage: Stage, ringY: (x: number, z: number) => number | null, keep: (s: number) => boolean, trackReach: number): THREE.Mesh | null {
  const winter = !!stage.def.winter;
  // Out past a snowbank's face (FineEdgeMaterial), which the grid shades as far.
  const rim = winter ? 2.4 : PAVED_EDGE;
  const positions: number[] = [];
  const colors: number[] = [];
  const sides: number[] = [];
  const edges: number[] = [];
  const frays: number[] = [];
  const lanes: number[] = [];
  const wet: number[] = [];
  const idx: number[] = [];
  const verge = winter ? COLORS.snowbank! : stage.def.autumn ? AUTUMN_VERGE : VERGE;
  const side = new THREE.Color(verge);
  const c = new THREE.Color();
  // On whichever ground is highest within a metre, as buildPavedWays, so the grid's triangles don't poke through.
  const y = (x: number, z: number) => Math.max(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([a, b]) => stage.heightAt(x + a!, z + b!))) + 0.04;
  /** How far (m) (x, z) lies outside the stage's road; behind the start and past the finish there is none. */
  const outside = (x: number, z: number) => {
    const h = stage.project(x, z);
    return h.s <= 0 || h.s >= stage.xs.length - 1 ? Infinity : h.d - h.width / 2 - stage.landingWidth(h.s, h.side);
  };
  /** 0 by the stage in winter, where the fine rows are the ground, to 1 out on the grid. */
  const offGrid = (x: number, z: number, s: number) => (winter && stage.onFineGround(s) ? smooth(FINE_HOLE - 2, FINE_HOLE - 0.5, outside(x, z)) : 1);
  /** y(), but by the stage's road and the fine rows on their own height: y() reaches up the snowbank there, and a ragged edge would hang in the air. */
  const groundY = (x: number, z: number, s: number) => {
    const flat = stage.heightAt(x, z) + 0.01;
    return flat + (y(x, z) - flat) * Math.min(offGrid(x, z, s), smooth(0, 0.9, outside(x, z)));
  };
  stage.ways.forEach((sp, n) => {
    if (sp.surface !== (winter ? 'snow' : 'gravel')) return;
    const hw = sp.width / 2;
    const wayLane = winter ? unpavedLaneMiddle(hw) : 0;
    const ys = stage.wayProfile(n);
    // Where the stage runs along this road it is the same road, drawn as the stage.
    const along = (s: number) => stage.wayAlong[n]!.some(([a, b]) => s >= a - 2 && s <= b + 2);
    // Across, left to right: from the frayed rim over the verge to the road's edge, then the road every 1.5 m at most.
    const m = Math.max(2, Math.ceil(sp.width / 1.5));
    const verge = winter ? [BANK_FOOT, rim / 2, rim] : [rim / 2, rim];
    const offs = [...verge.map((v) => hw + v).reverse(), ...Array.from({ length: m + 1 }, (_, k) => hw - (2 * hw * k) / m), ...verge.map((v) => -hw - v)];
    let prev = -1;
    let walked = 0;
    const p = sp.points;
    for (let i = 0; i + 1 < p.length; walked += Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z), i++) {
      const len = Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z);
      if (len < 0.01) continue;
      const [dx, dz] = [(p[i + 1]!.x - p[i]!.x) / len, (p[i + 1]!.z - p[i]!.z) / len];
      for (let t = 0; t < len; t += 1) {
        const [x, z] = [p[i]!.x + dx * t, p[i]!.z + dz * t];
        const hit = stage.project(x, z);
        // Where it meets the stage's road it runs on, straight and whole, to a ragged cut JUNCTION_OVERLAP m over the
        // stage's edge (FineEdgeMaterial's fray, from `lip`), so its loose edge reaches the stage. Not where the stage
        // runs along it, nor where the whole row is cut, nor past the ring.
        const cut = offs.map((off) => -JUNCTION_OVERLAP - outside(x + dz * off, z - dx * off));
        if (!keep(hit.s) || (along(hit.s) && outside(x, z) < 0) || cut.every((c) => c > 0) || (hit.d >= STAGE_CORRIDOR && ringY(x, z) === null)) {
          prev = -1;
          continue;
        }
        // From a little inside the corridor at least the ribbon's height (buildRibbons), which lies level across.
        const road = hit.d > STAGE_CORRIDOR - 4 ? profile(ys, i, t / len) + 0.08 : -Infinity;
        const row = positions.length / 3;
        for (const [o, off] of offs.entries()) {
          const [vx, vz] = [x + dz * off, z - dx * off];
          const far = offGrid(vx, vz, hit.s);
          const ground = hit.d < STAGE_CORRIDOR ? groundY(vx, vz, hit.s) : -Infinity;
          // The snowbank lies on its own height, and its outer half dives into the ground, so its ragged rim doesn't show from outside.
          const beyond = Math.abs(off) - hw;
          const bank = winter && beyond > 0 && hit.d < STAGE_CORRIDOR - 4 ? stage.heightAt(vx, vz) + 0.01 - 0.4 * smooth(rim / 2, rim, beyond) : Infinity;
          positions.push(vx, Math.min(bank, Math.max(road, ground)) + 0.03, vz);
          c.setHex(COLORS[sp.surface]!).multiplyScalar(0.93 + cellNoise(Math.round(walked + t), Math.round(off)) * 0.14);
          colors.push(c.r, c.g, c.b);
          sides.push(side.r, side.g, side.b);
          edges.push(Math.abs(off) - hw, 0);
          // 0.6, the fray's middle, at the cut, rising 1 per m over the stage's road: linear, so it interpolates true.
          // The fine rows draw this road's snowbank too, so there it ends at the bank's foot.
          frays.push(Math.max(Math.max(0, Math.abs(off) - hw) / (BANK_FOOT + (rim - BANK_FOOT) * far), 0.6 + cut[o]!));
          // Across from the middle and along, for the wheel tracks and the grader's streaks, on gravel or snow (FineEdgeMaterial).
          lanes.push(off, walked + t, winter ? 2 + wayLane : 1, 1);
          wet.push(Math.abs(off) < hw ? ROAD_WATER : 0);
        }
        if (prev >= 0) for (let k = 0; k + 1 < offs.length; k++) idx.push(...facingUp(positions, [prev + k, row + k, prev + k + 1]), ...facingUp(positions, [prev + k + 1, row + k, row + k + 1]));
        prev = row;
      }
    }
    // Where it runs onto the stage's road, the cars turning off it either way have worn its tracks round into the stage's.
    let last: [number, number, number] | null = null;
    let joins = 0;
    walked = 0;
    for (let i = 0; i + 1 < p.length; walked += Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z), i++) {
      const len = Math.hypot(p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z);
      if (len < 0.01) continue;
      const [dx, dz] = [(p[i + 1]!.x - p[i]!.x) / len, (p[i + 1]!.z - p[i]!.z) / len];
      for (let t = 0; t < len; t += 1) {
        const [x, z] = [p[i]!.x + dx * t, p[i]!.z + dz * t];
        const out = outside(x, z);
        if (last && last[2] > 0 !== out > 0) {
          const [from, into] = out > 0 ? [[x, z], last] : [last, [x, z]];
          turnTracks(from[0]!, from[1]!, into[0]!, into[1]!, rng(n * 7919 + joins++ * 131 + 5));
        }
        last = [x, z, out];
      }
    }
    /**
     * From the road's tracks 2.5 m out from (ox, oz), heading in to (ix, iz) on the stage's road, a pair of tracks
     * curving into the stage's each way: drawn only near each track and with ragged edges and ends (`lip`), over both roads.
     */
    function turnTracks(ox: number, oz: number, ix: number, iz: number, r: () => number) {
      r();
      r();
      const ul = Math.hypot(ix - ox, iz - oz);
      const [ux, uz] = [(ix - ox) / ul, (iz - oz) / ul];
      const { s: s0, width, side: entrySide } = stage.project(ix, iz);
      const h0 = stage.poseAt(s0).heading;
      // Straight through the last crossroads: the two turning decals otherwise
      // overlap across the whole single lane and cut through each other.
      // Not where the stage runs along it, nor where it forks off at a slant.
      if (along(s0) || Math.abs(ux * Math.sin(h0) + uz * Math.cos(h0)) > 0.8 || !keep(s0)) return;
      // A wide through road keeps both pairs across the junction. Start each
      // turning arc on its own side instead of joining both at one point.
      for (const dir of [-1, 1]) {
        const shift = entrySide * dir * wayLane;
        const [x0, z0] = [ox - ux * 2.5 + uz * shift, oz - uz * 2.5 - ux * shift];
        const s1 = s0 + dir * (width / 2 + 4 + r() * 6);
        if (s1 <= 0 || s1 >= stage.xs.length - 1 || !keep(s1) || stage.surfaces[Math.round(s1)] !== sp.surface) continue;
        const q = stage.poseAt(s1);
        const [gx, gz] = [Math.sin(q.heading) * dir, Math.cos(q.heading) * dir];
        // Into the pair the stage's traffic that way drives in, as FineEdgeMaterial draws it.
        const pair = TRACK_DRIFT.reduce((sum, [a, f, ph]) => sum + a * Math.sin(s1 * f + ph), 0) - dir * unpavedLaneMiddle(stage.project(q.x, q.z).width / 2);
        const [x3, z3] = [q.x + Math.cos(q.heading) * pair, q.z - Math.sin(q.heading) * pair];
        const k = Math.hypot(x3 - x0, z3 - z0) * (0.35 + r() * 0.25);
        const bez = (u: number, a: number, b: number, c: number, d: number) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * b + 3 * (1 - u) * u * u * c + u ** 3 * d;
        // On past the join, along the stage's pair, to fade out there.
        const pts: [number, number][] = [];
        for (let u = 0; u <= 1.0001; u += 0.02) pts.push([bez(u, x0, x0 + ux * k, x3 - gx * k, x3), bez(u, z0, z0 + uz * k, z3 - gz * k, z3)]);
        for (let e = 0.7; e <= 3.5; e += 0.7) pts.push([x3 + gx * e, z3 + gz * e]);
        const dist = [0];
        for (let j = 1; j < pts.length; j++) dist.push(dist[j - 1]! + Math.hypot(pts[j]![0] - pts[j - 1]![0], pts[j]![1] - pts[j - 1]![1]));
        const total = dist[dist.length - 1]!;
        const [wob, wf, wp] = [0.1 + r() * 0.15, 0.3 + r() * 0.3, r() * 6];
        const lift = dir > 0 ? 0.04 : 0.05;
        let prevRow = -1;
        let next = 0;
        for (let j = 0; j < pts.length; j++) {
          if (dist[j]! < next && j < pts.length - 1) continue;
          next = dist[j]! + 0.7;
          const a = dist[j]!;
          const [px, pz] = pts[j]!;
          const [nx, nz] = pts[Math.min(j + 1, pts.length - 1)]!;
          const [bx, bz] = pts[Math.max(j - 1, 0)]!;
          const tl = Math.hypot(nx - bx, nz - bz) || 1;
          const [lx, lz] = [(nz - bz) / tl, -(nx - bx) / tl];
          // A little uneven: the pair wanders off the curve in its middle.
          const w = wob * Math.sin(a * wf + wp) * Math.sin((Math.PI * a) / total);
          const fade = Math.max(0, 1 - a / 2.5, 1 - (total - a) / 3.5) * 2;
          const row = positions.length / 3;
          for (const off of [-1.5, -TRACK_MID, 0, TRACK_MID, 1.5]) {
            const [vx, vz] = [px + lx * (off + w), pz + lz * (off + w)];
            const near = stage.withWays(stage.project(vx, vz), vx, vz, false);
            // On the road's own height (groundY()) where it is drawn, but closer to the stage's road past its ragged cut.
            const flat = stage.heightAt(vx, vz) + lift / 4;
            positions.push(vx, flat + (groundY(vx, vz, s0) + lift - flat) * smooth(-JUNCTION_OVERLAP - 0.5, -JUNCTION_OVERLAP + 0.3, outside(vx, vz)), vz);
            c.setHex(COLORS[sp.surface]!).multiplyScalar(0.93 + cellNoise(Math.round(a), Math.round(off)) * 0.14);
            colors.push(c.r, c.g, c.b);
            sides.push(side.r, side.g, side.b);
            edges.push(-3, 0);
            // Within about half a metre of each track's middle, and only a little over the roads' edges at the corner.
            frays.push((Math.abs(Math.abs(off) - TRACK_MID) - 0.3) / 0.4 + fade + Math.max(0, near.d - near.width / 2 - 0.3) * 2);
            lanes.push(off + TRACK_DRIFT.reduce((sum, [am, f, ph]) => sum + am * Math.sin(a * f + ph), 0), a, winter ? 2 : 1, 1);
            wet.push(ROAD_WATER);
          }
          if (prevRow >= 0) for (let m = 0; m < 4; m++) idx.push(...facingUp(positions, [prevRow + m, row + m, prevRow + m + 1]), ...facingUp(positions, [prevRow + m + 1, row + m, row + m + 1]));
          prevRow = row;
        }
      }
    }
  });
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('side', new THREE.Float32BufferAttribute(sides, 3));
  geo.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 2));
  // The verge is the same colour either side of the lip, which here is how far out across it toward its frayed rim.
  geo.setAttribute('lip', new THREE.Float32BufferAttribute(frays, 1));
  geo.setAttribute('lane', new THREE.Float32BufferAttribute(lanes, 4));
  geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, Object.assign(new FineEdgeMaterial(verge, winter, trackReach, true, false, !winter), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** How much water stands in the wheel tracks and on the road between them (the `wet` attribute). */
const TRACK_WATER = 0.85;
const ROAD_WATER = 0.55;
/** POND_LEVEL for the slush and water in a winter road's ruts in thaw. */
const SNOW_POND_LEVEL = -0.06;
/**
 * How much of a gravel road's wheel tracks and swells the light shows. The pools need tracks some 12 cm deep to stand
 * in, but a real gravel road's are a couple of centimetres: lit at their full depth they look like trenches from afar.
 */
const GRAVEL_RELIEF = 0.25;
/**
 * How many mipmap levels out of focus the wet film on the road mirrors the surroundings; its pools mirror them sharp.
 * Further out of focus the trees' mirror images run together with the sky's into an even grey that shows as no shine at all.
 */
const FILM_BLUR = 1;
/** How tight (higher: tighter) and how bright the streak a lamp leaves on the wet road is (GroundLighting). */
const WET_SHINE = 120;
const WET_GLINT = 1;
/**
 * How many times as much of a lamp's light asphalt gets as gravel, whose colour is about three times as light, so that
 * the headlights reach as far along an asphalt road as along a gravel one (tuned by eye: the light fades with distance).
 */
const ASPHALT_LAMP = 12;
/**
 * A lamp's light on flat ground fades as the square of the distance, which dark asphalt soon shows nothing of: from 10 m
 * out (where the light grazes the road at a `flat` of 0.065) it gets as much more again as the distance has grown, to
 * the power of this, up to ASPHALT_FAR times, so that the headlights light the asphalt nearly out to where they reach.
 */
const ASPHALT_FAR_POWER = 1.5;
const ASPHALT_FAR = 9;
/** A wet road's colour against a dry one's: gravel and asphalt darken when soaked. */
export const WET_DARK = 0.68;
/** Slush on a thawing winter road: grey with a little brown from the gravel under it. */
const SLUSH = new THREE.Color(0x8f8a80);
const SLUSH_DARK = 0.88;

/** The ground itself beyond the corridor: shaded like the corridor's ground, with the forest floor's detail in summer. */
const hasFields = (stage: Stage) => !stage.def.winter && stage.landmarks.some(lm => lm.kind === 'field');
const forestFloor = (stage: Stage, params: THREE.MeshToonMaterialParameters) => (stage.def.winter ? new THREE.MeshToonMaterial(params) : floored(new THREE.MeshToonNodeMaterial(params), false, !!params.vertexColors && hasFields(stage)));

/**
 * Which way the rings that drops raise in standing water lean its surface at `p`, along x and z: in every cell of the
 * grid a ring grows from a new place each time round and dies away, each cell in its own time.
 */
const rainRings = (p: THREE.Node<'vec2'>): THREE.Node<'vec2'> => {
  const cell = p.floor();
  const turn = mx_cell_noise_float(cell).mul(7).add(sceneTime.mul(1.4));
  const life = turn.fract();
  const nth = vec3(cell, turn.floor());
  const centre = vec2(mx_cell_noise_float(nth), mx_cell_noise_float(nth.add(31.7))).mul(0.3).add(0.35);
  const out = p.fract().sub(centre);
  const far = out.length();
  // Three crests wide, and a third of the cell from its middle when it dies: it never reaches the cell's edge.
  const crest = far.sub(life.mul(0.34)).mul(27);
  const wave = crest.mul(2.4).sin().mul(crest.abs().mul(0.32).oneMinus().max(0));
  return out.div(far.add(0.02)).mul(wave).mul(smoothstep(1, 0.4, life)).mul(smoothstep(0, 0.1, life));
};

/** Work lights on short arms ahead of the uprights, angled across the approach to the line. */
function floodlights(gate: THREE.Group, halfWidth: number, snow: boolean) {
  const metal = new THREE.MeshToonMaterial({ color: 0x34383d });
  const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.4, 3.5) });
  for (const side of [-1, 1]) {
    const x = side * halfWidth;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.86), metal);
    arm.position.set(x, 4.95, -0.43);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.44, 0.16), metal);
    lamp.position.set(x, 4.95, -0.94);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.36, 0.02), glass);
    face.position.z = 0.085;
    lamp.add(face);

    const beam = new THREE.SpotLight(0xffebcc, snow ? 38 : 72, 26, 1.18, 0.8);
    beam.userData.floodlight = true;
    beam.target.position.set(-side * 1.5, 0, -3);
    lamp.lookAt(beam.target.position);
    beam.position.copy(lamp.position).addScaledVector(lamp.getWorldDirection(new THREE.Vector3()), 0.1);
    gate.add(arm, lamp, beam, beam.target);
  }
}

/** The start's and the finish's gantry. */
const GATE_COLORS = [0x2e7d32, 0xc62828];
/** How wide the start and finish lines are along the road (m). */
const GATE_LINE = 0.4;
/** The start and finish lines of the stage built last: `at` = x, z, heading and half length (m), negative where there is none. */
const gateLines = GATE_COLORS.map(() => ({ at: uniform(new THREE.Vector4(0, 0, 0, -1)), paint: uniform(new THREE.Color()) }));

/** `base` with the start and finish lines painted on it, so they follow the ground however it slopes; some of its grain shows through. */
function paintGateLines(base: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  return gateLines.reduce<THREE.Node<'vec3'>>((ground, { at, paint }) => {
    const to = positionLocal.xz.sub(at.xy);
    const along = abs(to.x.mul(sin(at.z)).add(to.y.mul(cos(at.z))));
    const across = abs(to.x.mul(cos(at.z)).sub(to.y.mul(sin(at.z))));
    const aa = along.fwidth().mul(0.7).max(0.01);
    const line = smoothstep(aa.add(GATE_LINE / 2), aa.negate().add(GATE_LINE / 2), along).mul(step(across, at.w));
    return mix(ground, paint, line.mul(0.85));
  }, base);
}

/**
 * Vertex-coloured ground that gets wet in rain (`wetness`): darker, with a thin film that mirrors the sky at grazing
 * angles and pools with hard edges where the `wet` attribute plus a noise passes a threshold.
 */
class WetMaterial extends THREE.MeshToonNodeMaterial {
  contact?: THREE.Node<'float'>;

  constructor() {
    super({ vertexColors: true });
  }

  /** How glossy the road is, 0–1, which ground() sets where the surface is paved or packed: it mirrors, and lamps leave streaks on it. */
  protected glossNode?: THREE.Node<'float'>;
  /** How much of the road is asphalt, 0–1, which ground() sets: the lamps' light is stronger on it (ASPHALT_LAMP). */
  protected asphaltNode?: THREE.Node<'float'>;

  protected water(): THREE.Node<'float'> {
    return attribute('wet', 'float').mul(wetness);
  }

  /** How deep the hollows are where pools gather (the `wet` attribute's scale). */
  protected standing(): THREE.Node<'float'> {
    return attribute('wet', 'float');
  }

  /** The dry ground's colour, or null for the vertex colour. */
  protected ground(): THREE.Node<'vec3'> | null {
    return null;
  }

  /** Where the hollows dip deeper (about -0.7 to 0.7): large patches, ragged at the edges. */
  protected hollows(): THREE.Node<'float'> {
    const xz = positionWorld.xz;
    return groundNoise(xz.mul(0.2)).mul(0.6).add(groundNoise(xz.mul(1.3)).mul(0.1));
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    const ground = this.ground();
    diffuseColor.rgb.assign(paintGateLines(ground ?? diffuseColor.rgb));
    if (this.contact) {
      diffuseColor.rgb.mulAssign(this.contact.mul(0.55).oneMinus());
    }
    // The whole road is soaked; only the standing water differs between the tracks and the rest.
    // Wet snow stays lighter than wet gravel; the slush gathers in the wheel tracks.
    diffuseColor.rgb.mulAssign(mix(1, mix(WET_DARK, SLUSH_DARK, slush), this.water().div(ROAD_WATER).min(1)));
    diffuseColor.rgb.assign(mix(diffuseColor.rgb, color(SLUSH), this.water().div(TRACK_WATER).pow(2).mul(slush).mul(0.7)));
  }

  /** How deep the water stands: pools from 0.8, their deep middle from 0.95, and soaked mud round them from 0.72. */
  protected depth(): THREE.Node<'float'> {
    return this.standing().add(this.hollows());
  }

  /**
   * How much of the sky the wet film mirrors, by the Fresnel term. On gravel and asphalt the wet road shines: most at a
   * slant and on the smooth tracks, in streaks along the road. That water lies smooth over the grit, so it mirrors as the
   * flat ground; the wet stones still glint (the film).
   */
  protected film(fresnel: THREE.Node<'float'>): THREE.Node<'float'> {
    const film = fresnel.mul(this.water().mul(0.3));
    return this.glossNode ? max(film, this.glossNode.mul(mix(0.06, 1, schlick(WATER_F0, normalViewGeometry)))) : film;
  }

  /** Whether the ground shines dry too, as the ice in a winter road's wheel tracks does. */
  protected get icy(): boolean {
    return false;
  }

  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    // Dry gravel and asphalt mirror nothing, and what the water does costs as much to work out as the rest of the road.
    const shown = outputNode.rgb.toVar();
    if (this.icy) shown.assign(this.underWater(shown));
    else If(wetness.greaterThan(0), () => {
      shown.assign(this.underWater(shown));
    });
    return super.setupOutput(builder, vec4(shown, outputNode.a));
  }

  /** The ground's finished colour `dry`, but for the water on it: the pools, the wet film between them and the soaked mud round them. */
  private underWater(dry: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
    // Pools in two flat tones, as the rest is shaded: a shallow edge that half mirrors and a deep middle that fully does.
    const depth = this.depth();
    const pool = smoothstep(0.8, 0.83, depth).add(smoothstep(0.95, 0.98, depth)).mul(0.5);
    // A pool mirrors the pale sky against the dark wet gravel even when looked down into, as the eye sees it; the film only
    // at a slant. Round it the mud is soaked darker. The film follows the ground's bumps: each wet stone glints.
    const fresnel = schlick(WATER_F0);
    const sheen = max(this.film(fresnel), pool.mul(wetness).mul(mix(0.5, 1, fresnel)));
    const rim = smoothstep(0.72, 0.77, depth).mul(wetness).mul(0.25);
    // Falling rain rings the pools, two sizes of ring over each other: near the camera only,
    // further off a ring is smaller than a pixel and would glitter.
    const near = smoothstep(70, 30, positionView.z.negate());
    const at = positionWorld.xz;
    const rings = lite ? vec2(0) : rainRings(at.mul(1.7)).add(rainRings(at.mul(1.1).add(7.3))).mul(pool).mul(raining).mul(near);
    const lean = vec3(rings.x, 0, rings.y).mul(0.6);
    mirrorAmount.assign(sheen);
    mirrorLean.assign(cameraViewMatrix.mul(vec4(lean, 0)).xyz);
    // The water lies flat whatever the grit under it, but for the rings, whose crests also glint with the sky, and
    // mirrors what stands round the car: the trees along the road and the sky between them. A pool is a clean mirror;
    // the film on the grit between the pools blurs what it shows.
    const way = reflect(positionWorld.sub(cameraPosition).normalize(), normalWorldGeometry.add(lean).normalize());
    const mirror = mirroredRoundCar(way, mix(FILM_BLUR, 0, pool)).add(skyTone.mul(rings.length()).mul(0.3));
    return mix(dry.mul(rim.oneMinus()), mirror, sheen);
  }
}

/** Loose gravel against packed: the stones' shadows darken it, and it is less bleached. */
const LOOSE_TONE = 0xe0d9cf;
const STONES_MEAN = 0.5;
const STONES_SD = 0.2;
/**
 * Stones seen from above, tiling: in red, pale stones of 2–7 texels on dark gaps, STONES_SD around STONES_MEAN so that
 * the mipmaps leave the gravel's own tone at a distance; in green, each stone's height, a dome from 0 at its rim to 1.
 */
const STONES = (() => {
  const N = 256;
  const data = new Float32Array(N * N).fill(-1);
  const height = new Float32Array(N * N);
  const r = rng(71);
  for (let k = 0; k < 2600; k++) {
    const cx = r() * N;
    const cy = r() * N;
    const rad = 1 + r() * r() * 2.6;
    const tone = r() * 1.2 - 0.2;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dy) / rad;
        if (d >= 1) continue;
        const i = ((Math.floor(cy + dy) + N) % N) * N + ((Math.floor(cx + dx) + N) % N);
        data[i] = tone;
        height[i] = Math.sqrt(1 - d * d);
      }
  }
  const mean = data.reduce((sum, v) => sum + v, 0) / data.length;
  const sd = Math.sqrt(data.reduce((sum, v) => sum + (v - mean) ** 2, 0) / data.length);
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)));
  const rg = new Uint8Array(N * N * 2);
  data.forEach((v, i) => {
    rg[i * 2] = byte(((v - mean) / sd) * STONES_SD + STONES_MEAN);
    rg[i * 2 + 1] = byte(height[i]!);
  });
  const tex = new THREE.DataTexture(rg, N, N, THREE.RGFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
})();

let floorPicture: THREE.DataTexture | undefined;
/**
 * The forest floor seen from above, repeating: cushions of moss with needles, twigs and fallen leaves
 * lying every way on them. In red its tone around a half, in green its height from 0 to 1, in blue what is litter
 * (brown) and not moss.
 */
function floorTexture(): THREE.DataTexture {
  if (floorPicture) return floorPicture;
  const N = 512;
  const r = rng(233);
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  const ink = (tone: number, height: number, litter: number) => `rgb(${byte(tone)},${byte(height)},${byte(litter)})`;
  const cushions = Array.from({ length: 420 }, () => ({ x: r() * N, y: r() * N, rad: 10 + r() * 34, tone: 0.36 + r() * 0.3, height: 0.25 + r() * 0.45 }));
  const strokes = Array.from({ length: 5200 }, () => {
    const twig = r() < 0.04;
    return { x: r() * N, y: r() * N, a: r() * Math.PI, len: twig ? 18 + r() * 40 : 3 + r() * 9, wide: twig ? 1.6 : 0.9, tone: twig ? 0.22 + r() * 0.15 : 0.3 + r() * 0.5 };
  });
  const leaves = Array.from({ length: 500 }, () => ({ x: r() * N, y: r() * N, a: r() * Math.PI, size: 2 + r() * 3, tone: 0.5 + r() * 0.4 }));
  const data = drawnTile(N, N, ink(0.45, 0.2, 0), (ctx) => {
    for (const c of cushions) {
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.rad);
      g.addColorStop(0, ink(c.tone + 0.08, c.height + 0.3, 0));
      g.addColorStop(0.7, ink(c.tone, c.height, 0));
      g.addColorStop(1, ink(c.tone - 0.03, 0.1, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.rad, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const k of strokes) {
      ctx.strokeStyle = ink(k.tone, 0.75, 1);
      ctx.lineWidth = k.wide;
      ctx.beginPath();
      ctx.moveTo(k.x, k.y);
      ctx.lineTo(k.x + Math.cos(k.a) * k.len, k.y + Math.sin(k.a) * k.len);
      ctx.stroke();
    }
    for (const l of leaves) {
      ctx.fillStyle = ink(l.tone, 0.85, 1);
      ctx.beginPath();
      ctx.ellipse(l.x, l.y, l.size, l.size * 0.55, l.a, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  floorPicture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  floorPicture.wrapS = floorPicture.wrapT = THREE.RepeatWrapping;
  floorPicture.minFilter = THREE.LinearMipmapLinearFilter;
  floorPicture.magFilter = THREE.LinearFilter;
  floorPicture.generateMipmaps = true;
  floorPicture.anisotropy = 8;
  floorPicture.needsUpdate = true;
  return floorPicture;
}

/**
 * The detail on ground beside the road, by its place in the world, so that every piece of ground meets
 * the next in it: `tone` to multiply the ground's colour by (the floor's picture near and again larger, brown where its
 * litter lies, and patches metres across that are drier or mossier), and `height`, its relief in metres.
 */
function floorDetail(fine = false, field?: THREE.Node<'float'>): { tone: THREE.Node<'vec3'>; height: THREE.Node<'float'> } {
  const p = positionWorld.xz;
  const near = detailTexture(floorTexture(), p.mul(1 / 2.3));
  const wide = detailTexture(floorTexture(), vec2(p.y, p.x.negate()).mul(1 / 9.7).add(0.37));
  // Match floorAt. Use the large tile's cushion heights to break up
  // patch edges without another texture lookup or more ground vertices.
  const patches = groundNoise(p.mul(0.07).add(13.1)).mul(0.4).add(groundNoise(p.mul(0.33).add(4.7)).mul(0.6));
  const soil = smoothstep(-0.12, 0.25, patches.add(wide.g.sub(0.45).mul(0.55)).add(near.r.sub(0.45).mul(0.38)));
  const shade = near.r.sub(0.45).mul(1.16).add(wide.r.sub(0.45).mul(0.96)).add(1);
  const litter = mix(vec3(1), vec3(1.65, 1.13, 0.68), near.b.mul(soil.mul(0.6).add(0.4)));
  const dry = mix(vec3(0.76, 0.93, 0.68), vec3(1.25, 1.02, 0.85), soil);
  if (fine && photoSurfaces) {
    const grain = forestGrain(p, soil);
    const rich = mix(vec3(0.82, 1.05, 0.68), vec3(1.26, 0.99, 0.78), soil);
    const tone = grain.tone.mul(rich).mul(wide.r.sub(0.45).mul(0.78).add(1)).mul(wetness.mul(-0.2).add(1));
    const height = grain.height.mul(0.048).add(wide.g.mul(0.041));
    if (!field) return { tone, height };
    // Preserve the short turf and furrows across mapped fields.
    return { tone: mix(tone, litter.mul(dry).mul(shade), field), height: mix(height, near.g.mul(0.012).add(wide.g.mul(0.035)), field) };
  }
  if (fine) return { tone: litter.mul(dry).mul(shade).mul(patches.mul(0.34).add(0.91)), height: near.g.mul(0.012).add(wide.g.mul(0.035)) };
  return { tone: litter.mul(dry).mul(shade), height: near.g.mul(0.03).add(wide.g.mul(0.1)) };
}

/**
 * Gravel is never one colour: stretches tens of metres long paler with dust or darker and browner with clay, patches a few
 * metres across, in different stones. Soaked gravel evens out, as the water darkens it all alike.
 */
function gravelHue(p: THREE.Node<'vec2'>, patch = groundNoise(p.mul(0.35).add(3.1))): THREE.Node<'vec3'> {
  const bed = groundNoise(p.mul(0.018).add(21.7));
  const lightness = bed.mul(0.39).add(patch.mul(0.14));
  const clay = groundNoise(p.mul(0.068).add(40.3)).mul(0.46).sub(bed.mul(0.5)).add(0.62).saturate();
  const hued = mix(vec3(0.92, 0.97, 1.08), vec3(1.16, 1.04, 0.82), clay);
  return mix(vec3(1, 1, 1), hued.mul(lightness.add(1)), wetness.mul(-0.6).add(1));
}

/** The gravel on the grid, as floorDetail: packed fine on some stretches and strewn with coarse stones on others, in gravelHue's colours. */
function gravelDetail(): { tone: THREE.Node<'vec3'>; height: THREE.Node<'float'> } {
  const p = positionWorld.xz;
  const hue = gravelHue(p);
  // The lite mode fetches no photographs, so there the floor's drawn grain stays.
  if (!photoSurfaces) {
    const floor = floorDetail();
    return { tone: floor.tone.mul(hue), height: floor.height };
  }
  const turn = takingTurns(p);
  const [packed, strewn] = [photographed('ground_grey', p, 1, 1.3, turn), photographed('rock_ground_02', p, 3, 1.3, turn)];
  const coarse = smoothstep(-0.3, 0.35, groundNoise(p.mul(0.09).add(14.9)).add(groundNoise(p.mul(0.6).add(2.2)).mul(0.5)));
  return { tone: mix(packed.tone, strewn.tone, coarse).mul(hue), height: mix(packed.height.mul(0.008), strewn.height.mul(0.04), coarse) };
}

/** Lays the forest floor's detail on a ground material in its own (and its vertices') colour, and with `gravel` the gravel's where that attribute says. */
function floored<T extends THREE.NodeMaterial>(material: T, gravel = false, fields = false): T {
  const floor = floorDetail(true, fields && !lite ? attribute('fieldWeight', 'float') : undefined);
  const road = gravel ? gravelDetail() : null;
  const share = road && attribute('gravel', 'float');
  const detail = road && share ? { tone: mix(floor.tone, road.tone, share), height: mix(floor.height, road.height, share) } : floor;
  let tone = detail.tone;
  if (fields && !lite) {
    // Uneven rows of cut grass and ploughed soil. World coordinates keep
    // the same rows on the detailed ground grid and its coarser surround.
    const p = positionWorld.xz;
    const field = attribute('fieldWeight', 'float');
    const strip = groundNoise(vec2(p.x.mul(0.16), p.y.add(p.x.mul(0.21)).mul(1.7)));
    const flecks = groundNoise(p.mul(2.1));
    tone = tone.mul(strip.mul(0.31).add(flecks.mul(0.24)).mul(field).add(1));
  }
  material.colorNode = materialColor.mul(tone);
  material.normalNode = bumped(normalViewGeometry, detail.height);
  return material;
}

const lambert = () => BRDF_Lambert({ diffuseColor: diffuseColor.rgb }) as unknown as THREE.Node<'vec3'>;

/**
 * Toon lighting by the surface's own normal, as on everything else, times how much more or less sun the bumped normal
 * catches than the flat one: flat ground keeps its tone, and the relief is lit as it lies, softly, and only where the
 * sun reaches (lightColor carries the shadow). The ratio is held back when the sun is low and the ground flat to it.
 * The headlights, glancing along the road, light only the larger relief (`lampNormal`): the stones and small lumps,
 * tilted far against so low a light, would break the beam into blocks of light and dark.
 */
/** How many times as much of a lamp's light as its colour reflects `asphalt` (0–1) gets, where the light grazes the road at `flat` (the cosine of its angle to the road's normal). */
function asphaltLamp(flat: THREE.Node<'float'>, asphalt: THREE.Node<'float'>): THREE.Node<'float'> {
  const far = float(0.065).div(flat.max(0.007)).pow(ASPHALT_FAR_POWER).clamp(1, ASPHALT_FAR);
  return mix(1, far.mul(ASPHALT_LAMP), asphalt);
}

/**
 * The wet road throws a lamp's light back in a streak, where the lamp's mirror image lies: Blinn's highlight by the flat
 * normal, strongest at a slant, `gloss` (0–1) of it. Not for the sun, whose mirror image the wet road's mirror already shows.
 */
function wetStreak(data: THREE.LightingModelDirectInput, gloss: THREE.Node<'float'>) {
  const half = (data.lightDirection as THREE.Node<'vec3'>).add(positionViewDirection).normalize();
  const streak = normalViewGeometry.dot(half).clamp().pow(WET_SHINE);
  (data.reflectedLight.directSpecular as THREE.Node<'vec3'>).addAssign((data.lightColor as THREE.Node<'vec3'>).mul(streak).mul(schlick(WATER_F0, half)).mul(gloss).mul(WET_GLINT));
}

/** Plain diffuse lighting, with the streaks of the lamps on the wet road. */
class StreakLighting extends THREE.PhongLightingModel {
  constructor(
    private readonly gloss: THREE.Node<'float'>,
    private readonly asphalt: THREE.Node<'float'>,
  ) {
    super(false);
  }

  override direct(data: THREE.LightingModelDirectInput, builder: THREE.NodeBuilder) {
    const source = (data.lightNode as unknown as { light?: THREE.Light }).light;
    const lamp = !(source instanceof THREE.DirectionalLight);
    super.direct(lamp && !source?.userData.floodlight ? { ...data, lightColor: (data.lightColor as THREE.Node<'vec3'>).mul(asphaltLamp(normalViewGeometry.dot(data.lightDirection as THREE.Node<'vec3'>), this.asphalt)) } : data, builder);
    if (lamp) wetStreak(data, this.gloss);
  }
}

interface SnowShine {
  crystals: THREE.Node<'float'>;
  ice: THREE.Node<'float'>;
}

class GroundLighting extends THREE.LightingModel {
  constructor(
    private readonly lampNormal: THREE.Node<'vec3'> | null,
    private readonly gloss: THREE.Node<'float'> | null = null,
    private readonly asphalt: THREE.Node<'float'> | null = null,
    private readonly snow?: SnowShine,
  ) {
    super();
  }

  override direct(data: THREE.LightingModelDirectInput) {
    const toLight = data.lightDirection as THREE.Node<'vec3'>;
    const source = (data.lightNode as unknown as { light?: THREE.Light }).light;
    const sun = source instanceof THREE.DirectionalLight;
    const normal = sun || !this.lampNormal ? normalView : this.lampNormal;
    const flat = normalViewGeometry.dot(toLight);
    const toon = mix(0.7, 1, smoothstep(0.38, 0.42, flat));
    // A lamp's light on asphalt falls off with its slant, as on a paved road (StreakLighting), which asphaltLamp makes up for.
    const band = sun || !this.asphalt ? toon : mix(toon, flat.clamp(), this.asphalt);
    const relief = normal.dot(toLight).sub(flat).div(flat.max(0.3)).add(1).clamp(0.2, 1.8);
    const lit = (data.lightColor as THREE.Node<'vec3'>).mul(band.mul(relief));
    // Overhead floodlights need none of the boost for low car headlights.
    const light = sun || source?.userData.floodlight || !this.asphalt ? lit : lit.mul(asphaltLamp(flat, this.asphalt));
    (data.reflectedLight.directDiffuse as THREE.Node<'vec3'>).addAssign(light.mul(lambert()));
    if (sun && this.snow) {
      // Only direct light reaches the facets. The shadow map also masks the glints.
      const grazing = positionViewDirection.dot(toLight).negate().max(0);
      const glints = this.snow.crystals.mul(grazing);
      // A broken highlight on compressed snow. The broad road normal keeps
      // the sun streak stable while the car passes over fine-grained bumps.
      const reflected = reflect(positionViewDirection.negate(), normalViewGeometry);
      const streak = smoothstep(0.78, 0.995, reflected.dot(toLight));
      const shine = glints.add(this.snow.ice.mul(streak.mul(streak)));
      (data.reflectedLight.directSpecular as THREE.Node<'vec3'>).addAssign(light.mul(shine));
    }
    if (this.gloss && !sun) wetStreak(data, this.gloss);
  }

  // As three's toon lighting.
  override indirect(builder: THREE.NodeBuilder) {
    const { ambientOcclusion, irradiance, reflectedLight } = builder.context as {
      ambientOcclusion: THREE.Node<'float'>;
      irradiance: THREE.Node<'vec3'>;
      reflectedLight: { indirectDiffuse: THREE.Node<'vec3'> };
    };
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul(lambert()));
    reflectedLight.indirectDiffuse.mulAssign(ambientOcclusion);
  }
}

/**
 * The lines of a paved road, 1 where one lies: a dashed centre line and dashed edge lines a lane out from it, each as far
 * as `centre` and `edge` (0 or 1) let it. `across`: m left of the road's middle, `along`: m along the road.
 */
function roadLines(across: THREE.Node<'float'>, along: THREE.Node<'float'>, centre: THREE.Node<'float'>, edge: THREE.Node<'float'>, edgeAt: THREE.Node<'float'> = float(LANE)): THREE.Node<'float'> {
  const x = abs(across);
  const aa = x.fwidth().mul(0.7).max(0.004);
  const stroke = (from: THREE.Node<'float'>, width: number) => smoothstep(aa.add(width / 2), aa.negate().add(width / 2), abs(x.sub(from)));
  const dashed = ([dash, gap]: readonly [number, number]) => step(along.div(dash + gap).fract(), dash / (dash + gap));
  return max(stroke(float(0), LINE_WIDTH[0]).mul(dashed(CENTRE_DASH)).mul(centre), stroke(edgeAt, LINE_WIDTH[1]).mul(dashed(EDGE_DASH)).mul(edge));
}

/** `base` with the paint of `lines` (roadLines) on it, worn and dirty, the road's own grains showing through. */
function paintLines(base: THREE.Node<'vec3'>, p: THREE.Node<'vec2'>, lines: THREE.Node<'float'>): THREE.Node<'vec3'> {
  const worn = groundNoise(p.mul(5).add(2.3)).mul(0.12).add(groundNoise(p.mul(1.1).add(9.4)).mul(0.1)).add(0.78);
  // Bare grains break through the thinner stretches of paint.
  const chips = smoothstep(0.54, 0.76, worn.add(groundNoise(p.mul(23)).mul(0.28)));
  return mix(base, color(LINE_COLOR).mul(worn), lines.mul(chips.mul(0.65).add(0.32)));
}

/** Two worn tyre paths that move towards the inside of tight bends. */
function cornerWear(across: THREE.Node<'float'>, middle: THREE.Node<'float'>, curve: THREE.Node<'float'>, sheen: THREE.Node<'float'>) {
  const turn = smoothstep(0.006, 0.04, abs(curve));
  const apex = curve.mul(32).clamp(-1, 1).mul(middle.add(0.75));
  const arc = abs(abs(across.sub(apex)).sub(TRACK_MID));
  return smoothstep(0.06, 0.36, arc).oneMinus().mul(turn).mul(sheen.clamp(0, 1));
}

/** Sun-bleached binder and darker repairs. Both roads at a junction share the same patches. */
function asphaltTone(p: THREE.Node<'vec2'>) {
  const age = groundNoise(p.mul(0.095).add(13.7));
  const flecks = groundNoise(p.mul(0.64).add(3.2));
  const patch = smoothstep(0.22, 0.33, age.add(flecks.mul(0.25)));
  const faded = vec3(1.62, 1.48, 1.26).mul(flecks.mul(0.18).add(1));
  return mix(faded, vec3(1.1, 1.08, 1.04), patch.mul(0.85));
}

/**
 * The wheel tracks in gravel where the ground is the coarse grid (buildTracks): worn into the ground's own grain, wider and
 * clearer on some stretches than on others, with edges that fray and blur out into the gravel. All by the place in the
 * world, so nothing moves, and there is no seam where a loop closes.
 */
class LooseTrackMaterial extends WetMaterial {
  private readonly detail = gravelDetail();
  /** How much of the track is worn here, 0 to 1. */
  private readonly worn: THREE.Node<'float'>;

  constructor() {
    super();
    const p = positionWorld.xz;
    const stretch = groundNoise(p.mul(0.06).add(8.3));
    const half = stretch.mul(0.09).add(groundNoise(p.mul(0.31).add(3.7)).mul(0.07)).add(RUT_HALF);
    const ragged = groundNoise(p.mul(2.1).add(5.9)).mul(0.08).add(groundNoise(p.mul(8.7)).mul(0.04));
    const strength = smoothstep(-0.55, 0.25, stretch.add(groundNoise(p.mul(0.13).add(21.1)).mul(0.5))).mul(0.65).add(0.35);
    this.worn = smoothstep(-0.09, 0.11, abs(attribute('off', 'float')).sub(half).add(ragged)).oneMinus().mul(strength);
    // Out in the gravel the ground itself, whose tone differs a little, shows.
    this.alphaTestNode = float(0.5);
    this.opacityNode = step(0.06, this.worn);
    this.normalNode = bumped(normalViewGeometry, this.detail.height);
  }

  protected override ground(): THREE.Node<'vec3'> {
    return mix(color(COLORS.gravel!), vertexColor().rgb.mul(0.8), this.worn).mul(this.detail.tone);
  }

  protected override standing(): THREE.Node<'float'> {
    return mix(ROAD_WATER, TRACK_WATER, this.worn);
  }

  protected override water(): THREE.Node<'float'> {
    return this.standing().mul(wetness);
  }
}

/**
 * A paved crossing road: its asphalt not smooth, with the grains of its stone and patches worn and mended a shade apart;
 * outside it a gravel edge as along the forest roads, loose coarse stones, frayed out into the ground beside it.
 */
class PavedMaterial extends WetMaterial {
  constructor() {
    super();
    const xz = positionWorld.xz;
    // Ragged where the gravel thins out into the ground.
    const q = xz.add(attribute('loose', 'float').mul(13.1));
    const ragged = groundNoise(q.mul(0.9).add(7.3)).mul(0.25).add(groundNoise(q.mul(4)).mul(0.12));
    this.alphaTestNode = float(0.5);
    this.opacityNode = step(attribute('fray', 'float'), ragged.add(0.6));
  }

  override setupLightingModel(): THREE.LightingModel {
    return new StreakLighting(this.glossNode!, this.asphaltNode!);
  }

  protected override ground(): THREE.Node<'vec3'> {
    const xz = positionWorld.xz;
    const loose = attribute('loose', 'float');
    const grains = detailTexture(STONES, xz.mul(1 / 0.35)).r.sub(STONES_MEAN).mul(0.6);
    const coarse = detailTexture(STONES, vec2(xz.y, xz.x.negate()).mul(1 / 2).add(0.37)).r.sub(STONES_MEAN).mul(1.4);
    const patches = groundNoise(xz.mul(0.3).add(3.1)).mul(0.1).add(groundNoise(xz.mul(1.7).add(8.2)).mul(0.05));
    const tone = mix(vec3(1, 1, 1), color(LOOSE_TONE), loose);
    // Wet asphalt shines all over, the gravel along its edge not.
    this.glossNode = loose.oneMinus().mul(0.8).mul(wetness);
    this.asphaltNode = smoothstep(0.7, 0.3, loose);
    // The photographs the stage's own road has, of asphalt and of the stony ground along its edge.
    const turn = takingTurns(xz);
    const gravel = photoSurfaces ? photographed('rock_ground_02', xz, 3, 1.3, turn).tone : vec3(coarse.add(1));
    const base = photoSurfaces
      ? vertexColor().rgb.mul(tone).mul(patches.add(1)).mul(mix(vec3(luminance(photographed('asphalt_track', xz, 2, 1.2, turn).tone)), gravel, loose))
      : vertexColor().rgb.mul(tone).mul(mix(grains, coarse, loose).add(patches).add(1));
    // The lines (lane.z: the centre line, lane.w: the edge line on the vertex's side), on its asphalt only.
    const lane = attribute('lane', 'vec4');
    const wear = attribute('wear', 'vec2');
    const middle = wear.x.mul(0.5).mul(step(TWO_LANES / 2, wear.x));
    const streak = groundNoise(vec2(lane.x.mul(6), lane.y.mul(0.12))).mul(0.5).add(0.9);
    const tracks = abs(abs(abs(lane.x).sub(middle)).sub(TRACK_MID));
    const polish = smoothstep(0.1, 0.56, tracks).oneMinus().mul(0.16).mul(streak);
    const rubber = cornerWear(lane.x, middle, wear.y, streak);
    const asphalt = asphaltTone(xz).mul(polish.add(rubber.mul(0.36)).oneMinus());
    const worn = base.mul(mix(asphalt, vec3(1), loose));
    const painted = paintLines(worn, xz, roadLines(lane.x, lane.y, lane.z, lane.w).mul(this.asphaltNode!));
    // The top strip overlaps a lower gravel strip. Feather its colour into the stones before the cut.
    const edge = abs(lane.x).sub(wear.x).add(patches.mul(5)).add(luminance(gravel).sub(1).mul(0.16));
    const dust = smoothstep(-0.74, 0.25, edge).mul(loose.oneMinus());
    const grit = color(COLORS.gravel!).rgb.mul(color(LOOSE_TONE).rgb).mul(gravel);
    return mix(painted, grit, dust.mul(0.76));
  }
}

/**
 * The fine edge's ground (buildFineEdge): the vertex colour is the nearest road's surface, `side` the ground beyond
 * the bare earth. The borders road–earth (`edge.x`, m past the road's edge) and earth–ground (`lip`, m past the ditch's lip)
 * wander by a few decimetres in a noise and blend over a few more, with gravel spilt onto the earth and loose gravel
 * lighter along the road's edge, as on a gravel road rather than an asphalt one. The water follows the frayed edge.
 * On a winter road the snowbank starts there instead, its face in blue shadow, with loose snow and lumps on the road.
 */
class FineEdgeMaterial extends WetMaterial {
  /**
   * `frayed`: a road off the stage (buildUnpavedWays), whose verge ends ragged where `lip` (0 to 1 across it) reaches its rim.
   * `paved`: some of what it is drawn on is asphalt. Without it the shader leaves the asphalt out: it reads a photograph less.
   */
  constructor(
    private readonly verge: number,
    private readonly winter: boolean,
    private readonly reach: number,
    private readonly frayed = false,
    private readonly paved = false,
    private readonly fineGravel = false,
  ) {
    super();
    if (winter) outsideCabin(this);
    if (!frayed) return;
    const q = positionWorld.xz;
    this.alphaTestNode = float(0.5);
    this.opacityNode = step(attribute('lip', 'float'), groundNoise(q.mul(0.9).add(7.3)).mul(0.25).add(groundNoise(q.mul(4)).mul(0.12)).add(0.6));
  }

  /** The verge's colour (and with it the season), the reach and the paving are baked into the shader, and three.js would otherwise reuse another's. */
  override customProgramCacheKey(): string {
    return `${super.customProgramCacheKey()}${this.verge}${this.frayed}${this.reach}${this.paved}${this.fineGravel}`;
  }

  protected override get icy(): boolean {
    return this.winter;
  }

  private snowShine?: SnowShine;
  private offRoadNode?: THREE.Node<'float'>;

  /** The ground's relief in metres, built by ground(), which runs before the normal and the ambient occlusion are set up. */
  private heightNode?: THREE.Node<'float'>;

  /**
   * Where the wheel tracks are drawn here: how deep water would stand on the road, in depth()'s units, not faded with
   * distance (ground()), and how glossy the road is, 0–1.
   */
  private belowNode?: THREE.Node<'float'>;
  /** The relief without the stones, grains and small lumps, which the headlights light (GroundLighting). */
  private lampHeightNode?: THREE.Node<'float'>;

  override setupNormal(): THREE.Node {
    return this.heightNode ? bumped(normalView, this.heightNode) : super.setupNormal();
  }

  override setupLightingModel(): THREE.LightingModel {
    return new GroundLighting(this.lampHeightNode ? bumped(normalViewGeometry, this.lampHeightNode) : null, this.glossNode ?? null, this.asphaltNode ?? null, this.snowShine);
  }

  /**
   * 0 on the road, 1 off it. Built once: the ground and the water each ask for it, and three.js would put three more
   * noises in the shader for every graph built anew.
   */
  private offRoad(): THREE.Node<'float'> {
    if (this.offRoadNode) return this.offRoadNode;
    const p = positionWorld.xz;
    const fray = groundNoise(p.mul(0.7)).mul(0.3).add(groundNoise(p.mul(2.3)).mul(0.15)).add(groundNoise(p.mul(7)).mul(0.06));
    if (this.fineGravel) {
      const ragged = fray.mul(1.7).add(groundNoise(p.mul(0.21)).mul(0.28));
      return (this.offRoadNode = smoothstep(-0.09, 0.45, attribute('edge', 'vec2').x.add(ragged)));
    }
    return (this.offRoadNode = smoothstep(-0.12, 0.22, attribute('edge', 'vec2').x.add(fray)));
  }

  private pairsNode?: { across: THREE.Node<'float'>; laneMiddle: THREE.Node<'float'> };

  /**
   * The pairs of wheel tracks, which wander as buildTracks' ribbons do: one pair down the middle, or on a road wide enough
   * for two lanes one in each lane, for the traffic both ways. `across`: metres from the middle the pairs wander about;
   * `laneMiddle`: metres from there to a pair's middle.
   */
  private pairs(): { across: THREE.Node<'float'>; laneMiddle: THREE.Node<'float'> } {
    if (this.pairsNode) return this.pairsNode;
    const lane = attribute('lane', 'vec4');
    const drift = TRACK_DRIFT.reduce<THREE.Node<'float'>>((sum, [a, f, ph]) => sum.add(sin(lane.y.mul(f).add(ph)).mul(a)), float(0));
    const laneMiddle = max(lane.z.negate().sub(1), lane.z.sub(this.winter ? 2 : 1)).max(0);
    return (this.pairsNode = { across: abs(lane.x.sub(drift)), laneMiddle });
  }

  /** Metres from the middle of the nearer pair of wheel tracks. */
  private fromPair(): THREE.Node<'float'> {
    const { across, laneMiddle } = this.pairs();
    return abs(across.sub(laneMiddle));
  }

  /**
   * 1 on the strips no wheel runs on, where the loose stuff gathers: between the two tracks of a pair, and down the
   * middle of a road with a pair in each lane, as far from the inner tracks as a pair's own strip is from its tracks.
   */
  private ridge(): THREE.Node<'float'> {
    const { across, laneMiddle } = this.pairs();
    const inner = laneMiddle.sub(2 * TRACK_MID - RIDGE_HALF[0]);
    return max(smoothstep(RIDGE_HALF[0], RIDGE_HALF[1], this.fromPair()).oneMinus(), smoothstep(inner, inner.add(RIDGE_HALF[1] - RIDGE_HALF[0]), across).oneMinus());
  }

  /** Metres from the middle of the nearer wheel track on gravel and asphalt; far off on other surfaces, whose tracks are buildTracks' ribbons. */
  private fromTrack(): THREE.Node<'float'> {
    return abs(this.fromPair().sub(TRACK_MID)).add(abs(attribute('lane', 'vec4').z).min(1).oneMinus().mul(9));
  }

  /** 1 in the rut in the middle of a wheel track on gravel or asphalt, where the water stands as in buildTracks' ribbons. */
  private rut(): THREE.Node<'float'> {
    return smoothstep(RUT_HALF - 0.03, RUT_HALF + 0.03, this.fromTrack()).oneMinus();
  }

  protected override water(): THREE.Node<'float'> {
    return this.offRoad().oneMinus().mul(mix(ROAD_WATER, TRACK_WATER, this.rut())).mul(wetness);
  }

  protected override standing(): THREE.Node<'float'> {
    return super.standing().add(this.rut().mul(TRACK_WATER - ROAD_WATER));
  }

  /** Drawn out along the road, so the water lies in long puddles down the wheel tracks. */
  protected override hollows(): THREE.Node<'float'> {
    const lane = attribute('lane', 'vec4');
    return groundNoise(vec2(lane.x.mul(0.5), lane.y.mul(0.07))).mul(0.6).add(groundNoise(positionWorld.xz.mul(1.3)).mul(0.1));
  }

  /** Where the wheel tracks are drawn here, the water stands where the road's relief dips below its pond level (ground()). */
  protected override depth(): THREE.Node<'float'> {
    if (!this.belowNode) return super.depth();
    return mix(super.depth(), this.belowNode, abs(attribute('lane', 'vec4').z).min(1).mul(this.offRoad().oneMinus()));
  }

  /**
   * How deep water stands over a road whose surface is `surface` m high: 0.8 at `level`, the deep middle `deep` m below.
   * In rain and thaw the water lies flat over the hollows, so the relief is cut off at that level. `lit` is the
   * surface without its stones and small lumps, for the headlights. The light sees the surface `relief` times as deep,
   * but for its `fine` part (the stones), which it sees whole.
   */
  private pond(surface: THREE.Node<'float'>, lit: THREE.Node<'float'>, level: THREE.Node<'float'>, deep: THREE.Node<'float'>, tracked: THREE.Node<'float'>, relief: THREE.Node<'float'> = float(1), fine: THREE.Node<'float'> = float(0)) {
    this.belowNode = level.sub(surface).mul(float(0.15).div(deep)).add(0.8);
    const water = mix(-1, level, wetness);
    const onRoad = tracked.mul(this.offRoad().oneMinus()).mul(smoothstep(this.reach, this.reach - 45, positionView.length()));
    this.heightNode = surface.sub(fine).mul(relief).add(fine).max(water.mul(relief)).mul(onRoad);
    this.lampHeightNode = lit.max(water).mul(relief).mul(onRoad);
    // Less of the sky reaches down into the tracks and hollows: their light from the sky (the only light in rain, and
    // in the trees' shade) is darker, under the water's mirror, which setupOutput lays on top. Wet, at the pools' depth.
    const shade = (height: THREE.Node<'float'>) => height.mul(2).add(1).clamp(0.65, 1);
    const ao = mix(shade(this.heightNode), shade(surface.max(water).mul(onRoad)), wetness);
    this.aoNode = this.contact ? ao.mul(this.contact.mul(0.76).oneMinus()) : ao;
  }

  protected override ground(): THREE.Node<'vec3'> {
    const p = positionWorld.xz;
    const edge = attribute('edge', 'vec2').x;
    const lane = attribute('lane', 'vec4');
    // The wheels pack two smooth tracks and push the loose stuff out of them, into a ridge between and along the edges.
    const packed = smoothstep(PACKED_HALF[0], PACKED_HALF[1], this.fromTrack().add(groundNoise(p.mul(1.1).add(2.7)).mul(0.1))).oneMinus();
    const ridge = this.ridge();
    // Swells about a metre long, and smaller lumps on them. So low a light as the headlights shows only the swells, and
    // those lower, or it would break the beam up into stripes.
    const swells = groundNoise(p.mul(1.1).add(5.3)).mul(SWELLS);
    const lumps = swells.add(groundNoise(p.mul(3.7).add(1.9)).mul(LUMPS));
    const sheen = groundNoise(vec2(lane.x.mul(6), lane.y.mul(0.12)).add(4.1)).mul(0.5).add(0.9);
    if (this.winter) {
      const packedSnow = packed.mul(lane.w);
      const snowRidge = ridge.mul(lane.w);
      const ragged = edge.add(groundNoise(p.mul(0.8)).mul(0.25)).add(groundNoise(p.mul(2.7)).mul(0.12));
      // Where a car has pressed the bank down (SnowDents) it has no face left, and the snow is packed, a little darker and bluer.
      const pressed = this.frayed ? float(0) : attribute('lip', 'float');
      const standing = pressed.oneMinus();
      // Low winter sunlight leaves the bank's face towards the road in blue shadow, and the hollows between its lumps are darker.
      const face = smoothstep(0.1, 0.7, ragged).mul(smoothstep(1.3, 1.9, ragged).oneMinus()).mul(0.65).mul(sunlit).mul(standing);
      const bankFace = smoothstep(0.25, 0.65, edge).mul(smoothstep(1.25, 2.2, edge).oneMinus()).mul(standing);
      // Include height so the chip pattern does not stretch down the steep cut.
      const bankUv = vec2(lane.y, edge.add(positionWorld.y));
      const chips = groundNoise(bankUv.mul(4.2));
      const hollows = chips.add(0.3).max(0).mul(bankFace).mul(0.16);
      const toe = smoothstep(0.05, 0.42, ragged).mul(smoothstep(0.5, 0.98, ragged).oneMinus()).mul(standing);
      const bank = mix(attribute('side', 'vec3'), color(BANK_SHADE), face).mul(mix(vec3(1), vec3(0.78, 0.75, 0.71), toe)).mul(hollows.oneMinus()).mul(ragged.sub(edge).mul(0.22).add(1)).mul(mix(vec3(1), vec3(0.84, 0.88, 0.94), pressed));
      // Loose snow along the road's edge in patches, and lumps fallen off the bank.
      const loose = smoothstep(-1.3, -0.1, edge).mul(smoothstep(-0.1, 0.5, groundNoise(p.mul(0.9).add(7.3)))).mul(0.7);
      const clodNoise = groundNoise(p.mul(3.5));
      const nearBank = smoothstep(-1.2, -0.3, edge);
      const clods = smoothstep(0.5, 0.58, clodNoise).mul(nearBank);
      // Rounded: the clods' sharp painted edge would light as a ring.
      const clodTops = smoothstep(0.42, 0.66, clodNoise).mul(nearBank);
      // The road's snow: tracks packed into ruts, polished greyer and icy, with loose snow in a ridge between them, swells,
      // and the clods off the bank standing up. In thaw the slush and water stand in the lowest stretches of the ruts.
      const snowy = lane.z.sub(1).clamp(0, 1);
      // A narrow polished strip inside the older, wider rut. Reuse the grader
      // streaks and snow mottling to break it up without more noise samples.
      const patch = groundNoise(vec2(lane.x.mul(0.46), lane.y.mul(0.095)).add(3.1));
      const dry = wetness.oneMinus();
      const depth = sheen.add(patch.mul(0.91)).sub(0.3).saturate();
      const track = this.fromTrack().add(swells.mul(0.72)).add(patch.mul(0.085));
      const strip = smoothstep(0.06, 0.29, track).oneMinus().mul(depth).mul(packedSnow);
      const ice = strip.mul(dry).mul(snowy).mul(loose.oneMinus());
      // The tyres push powder onto both lips of each rut. Retain the original
      // heights in thaw so the pools of slush stay in the same hollows.
      const lip = smoothstep(0.045, 0.19, abs(track.sub(0.39))).oneMinus().mul(depth).mul(lane.w).mul(dry);
      const profile = packedSnow.mul(-0.05).add(snowRidge.mul(0.04)).add(loose.mul(0.02));
      const reliefDepth = lip.mul(0.017).sub(strip.mul(dry).mul(0.016));
      const surface = profile.add(reliefDepth).add(lumps.mul(0.4).mul(ice.mul(-0.64).add(1))).add(clodTops.mul(0.04)).mul(snowy);
      // Without the clods: lit from the lamps' low and moving angle, their dark sides would turn and crawl as the car drives.
      const lit = profile.add(swells.mul(0.15)).mul(snowy);
      this.pond(surface, lit, float(SNOW_POND_LEVEL), float(0.03), snowy);
      // Reuse the road noise for crumbled snow. Fade the relief before it
      // shimmers at distance and keep it out of the moving headlight beam.
      const crumble = clodNoise.mul(0.022).sub(chips.mul(0.015));
      const relief = (lite ? crumble : crumble.add(detailTexture(STONES, bankUv.mul(0.18)).g.mul(0.006))).mul(bankFace);
      const nearby = smoothstep(12, 42, positionView.length()).oneMinus();
      this.heightNode = this.heightNode!.add(relief.mul(nearby));
      const roadMask = this.offRoad().oneMinus();
      const gloss = packedSnow.mul(mix(0.12, 0.8, wetness)).mul(sheen).mul(snowy);
      this.glossNode = gloss.add(ice.mul(0.42)).mul(roadMask);
      // Reuse the mipmapped grain so tiny crystals merge at distance instead of flickering.
      if (!lite) {
        const grain = detailTexture(STONES, p.mul(0.8)).r;
        const crystals = smoothstep(0.72, 0.92, grain).mul(0.13).mul(dry).mul(snowy).mul(ice.oneMinus());
        this.snowShine = { crystals, ice: ice.mul(roadMask).mul(0.26) };
      }
      let tracked = packedSnow.mul(snowy).mul(sheen.mul(0.14).sub(0.21)).add(1);
      {
        // Narrow polished tyre prints inside the broader packed bed. A previous pair
        // wanders across the fresh tracks, fading in and out along the road.
        const streaks = groundNoise(vec2(lane.x.mul(15), lane.y.mul(1.7)));
        const tread = smoothstep(0.06, 0.19, this.fromTrack().add(streaks.mul(0.065))).oneMinus();
        const oldCentre = sin(lane.y.mul(0.073)).mul(0.37).add(sin(lane.y.mul(0.021)).mul(0.24));
        const oldDist = abs(abs(lane.x.sub(oldCentre)).sub(this.pairs().laneMiddle).abs().sub(TRACK_MID));
        const wear = patch.mul(0.65).add(0.45).clamp(0, 1);
        const old = smoothstep(0.045, 0.17, oldDist).oneMinus().mul(wear);
        const polish = max(tread, old).mul(snowy);
        tracked = tracked.sub(polish.mul(streaks.mul(0.16).add(0.19))).add(streaks.mul(0.055).mul(snowy));
        this.glossNode = this.glossNode.add(polish.mul(0.38).mul(dry).mul(roadMask));
      }
      // Two-lane roads carry older, overlapping wheel paths. Keep the existing single
      // pair on narrow roads and fade the stains out before the loose bank and in thaw.
      // Above 7 m each lane centre is one quarter of the road width from the middle.
      const offset = this.pairs().laneMiddle;
      const traffic = smoothstep(0.1, 1.75, offset).mul(0.64).add(smoothstep(1.75, 2, offset).mul(0.36));
      const wheel = this.fromPair().sub(TRACK_MID);
      const wander = sin(lane.y.mul(0.061).add(lane.x)).mul(0.11);
      const old = abs(wheel.add(wander).sub(0.23));
      const recent = abs(wheel.sub(wander).add(0.14));
      const wear = smoothstep(0.04, 0.38, old).oneMinus().mul(0.12)
        .add(smoothstep(0.03, 0.24, recent).oneMinus().mul(0.16)).add(packedSnow.mul(0.06));
      const polish = wear.mul(depth.mul(0.68).add(0.53)).mul(traffic).mul(snowy).mul(wetness.oneMinus()).mul(sheen).mul(smoothstep(-0.65, -0.05, edge).oneMinus());
      // Older passes cut between the main arcs, leaving a diffuse third track
      // through the churned snow instead of a clean fork in the ruts.
      const crossing = lane.w.oneMinus().mul(snowy).mul(wetness.oneMinus());
      const cut = abs(abs(lane.x.add(wander.mul(2))).sub(TRACK_MID));
      const churn = smoothstep(0.05, 0.51, cut).oneMinus().mul(sheen).mul(crossing).mul(0.23);
      const packedTint = mix(vec3(1), vec3(0.78, 0.84, 0.93), ice);
      // The loose shoulders keep their granular texture where the ruts are smooth.
      const powder = clodNoise.mul(0.095).mul(packedSnow.oneMinus()).mul(dry).mul(nearby);
      const road = vertexColor().rgb.mul(tracked).mul(polish.add(churn).oneMinus()).mul(patch.mul(0.065).add(powder).add(1)).mul(packedTint);
      const ridged = max(max(loose, clods), max(snowRidge.mul(0.4), lip.mul(0.66)).mul(snowy));
      return mix(mix(road, color(this.verge), ridged), bank, this.offRoad());
    }
    const q = p.add(31.7);
    const fray = groundNoise(q.mul(0.5)).mul(0.45).add(groundNoise(q.mul(1.9)).mul(0.2)).add(groundNoise(q.mul(6)).mul(0.08));
    const detail = floorDetail(this.fineGravel);
    // The stones from photographs, in the pictures' own sizes, instead of drawn (the lite mode's): packed ground in the
    // wheel tracks, stony ground where the gravel lies loose and on the verge of either kind of road, and smooth asphalt.
    const turn = takingTurns(p);
    const shot = photoSurfaces ? { tracks: photographed('ground_grey', p, 1, 1.3, turn), strewn: photographed('rock_ground_02', p, 3, 1.3, turn) } : null;
    const tarmac = photoSurfaces && this.paved ? photographed('asphalt_track', p, 2, 1.2, turn) : null;
    const beyond = smoothstep(-0.36, 0.49, attribute('lip', 'float').add(fray.mul(1.35)));
    const bare = mix(color(this.verge), attribute('side', 'vec3'), beyond);
    const earth = bare.mul(shot ? mix(shot.strewn.tone, detail.tone, beyond) : detail.tone);
    // Gravel as on a forest road in summer: the wheels pack two pale, smooth tracks and throw the stones out of them, so
    // the gravel lies loose, coarser and darker, in a ridge between the tracks and along the road's edges.
    const gravel = lane.z.clamp(0, 1);
    const asphalt = this.paved ? lane.z.negate().clamp(0, 1) : null;
    // Only on the road itself: the ground beside it is as light as gravel, and the far boost would burn it white.
    this.asphaltNode = asphalt?.mul(smoothstep(0.5, 0.1, this.offRoad()));
    const shoulder = smoothstep(-1.5, -0.5, edge.add(groundNoise(p.mul(0.9).add(7.3)).mul(0.4)));
    const loose = mix(max(shoulder, max(ridge.mul(LOOSE_RIDGE), LOOSE_BODY)), 0, packed).mul(gravel);
    // Break up the polished strips along their length. Reuse the grader's
    // streaks and the inside line already calculated for asphalt.
    const curve = attribute('edge', 'vec2').y;
    const rubber = cornerWear(lane.x, this.pairs().laneMiddle, curve, sheen);
    const along = vec2(lane.x.mul(5), lane.y.mul(0.06));
    const sweep = groundNoise(along);
    const rake = groundNoise(along.mul(vec2(3.1, 1.7)).add(11.3));
    const scuff = max(rubber, lane.w.oneMinus().mul(packed)).mul(gravel);
    const streaks = sweep.mul(0.105).add(rake.mul(0.065)).mul(loose.oneMinus()).mul(gravel);
    // Finer exposed binder under hard braking, loose fans of grit between
    // passes. Only the finish changes, not the ruts or water in roadShape.
    const patch = groundNoise(p.mul(0.35).add(3.1));
    const fans = loose.mul(sweep.mul(0.72).add(fray).add(0.96)).add(patch.mul(0.52).sub(0.085).max(0).mul(gravel));
    const scattered = mix(fans.mul(rubber.mul(-0.74).add(1)).saturate(), loose, wetness);
    const scatter = this.fineGravel ? mix(loose, scattered, 0.25) : scattered;
    // The stones themselves, small in the packed gravel and larger in the loose; the texture's mipmaps fade them out with distance.
    const fine = detailTexture(STONES, p.mul(1 / 0.7));
    const coarse = detailTexture(STONES, vec2(p.y, p.x.negate()).mul(1 / 2).add(0.37));
    // Fine, pale aggregate through the wheel paths, coarse stone at the margins.
    const strewn = this.fineGravel ? smoothstep(0.38, 1, scatter).mul(shoulder.mul(0.76).add(0.24)) : smoothstep(0.05, 0.45, scatter);
    // Soaked, the stones darken less than the gaps between them, which fill with water and mud.
    const stones = shot ? float(0) : mix(fine.r.sub(STONES_MEAN).mul(0.5), coarse.r.sub(STONES_MEAN).mul(1.4), loose).mul(gravel).mul(wetness.mul(0.8).add(1));
    // The gravel's relief in metres, which GroundLighting lights as the sun falls on it: the wheel tracks worn into the
    // road with the loose ridge between, lumps and hollows, and the stones standing out of the gravel. On the road only,
    // and faded out with distance, where the lumps would glitter from pixel to pixel. Graphics only: the tyres don't feel it.
    const ruts = packed.mul(GRAVEL_RUT).add(ridge.mul(GRAVEL_RIDGE));
    const pebbles = shot ? mix(shot.tracks.height.mul(this.fineGravel ? 0.003 : 0.008), shot.strewn.height.mul(this.fineGravel ? 0.016 : 0.04), strewn) : mix(fine.g.mul(0.003), coarse.g.mul(0.03), loose);
    // Asphalt is smoother: shallow ruts worn by studded tyres, faint swells, and the grains of its stone.
    const paving = packed.mul(ASPHALT_RUT).add(lumps.mul(ASPHALT_LUMPS)).add(tarmac ? tarmac.height.mul(0.006) : fine.g.mul(0.0003));
    // In rain only the tallest stones stand above the ponds. The shallow asphalt ruts' water is deep at a few millimetres.
    const loosely = lumps.add(ruts).add(pebbles).mul(gravel);
    const surface = asphalt ? loosely.add(paving.mul(asphalt)) : loosely;
    const swept = swells.mul(0.35).add(ruts).mul(gravel);
    const lit = asphalt ? swept.add(packed.mul(ASPHALT_RUT).add(swells.mul(0.03)).mul(asphalt)) : swept;
    const level = asphalt ? mix(POND_LEVEL, ASPHALT_POND_LEVEL, asphalt) : float(POND_LEVEL);
    const deep = asphalt ? mix(0.019, 0.004, asphalt) : float(0.019);
    const tracked = asphalt ? gravel.add(asphalt) : gravel;
    this.pond(surface, lit, level, deep, tracked, mix(1, GRAVEL_RELIEF, gravel), pebbles.mul(gravel));
    this.heightNode = this.heightNode!.add((shot ? mix(shot.strewn.height.mul(0.04), detail.height, beyond) : detail.height).mul(this.offRoad()));
    // The packed tracks are smooth and shine wet, broken by their grit; the loose gravel only a little, between its stones.
    // Wet asphalt shines all over, most in the tracks the tyres have polished.
    const proud = shot ? mix(shot.tracks.height.mul(0.6), shot.strewn.height, strewn) : coarse.g.mul(loose).add(fine.g.mul(0.6));
    const gravelGloss = mix(0.12, 0.9, packed).mul(proud.oneMinus().max(0)).mul(gravel);
    const looseGloss = gravelGloss.mul(sheen);
    const gloss = asphalt ? looseGloss.add(mix(0.7, 0.95, packed).mul((tarmac ? tarmac.height : fine.g).mul(0.3).oneMinus()).mul(asphalt).mul(sheen.mul(0.4).add(0.6))) : looseGloss;
    this.glossNode = gloss.mul(wetness).mul(this.offRoad().oneMinus());
    const tone = mix(vec3(1, 1, 1), color(this.fineGravel ? 0xf3f2ed : LOOSE_TONE), scatter);
    // The asphalt's stone grains, and its tracks polished a little darker, as buildTracks' ribbons were.
    const grains = shot || !asphalt ? float(0) : fine.r.sub(STONES_MEAN).mul(0.12).mul(asphalt);
    const polished = (asphalt ? packed.mul(0.16).add(rubber.mul(0.36)).mul(asphalt).oneMinus() : float(1))
      .add(packed.mul(gravel).mul(0.09)).sub(scuff.mul(rake.mul(0.16).add(0.26)));
    const hue = gravelHue(p, patch);
    const varied = mix(vec3(1, 1, 1), this.fineGravel ? mix(hue, vec3(1.29, 1.33, 1.39), 0.75) : hue, gravel);
    const paths = this.fineGravel
      ? packed.mul(patch.mul(0.18).add(0.045)).sub(ridge.mul(sweep.mul(0.15).add(0.028))).mul(gravel).add(0.98)
      : float(1);
    const drawn = vertexColor().rgb.mul(paths).mul(tone).mul(polished).mul(varied).mul(streaks.add(stones).add(grains).add(patch.mul(0.05)).add(1));
    // The photographs' grain on the road's own colour. Of the asphalt's only its light and dark: its hue would brown the road.
    const grain = this.fineGravel ? gravel.mul(shoulder.mul(0.36).add(0.48)) : gravel;
    const grained = shot ? drawn.mul(mix(vec3(1, 1, 1), mix(shot.tracks.tone, shot.strewn.tone, strewn), grain)) : drawn;
    const base = tarmac && asphalt ? grained.mul(mix(float(1), luminance(tarmac.tone), asphalt)) : grained;
    // Lines on asphalt wide enough for a shoulder, as on a paved road (PavedMaterial), except where a paved road draws its
    // own (lane.w). Half the road's width is twice the lane tracks' distance from the middle.
    const lined = (asphalt: THREE.Node<'float'>) => {
      const narrow = step(2, lane.w);
      const wide = step(LANE + 0.3, lane.z.negate().sub(1).max(0).mul(2)).mul(lane.w.min(1));
      const edgeAt = mix(float(LANE), lane.w.sub(1), narrow);
      const binder = asphaltTone(p);
      const aged = base.mul(mix(vec3(1), this.fineGravel ? binder.mul(vec3(1.02, 1.12, 1.25)) : binder, asphalt));
      return paintLines(aged, p, roadLines(lane.x, lane.y, wide, max(wide, narrow), edgeAt).mul(asphalt));
    };
    const road = asphalt ? lined(asphalt) : base;
    // Fans of grit break up the tarmac boundary. On gravel the same strip is darker, loose earth.
    const gritHeight = shot ? shot.strewn.height : coarse.r;
    const bank = edge.add(fray.mul(1.6)).add(gritHeight.sub(0.5).mul(0.5));
    const shoulderDust = smoothstep(-0.74, 0.12, bank).mul(packed.oneMinus());
    // Keep loose grit outside the painted edge on narrow paved roads.
    const dust = asphalt ? shoulderDust.mul(step(2, lane.w).mul(asphalt).mul(smoothstep(-0.2, 0, edge).oneMinus()).oneMinus()) : shoulderDust;
    const soil = road.mul(vec3(0.78, 0.69, 0.6));
    const grit = asphalt ? mix(soil, earth, asphalt.mul(0.68)) : soil;
    const margin = mix(road, grit, dust.mul(tracked));
    if (this.fineGravel) {
      // Interleave binder, loose aggregate and turf at the irregular verge.
      const growth = smoothstep(-0.12, 0.49, bank.add(patch.mul(0.38)));
      // Pale crushed stone on the loose shoulder, muted when wet.
      const gritBand = smoothstep(-0.85, -0.15, bank).mul(gravel).mul(packed.oneMinus());
      const pale = road.mul(vec3(1.18, 1.19, 1.21)).mul(wetness.mul(-0.21).add(1));
      return mix(mix(margin, pale, gritBand), earth, max(this.offRoad(), growth.mul(0.8)));
    }
    // A few stones spilt onto the earth, close to the road.
    const spill = smoothstep(0.5, 0.6, groundNoise(p.mul(4))).mul(smoothstep(1, 0, edge));
    return mix(margin, mix(earth, margin, spill.mul(0.6)), this.offRoad());
  }
}
