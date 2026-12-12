import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, color, diffuseColor, instanceColor, max, mix, mx_noise_float, positionWorld, smoothstep, vec3, vec4, vertexColor } from 'three/tsl';
import { DECK_EDGE, FENCE_OFFSET, isMeadow, STAGE_CORRIDOR, START_S, STREAM_STRAIGHT, type Landmark, type Stage, type Stream } from '../physics/stage';
import { lite } from '../quality';
import { rng } from '../physics/rng';
import { POLE_HEIGHT, POLE_RADIUS } from '../physics/barriers';
import { poleColor } from './barriers';
import { COLORS } from './terrain';
import { buildLandmarks, WATER_F0, waterColor, waterMaterial } from './landmarks';
import { buildSponsorSigns, FINISH_BOARDS, START_BOARDS } from './sponsorSigns';
import { schlick, skyTone } from './lighting';
import { slush, wetness } from './weather';

const VERGE = 0x6f5a3e;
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
const AUTUMN_VERGE = 0x7a5d38;
/** The bare ground under a bridge's deck. */
const CUTTING = 0x5e5547;
/** Birch, aspen and rowan crowns in autumn: mostly yellow, some orange and red, a few still green-yellow. */
const AUTUMN_LEAVES = [0xe3b93a, 0xe3b93a, 0xd9a12c, 0xd9a12c, 0xcf7a2a, 0xb9482a, 0xa7a742];
/** Birch and aspen crowns in summer, lighter than the spruces. */
const SUMMER_LEAVES = [0x7fa64a, 0x6f9a42, 0x88ad50, 0x76a046];
/** Bare birches and aspens far off in winter: the twigs read as a grey-brown haze. */
const BARE_TWIGS = [0x8d8079, 0x7f746f, 0x978a82];
/** Their boughs along the road, where each one shows: dark purple-brown against the snow. */
const BARE_BOUGHS = [0x75625c, 0x695751, 0x806c64];
/** Pine crowns: darker and bluer than the spruces. */
const PINE_GREEN = [0x3d5f3a, 0x43663c, 0x385834];
/** Pine bark: reddish brown, and paler and redder up the stem. */
const PINE_BARK = 0x9a5f3c;
/** Share of the trees that are deciduous on autumn stages without forest data; the rest stay spruces. */
const DECIDUOUS = 0.45;
/** Snow-covered forest floor on winter stages. */
const WINTER_FOREST = 0xf2f5f7;
const BANK_SHADE = 0xaab9cd;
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
/** The trees, bushes and edge forest are instanced per tile of this size (m), so the ones out of sight are culled. */
const TILE = 400;
/** The top of an edge-forest cone at scale 1 (m). */
const EDGE_TOP = 8;
/** The name of every tiled mesh, which `tileCuller` hides beyond the fog. */
const TILE_NAME = 'tile';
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
/** On the inside of a hairpin the grid has no hole but lies this far (m) under the fine rows, and shows where they leave a gap. */
const FINE_UNDER = 0.1;
/** The fine rows' columns beyond the road's edge (m): close together over the ditch, wider beyond it. */
const FINE_BEYOND = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 4.5, FINE_BAND];
const EDGE_GREEN = [0x4f7a4a, 0x46703f, 0x58804c, 0x3f6638];
/** Spruces far off on winter stages: snow-laden, with a little green showing. */
const EDGE_WINTER = [0xc9d6d0, 0xb4c7bd, 0xdbe3e4, 0x9fb5a8];

/**
 * Terrain for a stage: a grid over the stage's extent where only vertices near the road are kept, in tiles that
 * `tileCuller` and frustum culling skip when out of sight, as are the trees and bushes along the road.
 * `parts` limits the corridor, its trees, landmarks and roadside to those stretches ([from, to] in metres along the road),
 * for a backdrop that only shows a few places; building the whole corridor takes seconds on a long stage.
 * shortcut: roads that come closer to themselves than 2 × STAGE_CORRIDOR give overlapping meshes;
 * switch to a band along the spline if stages start getting hairpins.
 */
export function buildStage(stage: Stage, parts?: [number, number][]): THREE.Group {
  const steps = stageSteps(stage, parts);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** `buildStage` in steps, yielding how far it has come (0–1) between them so a loading screen can show it. */
export function* stageSteps(stage: Stage, parts?: [number, number][]): Generator<number, THREE.Group> {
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
  const areaColors = stage.def.autumn ? AUTUMN_AREA : AREA;
  const groundMat = new WetMaterial();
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
    yield GROUND * (done++ / tiles.size);
    const i0 = (tile % ntx) * T - 1;
    const j0 = Math.floor(tile / ntx) * T - 1;
    index.fill(-1);
    const positions: number[] = [];
    const colors: number[] = [];
    const wet: number[] = [];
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
        const hole = fine && !(span && stage.underBridge(x, z)) && hit.d < hit.width / 2 + FINE_HOLE && hit.s > FINE_ROW && hit.s < stage.xs.length - 1 - FINE_ROW;
        const onDeck = hit.d <= hit.width / 2 + DECK_EDGE;
        const { d, width, surface, s, side: lr } = stage.withSpurs(hit, x, z);
        const hw = width / 2;
        const area = stage.def.winter ? null : stage.areaAt(s, lr);
        road.setHex(COLORS[surface]!);
        const bare = fine && !stage.def.winter ? smooth(hw + FINE_LIP + 0.2, hw + FINE_LIP + 0.5, d) : smooth(hw + 2, hw + 6, d);
        side.setHex(stage.def.winter ? COLORS.snowbank! : surface === 'snow' ? COLORS.snow! : stage.def.autumn ? AUTUMN_VERGE : VERGE).lerp(c.setHex(forest), bare);
        if (area && area.lm.kind !== 'lake') side.lerp(c.setHex(areaColors[areaKey(area.lm)]!), area.t * smooth(hw + 3, hw + 7, d));
        c.copy(road).lerp(side, smooth(hw - 0.2, hw + 0.4, d)).multiplyScalar(0.93 + cellNoise(i, j) * 0.14);
        // The inside of the snowbank facing the road lies in blue shadow, as in low winter sunlight.
        if (stage.def.winter) c.lerp(side.setHex(BANK_SHADE), 0.9 * smooth(hw + 0.1, hw + 0.7, d) * (1 - smooth(hw + 1.3, hw + 1.9, d)));
        // Under a bridge the ground drops to the cutting or stream the deck spans (render/landmarks.ts draws the deck).
        const gap = onDeck ? stage.underBridge(x, z) : null;
        if (gap) c.setHex(CUTTING);
        index[lj * W + li] = positions.length / 3;
        const under = hole && (span !== null || pinched[Math.round(hit.s)] === Math.sign(hit.side));
        inHole.push(hole && !under);
        // Past a bridge's end, where the rows have taken over, the grid's last cells dive under them, or they show through.
        const dive = hole && !stage.underBridge(x, z, FINE_ROW) && stage.underBridge(x, z, 4 * FINE_ROW);
        positions.push(x, (gap ? gap.y : stage.heightAt(x, z)) - (dive ? 0.5 : under ? FINE_UNDER : 0), z);
        colors.push(c.r, c.g, c.b);
        // Snow lies only on winter stages, which get water only in thaw.
        wet.push(gap ? 0 : ROAD_WATER * (1 - smooth(hw - 0.2, hw + 0.4, d)));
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
    geo.setIndex(own.concat(ring));
    geo.computeVertexNormals();
    geo.setIndex(own);
    geo.computeBoundingSphere();
    const ground = new THREE.Mesh(geo, groundMat);
    ground.receiveShadow = true;
    ground.name = TILE_NAME;
    group.add(ground);
  }

  yield GROUND;
  for (const m of buildFineEdge(stage, keep, forest, areaColors, stage.def.winter ? COLORS.snowbank! : stage.def.autumn ? AUTUMN_VERGE : VERGE)) group.add(m);
  group.add(buildTracks(stage, keep));
  group.add(buildRing(stage, x0, z0, nx * STEP, nz * STEP, forest, keep));

  group.add(buildOuter(stage, minX, maxX, minZ, maxZ, forest, keep));

  group.add(buildWater(stage, keep));
  group.add(buildLandmarks(stage, keep));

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

  // Start and finish gantry (graphics only, no collision)
  const postMat = new THREE.MeshToonMaterial({ color: 0x2b2b2b });
  const bannerMats = [0x2e7d32, 0xc62828].map((color) => new THREE.MeshToonMaterial({ color }));
  const lineMat = new THREE.MeshToonMaterial({ color: 0xf5f5f5 });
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
    const line = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 - 1.4, 0.02, 0.4), lineMat);
    line.position.y = 0.01;
    gate.add(line);
    gate.position.set(p.x, y, p.z);
    gate.rotation.y = p.heading;
    gate.traverse((o) => (o.castShadow = true));
    group.add(gate);
  });

  if (!stage.def.loop && keep(START_S)) group.add(buildSponsorSigns(stage, START_S, START_BOARDS, false));
  if (!stage.def.loop && keep(stage.finish)) group.add(buildSponsorSigns(stage, stage.finish, FINISH_BOARDS, true));

  // Forest along the road (placed in the physics, where the trunks collide). Some of the trees are birches,
  // aspens and pines, as many as the forest data says: the same trunks in the physics, only drawn differently.
  const all = stage.trunks.filter((t) => !t.hidden).map((t) => ({ ...t, s: stage.project(t.x, t.z).s })).filter((t) => !parts || keep(t.s));
  const pick = rng(53);
  const species = all.map((t) => treeKind(stage, t.x, t.z, t.s, pick()));
  const trees = all.filter((_, i) => species[i] === 'spruce');
  // The trunk and the crown as cone(s) around it, in one geometry: y = each part's centre, in the tree's scale.
  // Winter spruces have three tiers with snow on top of each, so green shows at the edges and underneath.
  const tiers = stage.def.winter
    ? [
        { r: 1.7, h: 2.6, y: 3.2 },
        { r: 1.25, h: 2.2, y: 4.4 },
        { r: 0.8, h: 1.8, y: 5.6 },
      ]
    : [{ r: 1.6, h: 4.5, y: 4.2 }];
  // The trunks are open-ended: their ends are in the ground and inside the crown, and the forest is dense.
  const spruce: TreePart[] = [{ geo: new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6, 1, true).translate(0, 1.1, 0), color: 0x6b4a32 }];
  for (const t of tiers) {
    spruce.push({ geo: new THREE.ConeGeometry(t.r, t.h, 9).translate(0, t.y, 0), color: 0x4f7a4a });
    // The snow cap has the same slope as the branches and its tip slightly above them.
    const k = 0.8;
    if (stage.def.winter) spruce.push({ geo: new THREE.ConeGeometry(t.r * k * 1.05, t.h * k, 9).translate(0, t.y + t.h / 2 + 0.06 - (t.h * k) / 2, 0), color: 0xeef2f5 });
  }
  const spruces = new THREE.InstancedMesh(treeGeometry(spruce), new THREE.MeshToonMaterial({ vertexColors: true }), trees.length);
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tr = rng(47);
  trees.forEach((t, i) => {
    scale.set(t.scale, t.tall ?? t.scale, t.scale);
    q.setFromAxisAngle(up, tr() * Math.PI * 2);
    spruces.setMatrixAt(i, mat.compose(pos.set(t.x, t.y, t.z), q, scale));
  });
  spruces.castShadow = true;
  // One at a time: any of these lists can be empty, and three.js logs an error for an add() of nothing.
  for (const m of tiled(spruces)) group.add(m);
  const broadleaf = all.filter((_, i) => species[i] === 'birch');
  if (broadleaf.length) group.add(buildBroadleaf(broadleaf, stage.def.winter ? BARE_BOUGHS : leafColors(stage), !!stage.def.winter));
  const pines = all.filter((_, i) => species[i] === 'pine');
  if (pines.length) group.add(buildPines(pines, !!stage.def.winter));
  if (!stage.def.winter) for (const m of buildMeadows(stage, keep)) group.add(m);

  // Bushes, tussocks and rocks near the road edge that whizz past (graphics only, no collision).
  const snowy = stage.surfaces.includes('snow');
  const autumn = !!stage.def.autumn;
  const kinds = [
    { geo: new THREE.IcosahedronGeometry(0.7, 0), color: snowy ? 0x8a9a86 : autumn ? 0x86703c : 0x5c7a3e, every: 3, near: 1.0, far: 6.5, size: [0.6, 1.4] },
    { geo: new THREE.ConeGeometry(0.25, 0.6, 5), color: snowy ? 0xb8b6a0 : autumn ? 0xb09a52 : 0x8f9a4c, every: 1.6, near: 0.5, far: 3.5, size: [0.6, 1.3] },
    { geo: new THREE.DodecahedronGeometry(0.35, 0), color: 0x8a857c, every: 7, near: 0.6, far: 4, size: [0.4, 1.2] },
  ];
  const r = rng(23);
  for (const k of kinds) {
    const n = Math.floor(stage.length / k.every) * 2;
    const inst = new THREE.InstancedMesh(k.geo, new THREE.MeshToonMaterial({ color: k.color }), n);
    let ki = 0;
    for (let s = 0; s < stage.length && ki < n - 1; s += k.every) {
      if (!keep(s)) continue;
      const p = sideOf(s + r() * k.every);
      if (stage.project(p.x, p.z).surface === 'water') continue; // no bushes in the ford
      const hw = stage.project(p.x, p.z).width / 2;
      for (const side of [-1, 1]) {
        const off = (hw + k.near + r() * (k.far - k.near)) * side;
        const x = p.x + p.lx * off;
        const z = p.z + p.lz * off;
        if (stage.roadAt(x, z).d < hw + k.near - 0.1 || stage.inStream(x, z)) continue; // not on a crossing road or in a stream
        scale.set(1, 0.6 + r() * 0.5, 1).multiplyScalar(k.size[0]! + r() * (k.size[1]! - k.size[0]!));
        q.setFromAxisAngle(pos.set(0, 1, 0), r() * Math.PI * 2);
        pos.set(x, stage.heightAt(x, z) + 0.1 * scale.y, z);
        inst.setMatrixAt(ki++, mat.compose(pos, q, scale));
      }
    }
    inst.count = ki;
    inst.castShadow = k.every > 2;
    for (const m of tiled(inst)) group.add(m);
  }
  return group;
}

/** The key in AREA for an area landmark: meadows get their own colour. */
function areaKey(lm: Landmark): string {
  return isMeadow(lm) ? 'meadow' : lm.kind;
}

/**
 * Tall uncut grass on the meadows, from the fence out to the corridor's edge (graphics only): tufts of blades leaning out from their
 * foot, straw-coloured with green patches, darker at the foot. The ground under them is the meadow colour beyond.
 */
function buildMeadows(stage: Stage, keep: (s: number) => boolean): THREE.InstancedMesh[] {
  const r = rng(71);
  const pos: number[] = [];
  const col: number[] = [];
  const up: number[] = [];
  const BLADES = 14;
  for (let b = 0; b < BLADES; b++) {
    const a = ((b + r() * 0.8) / BLADES) * Math.PI * 2;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const h = 0.5 + r() * 0.5;
    const foot = 0.04 + r() * 0.12;
    const out = foot + (0.2 + r() * 0.3) * h;
    // A triangle per blade, its foot 10 cm wide across the direction it leans, and the same one facing the other way:
    // a double-sided material would light the back dark.
    const [l, rt, tip] = [[ca * foot - sa * 0.05, 0, sa * foot + ca * 0.05], [ca * foot + sa * 0.05, 0, sa * foot - ca * 0.05], [ca * out, h, sa * out]];
    pos.push(...l, ...rt, ...tip, ...rt, ...l, ...tip);
    col.push(...[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1], ...[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1]);
    // Lit as the ground is, so the tufts don't flicker light and dark as they turn.
    for (let v = 0; v < 6; v++) up.push(0, 1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));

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
      for (let off = hw + FENCE_OFFSET + 1 + r() * TUFT_STEP; off < STAGE_CORRIDOR; off += TUFT_STEP) {
        const x = p.x + lx * off + (r() - 0.5) * TUFT_STEP;
        const z = p.z + lz * off + (r() - 0.5) * TUFT_STEP;
        // Thinning out where the meadow begins and ends and towards the corridor's edge, where the ring's meadow colour
        // takes over, and none on the stage's own road, crossing roads or water.
        if (r() > (stage.areaAt(s, lm.side)?.t ?? 0) * (1 - 0.8 * smooth(25, STAGE_CORRIDOR, off))) continue;
        const hit = stage.roadAt(x, z);
        if (hit.d < hit.width / 2 + 2 || stage.project(x, z).surface === 'water') continue;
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
  if (!tufts.length) return [];
  // Not a toon material: the outline pass would ink every blade black. With the normals up it shades evenly anyway.
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), tufts.length);
  tufts.forEach((t, i) => {
    inst.setMatrixAt(i, t.m);
    inst.setColorAt(i, t.c);
  });
  inst.receiveShadow = true;
  return tiled(inst);
}

/** Which tree stands at (x, z), at s along the road, for a random number `u` in 0–1: as the forest data's shares. */
function treeKind(stage: Stage, x: number, z: number, s: number, u: number): 'spruce' | 'pine' | 'birch' {
  const birch = stage.broadleafAt(x, z, s) ?? (stage.def.autumn ? DECIDUOUS : 0);
  return u < birch ? 'birch' : u < birch + (stage.pineAt(x, z, s) ?? 0) ? 'pine' : 'spruce';
}

/**
 * Pines: a tall, bare reddish stem and a flat, uneven crown of three lumps at the top, as tall as the spruces
 * around them; snow on top of each lump in winter.
 */
function buildPines(trees: { x: number; y: number; z: number; scale: number; tall?: number }[], winter: boolean): THREE.Group {
  const group = new THREE.Group();
  // [radius, x, y, z] of each lump, flattened: pines carry their needles in flat clumps near the top.
  const lumps = [
    [1.4, 0, 5.75, 0],
    [1.0, 0.95, 4.95, 0.3],
    [0.9, -0.8, 5.15, -0.45],
  ] as const;
  const parts: TreePart[] = [{ geo: new THREE.CylinderGeometry(0.12, 0.22, 5.4, 6, 1, true).translate(0, 2.7, 0), color: PINE_BARK }];
  for (const [r, x, y, z] of lumps) {
    parts.push({ geo: new THREE.IcosahedronGeometry(r, 0).scale(1, 0.5, 1).translate(x, y, z), color: 0xffffff, tint: true });
    if (winter) parts.push({ geo: new THREE.IcosahedronGeometry(r * 0.9, 0).scale(1, 0.25, 1).translate(x, y + r * 0.22, z), color: 0xeef2f5 });
  }
  const pines = new THREE.InstancedMesh(treeGeometry(parts), new TintMaterial(), trees.length);
  const mat = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const r = rng(83);
  trees.forEach((t, i) => {
    // As tall as the spruces, a little narrower in the crown; the stem leans a little.
    scale.set(t.scale * 0.95, (t.tall ?? t.scale) * (0.95 + r() * 0.15), t.scale * 0.95);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    pos.set(t.x, t.y - 0.2, t.z);
    mat.compose(pos, q, scale);
    pines.setMatrixAt(i, mat);
    pines.setColorAt(i, color.setHex(PINE_GREEN[Math.floor(r() * PINE_GREEN.length)]!).multiplyScalar(0.92 + r() * 0.12));
  });
  pines.castShadow = true;
  group.add(...tiled(pines));
  return group;
}

/** The birches' and aspens' crown colours in the stage's season. */
function leafColors(stage: Stage): number[] {
  return stage.def.winter ? BARE_TWIGS : stage.def.autumn ? AUTUMN_LEAVES : SUMMER_LEAVES;
}

/**
 * A leafless crown in the tree's scale, as one geometry: a leader above the trunk and boughs that reach out low
 * down and up near the top, each with three twigs. Every tree shares it, turned and stretched per tree; the boughs
 * lie flatter here than they should look, since the trees are stretched upwards.
 */
function bareCrown(): THREE.BufferGeometry {
  const r = rng(67);
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const sticks: THREE.BufferGeometry[] = [];
  /** A stick from `from` along `dir`, tapering from `thick` at its foot. */
  const stick = (from: THREE.Vector3, dir: THREE.Vector3, len: number, thick: number) =>
    sticks.push(new THREE.CylinderGeometry(thick * 0.3, thick, len, 4, 1, true).translate(0, len / 2, 0).applyQuaternion(q.setFromUnitVectors(up, dir)).translate(from.x, from.y, from.z));
  /** The direction `pitch` from straight up, towards `yaw`. */
  const towards = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch), Math.sin(pitch) * Math.sin(yaw));
  stick(new THREE.Vector3(0, 4.8, 0), up, 2.6, 0.12);
  const BOUGHS = 10;
  for (let i = 0; i < BOUGHS; i++) {
    const k = i / (BOUGHS - 1);
    // The golden angle apart, so no two boughs stand above each other.
    const yaw = i * 2.4 + r() * 0.5;
    const pitch = 1.3 - 0.5 * k + (r() - 0.5) * 0.2;
    const len = 2.7 - 1.4 * k;
    const from = new THREE.Vector3(0, 2.8 + 3.4 * k, 0);
    const dir = towards(yaw, pitch);
    stick(from, dir, len, 0.07);
    for (const [side, at] of [[-1, 0.3], [1, 0.5], [-1, 0.7]] as const) {
      const foot = from.clone().addScaledVector(dir, len * (at + r() * 0.1));
      stick(foot, towards(yaw + side * (0.6 + r() * 0.4), pitch * 0.75), len * (1.05 - at) * (0.6 + r() * 0.3), 0.04);
    }
  }
  return mergeGeometries(sticks)!;
}

/**
 * Birches and aspens: a slim white trunk and a rounded crown of two lumps, or the `bare` boughs of winter; one
 * colour per tree from `colors`.
 */
function buildBroadleaf(trees: { x: number; y: number; z: number; scale: number; tall?: number }[], colors: number[], bare: boolean): THREE.Group {
  const group = new THREE.Group();
  // The crown is white and takes the tree's colour per instance; the trunk keeps its own.
  const crown = bare ? [bareCrown()] : [new THREE.IcosahedronGeometry(1.5, 1).scale(1, 1.35, 1).translate(0, 5.2, 0), new THREE.IcosahedronGeometry(1.0, 1).translate(0.75, 4.2, 0.2)];
  const parts: TreePart[] = [{ geo: new THREE.CylinderGeometry(0.13, 0.2, 5, 6, 1, true).translate(0, 2.5, 0), color: 0xe6e1d6 }, ...crown.map((geo) => ({ geo, color: 0xffffff, tint: true }))];
  const broadleaf = new THREE.InstancedMesh(treeGeometry(parts), new TintMaterial(), trees.length);
  const mat = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const r = rng(61);
  trees.forEach((t, i) => {
    // Birches are slimmer and taller than the spruces they stand among.
    scale.set(t.scale * 0.9, (t.tall ?? t.scale) * (0.95 + r() * 0.3), t.scale * 0.9);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    pos.set(t.x, t.y - 0.2, t.z);
    mat.compose(pos, q, scale);
    broadleaf.setMatrixAt(i, mat);
    broadleaf.setColorAt(i, color.setHex(colors[Math.floor(r() * colors.length)]!).multiplyScalar(0.9 + r() * 0.15));
  });
  broadleaf.castShadow = true;
  group.add(...tiled(broadleaf));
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
  const outer = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ color: forest }));
  outer.receiveShadow = true;
  return outer;
}

/**
 * Coarse terrain from the corridor's edge out to RING, finer than the ground beyond it (buildOuter), which it
 * covers. Beyond the corridor the height continues from the corridor's edge: the bank slope levels
 * out and the hills go on, but lakes stay flat. Only quads reaching outside the corridor are kept.
 */
function buildRing(stage: Stage, cx0: number, cz0: number, w: number, h: number, forest: number, keep: (s: number) => boolean): THREE.Group {
  const x0 = cx0 - RING;
  const z0 = cz0 - RING;
  const nx = Math.ceil((w + 2 * RING) / RING_STEP);
  const nz = Math.ceil((h + 2 * RING) / RING_STEP);
  // Distance to the nearest road sample (every 4 m) per vertex: cheaper than a nearest-point search for each.
  const dist = new Float32Array((nx + 1) * (nz + 1)).fill(Infinity);
  const near = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
  const reach = Math.ceil(RING / RING_STEP);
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
  const heightOut = (x: number, z: number, k: number, d: number) => {
    const { y, edge, area: a } = stage.outerHeight(x, z, k, d);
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
      if (d > RING + RING_STEP || !keep(near[v]!)) continue; // near[v] is a road sample, one per metre
      const x = x0 + i * RING_STEP;
      const z = z0 + j * RING_STEP;
      const { y, a, wooded: w } = heightOut(x, z, near[v]!, d);
      wooded[v] = w ? 1 : 0;
      c.setHex(forest);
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(idx);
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
  const ringMat = new THREE.MeshToonMaterial({ vertexColors: true });
  const meshes = [...quads.values()].map((tile) => {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'color', 'normal']) g.setAttribute(name, geo.getAttribute(name));
    g.setIndex(tile);
    // Its own vertices only: computeBoundingSphere would take every vertex of the shared buffer.
    g.boundingSphere = new THREE.Sphere().setFromPoints(tile.map((v) => new THREE.Vector3().fromArray(positions, v * 3)));
    const mesh = new THREE.Mesh(g, ringMat);
    mesh.receiveShadow = true;
    mesh.name = TILE_NAME;
    return mesh;
  });

  // The forest goes on beyond the corridor: graphics-only cones (no collision, no shadows) on the wooded ring,
  // in tiles so the ones behind the camera are culled.
  const tiles = new Map<string, { x: number; y: number; z: number; scale: number; tall: number; color: number; pine: boolean }[]>();
  const palette = stage.def.winter ? EDGE_WINTER : EDGE_GREEN;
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
        const kind = treeKind(stage, x, z, k, r());
        const colors = kind === 'birch' ? leaves : kind === 'pine' && !stage.def.winter ? PINE_GREEN : palette;
        const color = colors[Math.floor(r() * colors.length)]!;
        const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
        let tile = tiles.get(key);
        if (!tile) tiles.set(key, (tile = []));
        // As tall as the laser data's tallest trees where there is data, most a little lower, as along the road.
        const thick = 0.8 + r() * 0.8;
        const h = stage.treeHeightAt(x, z, k);
        const tall = h === null ? thick : Math.max(0.4, (h / EDGE_TOP) * (0.7 + r() * 0.35));
        tile.push({ x, y: heightOut(x, z, k, d).y - 0.4, z, scale: Math.min(thick, tall), tall, color, pine: kind === 'pine' });
      }
    }
  }
  const group = new THREE.Group();
  group.add(...meshes);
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
  const cone = new THREE.ConeGeometry(1.9, 7, 6, 1, true).translate(0, 4.5, 0);
  // Pines far off: a bare stem and one flat crown at the top, as tall as the cones.
  const pine = treeGeometry([
    { geo: new THREE.CylinderGeometry(0.15, 0.25, 6.6, 5).translate(0, 3.3, 0), color: PINE_BARK },
    { geo: new THREE.IcosahedronGeometry(2, 0).scale(1, 0.5, 1).translate(0, 7, 0), color: 0xffffff, tint: true },
  ]);
  const coneMat = new THREE.MeshToonMaterial({ color: 0xffffff });
  const pineMat = new TintMaterial();
  const m = new THREE.Matrix4();
  const tc = new THREE.Color();
  for (const tile of tiles.values()) {
    const sorts = [tile.filter((t) => !t.pine), tile.filter((t) => t.pine)];
    const meshes = [
      { trees: sorts[0]!, geo: cone, mat: coneMat },
      { trees: sorts[1]!, geo: pine, mat: pineMat },
    ];
    for (const { trees, geo, mat } of meshes) {
      if (!trees.length) continue;
      const inst = new THREE.InstancedMesh(geo, mat, trees.length);
      trees.forEach((t, i) => {
        inst.setMatrixAt(i, m.makeScale(t.scale, t.tall, t.scale).setPosition(t.x, t.y, t.z));
        inst.setColorAt(i, tc.setHex(t.color));
      });
      inst.computeBoundingSphere();
      inst.name = TILE_NAME;
      group.add(inst);
    }
  }
  return group;
}

/** The crossing roads, the roads that carry on from them and the streams, as lines of points with a width and a colour. */
const ribbons = (stage: Stage) => [
  ...stage.streams.flatMap((r) => [-1, 1].map((side) => ({ points: streamCourse(stage, r, side), width: 9, color: waterColor(stage), water: 1 }))),
  ...stage.spurs.map(({ points, width, surface }) => ({ points, width, color: COLORS[surface]!, water: 0 })),
  ...(stage.def.roads ?? []).map((points) => ({ points, width: 5, color: COLORS[stage.spurs[0]?.surface ?? 'gravel']!, water: 0 })),
];

/**
 * Where a stream runs beyond the corridor on one side of the road (1 left, -1 right), as far as the ring reaches: on
 * from its channel, turning a little at a time towards the lowest ground ahead, so it follows its valley.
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

/** Distance (m) from (x, z) to the edge of the nearest crossing road, road beyond it or stream, by their bounding boxes first. */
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
    let prev = false;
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
          prev = false;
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
        row.forEach(([off, lift, col], n) => {
          const y = Math.max(ground(off), ...[row[n - 1], row[n + 1]].filter((o) => o).map((o) => ground((off + o![0]) / 2)));
          positions.push(x + dz * off, y + 0.08 + lift, z - dx * off);
          colors.push(col.r, col.g, col.b);
          water.push(col === c ? sp.water : 0);
        });
        const v = positions.length / 3 - 5;
        if (prev) for (let k = 0; k < 4; k++) idx.push(v - 5 + k, v - 4 + k, v + k, v + k, v - 4 + k, v + 1 + k);
        prev = true;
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

/**
 * Hides the tiles of a built stage (ground, trees, bushes, edge forest) that lie wholly beyond `far` (the fog's far
 * end) from `eye`: frustum culling alone would still draw them up to the camera's far plane, hidden in the fog.
 */
export function tileCuller(stageGroup: THREE.Object3D): (eye: THREE.Vector3, far: number) => void {
  const tiles: { mesh: THREE.Object3D; sphere: THREE.Sphere }[] = [];
  stageGroup.traverse((o) => {
    if (o.name !== TILE_NAME) return;
    // The tiles are in world coordinates: an instanced mesh's sphere holds its instances, a plain mesh's its geometry.
    const sphere = o instanceof THREE.InstancedMesh ? o.boundingSphere : (o as THREE.Mesh).geometry.boundingSphere;
    tiles.push({ mesh: o, sphere: sphere! });
  });
  return (eye, far) => {
    for (const t of tiles) t.mesh.visible = t.sphere.center.distanceTo(eye) - t.sphere.radius < far;
  };
}

/**
 * Splits an instanced mesh into one per TILE square, by where each instance stands, so the ones out of sight are
 * culled; a single mesh along the whole stage is always drawn, in every shadow cascade too.
 */
function tiled(inst: THREE.InstancedMesh): THREE.InstancedMesh[] {
  const m = inst.instanceMatrix.array;
  const tiles = new Map<string, number[]>();
  for (let i = 0; i < inst.count; i++) {
    const key = `${Math.floor(m[i * 16 + 12]! / TILE)},${Math.floor(m[i * 16 + 14]! / TILE)}`;
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = []));
    tile.push(i);
  }
  const color = new THREE.Color();
  return [...tiles.values()].map((ids) => {
    const out = new THREE.InstancedMesh(inst.geometry, inst.material, ids.length);
    ids.forEach((id, n) => {
      out.instanceMatrix.array.set(m.subarray(id * 16, id * 16 + 16), n * 16);
      if (inst.instanceColor) out.setColorAt(n, color.fromArray(inst.instanceColor.array, id * 3));
    });
    out.castShadow = inst.castShadow;
    out.receiveShadow = inst.receiveShadow;
    out.name = TILE_NAME;
    out.userData.source = ids;
    out.computeBoundingSphere();
    return out;
  });
}

/** A part of a tree in its own colour; `tint` parts also take the tree's colour (setColorAt), through `TintMaterial`. */
interface TreePart {
  geo: THREE.BufferGeometry;
  color: number;
  tint?: boolean;
}

/** A tree's parts as one geometry with their colours per vertex, so each kind of tree is one draw call, not one per part. */
function treeGeometry(parts: TreePart[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  return mergeGeometries(
    parts.map(({ geo, color, tint }) => {
      // The icosahedra come without an index; the others have one, and they can only be merged all alike.
      const g = geo.index ? geo : mergeVertices(geo);
      const n = g.getAttribute('position').count;
      c.setHex(color);
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(tint ? 1 : 0), 1));
      return g;
    }),
  )!;
}

/**
 * The material for a `treeGeometry` with a colour per tree: three multiplies every vertex by the instance colour, so
 * the colour is set again afterwards with the instance colour on the `tint` parts only; trunks and snow keep their own.
 * (Dividing the instance colour out of the trunks instead made them flash black now and then.)
 */
class TintMaterial extends THREE.MeshToonNodeMaterial {
  constructor() {
    super({ vertexColors: true });
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    diffuseColor.rgb.assign(vertexColor().mul(mix(vec3(1), instanceColor, attribute('tint', 'float'))));
  }
}

/** A fixed random number in 0–1 per grid point (i, j), the same in each tile that has the point. */
function cellNoise(i: number, j: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Wheel-track colour per surface: packed snow turns beige-grey, gravel and mud darker where the stones are swept away. */
const TRACK: Record<string, (c: THREE.Color) => THREE.Color> = {
  snow: (c) => c.setHex(0xd3cbbb),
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
 * The road and its ditches where the stage has fine ground, sharper than the grid can draw them: rows across the road
 * every FINE_ROW m, with close columns over the ditch. FineEdgeMaterial draws the borders between the gravel, the bare
 * earth and the grass from each vertex's distance to them, frayed by a noise: the earth runs from the road's edge to the
 * ditch's far lip, past its lowest point where the ground levels out (at least 0.5 m and at most FINE_LIP m from the
 * edge, smoothed along the road). On winter stages there is no earth: the snowbank runs out into the snow.
 * On the inside of a hairpin tighter than the band the rows end at the corner's centre, like a fan, instead of crossing,
 * and the grid under them fills what they miss.
 */
function buildFineEdge(stage: Stage, keep: (s: number) => boolean, forest: number, areaColors: Record<string, number>, verge: number): THREE.Mesh[] {
  // Signed offsets across as [beyond the edge (m) or -1 on the road, fraction of the half width, side]: left ditch
  // (outside in), the road (edge to edge), right ditch (inside out).
  const beyond = FINE_BEYOND.slice(1);
  const n = FINE_BEYOND.length;
  const cols: [number, number, number][] = [
    ...beyond.map((b) => [b, 1, 1] as [number, number, number]).reverse(),
    ...[1, 0.5, 0, -0.5, -1].map((f) => [-1, f, f >= 0 ? 1 : -1] as [number, number, number]),
    ...beyond.map((b) => [b, 1, -1] as [number, number, number]),
  ];
  type Row = { s: number; x: number[]; y: number[]; z: number[]; hw: number; lip: [number, number]; bridge: { paved: boolean } | null };
  const winter = !!stage.def.winter;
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
    const row: Row = { s, x: [], y: [], z: [], hw, lip: [0, 0], bridge: stage.underBridge(p.x, p.z) };
    const curve = curveAt(stage, s);
    for (const [col, f, side] of cols) {
      const wide = col < 0 ? f * hw : side * (hw + col);
      const o = wide * curve > 1 ? 1 / curve : wide;
      const b = col < 0 ? col : Math.abs(o) - hw;
      const x = p.x + lx * o;
      const z = p.z + lz * o;
      row.x.push(x);
      row.z.push(z);
      row.y.push(stage.heightAt(x, z) - FINE_SINK * smooth(FINE_HOLE - 1.1, FINE_BAND, Math.max(b, 0)) - (row.bridge && b > DECK_EDGE ? 0.5 : 0));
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
  const mat = new FineEdgeMaterial(verge, winter);
  const c = new THREE.Color();
  const snow = new THREE.Color(verge);
  // A mesh per 256 rows (192 m), each starting on the previous one's last row, so the ones out of sight are culled.
  for (const rows of runs) {
    for (let r0 = 0; r0 + 1 < rows.length; r0 += 256) {
      const chunk = rows.slice(r0, r0 + 257);
      const positions: number[] = [];
      const colors: number[] = [];
      const sides: number[] = [];
      const edges: number[] = [];
      const lips: number[] = [];
      const wet: number[] = [];
      const idx: number[] = [];
      chunk.forEach((row, r) => {
        const at = r0 + r;
        // The lip smoothed over 7 rows, so the earth's edge doesn't zigzag.
        const near = rows.slice(Math.max(0, at - 3), at + 4);
        const lip = [0, 1].map((k) => near.reduce((sum, q) => sum + q.lip[k]!, 0) / near.length);
        cols.forEach(([b, f, sd], k) => {
          const x = row.x[k]!;
          const z = row.z[k]!;
          const hit = stage.withSpurs(stage.project(x, z), x, z);
          const noise = 0.93 + cellNoise(Math.round(row.s / FINE_ROW), k) * 0.14;
          // The nearest road's surface (this one or a crossing road), and the ground beside it past the earth.
          c.setHex(COLORS[hit.surface]!).multiplyScalar(noise);
          colors.push(c.r, c.g, c.b);
          c.setHex(forest);
          if (winter) c.lerpColors(snow, c, smooth(hit.width / 2 + 2, hit.width / 2 + 6, hit.d));
          const area = winter ? null : stage.areaAt(hit.s, hit.side);
          if (area && area.lm.kind !== 'lake') c.lerp(new THREE.Color(areaColors[areaKey(area.lm)]!), area.t * smooth(row.hw + 3, row.hw + 7, row.hw + Math.max(b, 0)));
          c.multiplyScalar(noise);
          sides.push(c.r, c.g, c.b);
          // How far past the nearest road's edge, and past the lip on the stage's side.
          edges.push(hit.d - hit.width / 2);
          lips.push((b < 0 ? (Math.abs(f) - 1) * row.hw : b) - lip[sd > 0 ? 0 : 1]!);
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
      geo.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));
      geo.setAttribute('lip', new THREE.Float32BufferAttribute(lips, 1));
      geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = TILE_NAME;
      meshes.push(mesh);
    }
  }
  return meshes;
}

/** Two wheel tracks along the middle of the stage, wandering a little sideways and varying in width and tone. */
function buildTracks(stage: Stage, keep: (s: number) => boolean): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const wet: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const r = rng(31);
  const STEP_S = 1.5;
  let rows = 0;
  for (let s = 0; s <= stage.length; s += STEP_S) {
    if (!keep(s)) continue;
    const i = Math.min(stage.xs.length - 1, Math.round(s));
    const p = stage.poseAt(s);
    const lx = Math.cos(p.heading);
    const lz = -Math.sin(p.heading);
    const drift = 0.25 * Math.sin(s * 0.013 + 1.3) + 0.08 * Math.sin(s * 0.051);
    const half = 0.17 + 0.04 * Math.sin(s * 0.09);
    TRACK[stage.surfaces[i]!]!(c).multiplyScalar(0.95 + r() * 0.1);
    for (const side of [-1, 1]) {
      const mid = drift + side * (0.74 + 0.04 * Math.sin(s * 0.07 + side));
      for (const o of [mid - half, mid + half]) {
        positions.push(p.x + lx * o, stage.heightAt(p.x + lx * o, p.z + lz * o) + 0.02, p.z + lz * o);
        colors.push(c.r, c.g, c.b);
        wet.push(TRACK_WATER);
      }
    }
    if (rows > 0 && keep(s - STEP_S)) {
      const a = (rows - 1) * 4;
      const b = rows * 4;
      for (const k of [0, 2]) idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
    rows++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, Object.assign(new WetMaterial(), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** How much water stands in the wheel tracks and on the road between them (the `wet` attribute). */
const TRACK_WATER = 0.85;
const ROAD_WATER = 0.55;
/** A wet road's colour against a dry one's: gravel and asphalt darken when soaked. */
const WET_DARK = 0.68;
/** Slush on a thawing winter road: grey with a little brown from the gravel under it. */
const SLUSH = new THREE.Color(0x8f8a80);
const SLUSH_DARK = 0.88;

/**
 * Vertex-coloured ground that gets wet in rain (`wetness`): darker, with a thin film that mirrors the sky at grazing
 * angles and pools with hard edges where the `wet` attribute plus a noise passes a threshold.
 */
class WetMaterial extends THREE.MeshToonNodeMaterial {
  constructor() {
    super({ vertexColors: true });
  }

  protected water(): THREE.Node<'float'> {
    return attribute('wet', 'float').mul(wetness);
  }

  /** The dry ground's colour, or null for the vertex colour. */
  protected ground(): THREE.Node<'vec3'> | null {
    return null;
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    const ground = this.ground();
    if (ground) diffuseColor.rgb.assign(ground);
    // The whole road is soaked; only the standing water differs between the tracks and the rest.
    // Wet snow stays lighter than wet gravel; the slush gathers in the wheel tracks.
    diffuseColor.rgb.mulAssign(mix(1, mix(WET_DARK, SLUSH_DARK, slush), this.water().div(ROAD_WATER).min(1)));
    diffuseColor.rgb.assign(mix(diffuseColor.rgb, color(SLUSH), this.water().div(TRACK_WATER).pow(2).mul(slush).mul(0.7)));
  }

  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    // Pools in two flat tones, as the rest is shaded: a shallow edge that half mirrors and a deep middle that fully does.
    const depth = attribute('wet', 'float').add(mx_noise_float(positionWorld.xz.mul(0.2)).mul(0.6));
    const pool = smoothstep(0.8, 0.83, depth).add(smoothstep(0.95, 0.98, depth)).mul(0.5);
    const sheen = schlick(WATER_F0).mul(max(this.water().mul(0.3), pool.mul(wetness)));
    return super.setupOutput(builder, vec4(mix(outputNode.rgb, skyTone, sheen), outputNode.a));
  }
}

/**
 * The fine edge's ground (buildFineEdge): the vertex colour is the nearest road's surface, `side` the ground beyond
 * the bare earth. The borders road–earth (`edge`, m past the road's edge) and earth–ground (`lip`, m past the ditch's lip)
 * wander by a few decimetres in a noise and blend over a few more, with gravel spilt onto the earth and loose gravel
 * lighter along the road's edge, as on a gravel road rather than an asphalt one. The water follows the frayed edge.
 * On a winter road the snowbank starts there instead, its face in blue shadow, with loose snow and lumps on the road.
 */
class FineEdgeMaterial extends WetMaterial {
  constructor(
    private readonly verge: number,
    private readonly winter: boolean,
  ) {
    super();
  }

  /** The verge's colour (and with it the season) is baked into the shader, and three.js would otherwise reuse another season's. */
  override customProgramCacheKey(): string {
    return `${super.customProgramCacheKey()}${this.verge}`;
  }

  /** 0 on the road, 1 off it. */
  private offRoad(): THREE.Node<'float'> {
    const p = positionWorld.xz;
    const fray = mx_noise_float(p.mul(0.7)).mul(0.3).add(mx_noise_float(p.mul(2.3)).mul(0.15)).add(mx_noise_float(p.mul(7)).mul(0.06));
    return smoothstep(-0.12, 0.22, attribute('edge', 'float').add(fray));
  }

  protected override water(): THREE.Node<'float'> {
    return this.offRoad().oneMinus().mul(ROAD_WATER).mul(wetness);
  }

  protected override ground(): THREE.Node<'vec3'> {
    const p = positionWorld.xz;
    const edge = attribute('edge', 'float');
    if (this.winter) {
      const ragged = edge.add(mx_noise_float(p.mul(0.8)).mul(0.25)).add(mx_noise_float(p.mul(2.7)).mul(0.12));
      // Low winter sunlight leaves the bank's face towards the road in blue shadow.
      const face = smoothstep(0.1, 0.7, ragged).mul(smoothstep(1.3, 1.9, ragged).oneMinus()).mul(0.9);
      const bank = mix(attribute('side', 'vec3'), color(BANK_SHADE), face);
      // Loose snow along the road's edge in patches, and lumps fallen off the bank.
      const loose = smoothstep(-1.3, -0.1, edge).mul(smoothstep(-0.1, 0.5, mx_noise_float(p.mul(0.9).add(7.3)))).mul(0.7);
      const lumps = smoothstep(0.5, 0.58, mx_noise_float(p.mul(3.5))).mul(smoothstep(-1.2, -0.3, edge));
      const road = vertexColor().rgb.mul(mx_noise_float(p.mul(0.35).add(3.1)).mul(0.04).add(1));
      return mix(mix(road, color(this.verge), max(loose, lumps)), bank, this.offRoad());
    }
    const q = p.add(31.7);
    const fray = mx_noise_float(q.mul(0.5)).mul(0.45).add(mx_noise_float(q.mul(1.9)).mul(0.2)).add(mx_noise_float(q.mul(6)).mul(0.08));
    const earth = mix(color(this.verge), attribute('side', 'vec3'), smoothstep(-0.25, 0.3, attribute('lip', 'float').add(fray)));
    // The gravel's tone in broad patches, lighter where it lies loose along the road's edge.
    const loose = smoothstep(-1.2, -0.2, edge).mul(smoothstep(-0.1, 0.5, mx_noise_float(p.mul(0.9).add(7.3)))).mul(0.14);
    const road = vertexColor().rgb.mul(loose.add(mx_noise_float(p.mul(0.35).add(3.1)).mul(0.06)).add(1));
    // A few stones spilt onto the earth, close to the road.
    const spill = smoothstep(0.5, 0.6, mx_noise_float(p.mul(4))).mul(smoothstep(1, 0, edge));
    return mix(road, mix(earth, road, spill.mul(0.6)), this.offRoad());
  }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
