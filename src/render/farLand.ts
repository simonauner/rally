import * as THREE from 'three/webgpu';
import { bool, fwidth, materialColor, mx_noise_float, normalViewGeometry, positionWorld, smoothstep } from 'three/tsl';
import { Grid, wellPacked } from '../physics/ground';
import type { GroundPacked } from '../physics/real/ground';
import { rng } from '../physics/rng';
import { isGrinsbol, type Stage, type StageDef } from '../physics/stage';
import { farHaze, throughHaze } from './lighting';
import { TILE_NAME } from './tiles';

/** A generated file in farland/ (tools/stages/farland.py): both grids `cell` m apart in the part's frame, the trees in metres, -1 on water. */
export interface FarLandData {
  cell: number;
  /** The ground's packed steps per metre. */
  perMetre: number;
  ground: GroundPacked;
  trees: GroundPacked;
}

/** The land beyond a stage's real ground, in the stage's frame, the ground under its lakes SINK m down. NaN outside it. */
export interface FarLand {
  cell: number;
  ground(x: number, z: number): number;
  trees(x: number, z: number): number;
}

/** The stage parts that have far land. */
const FILES: Record<string, () => Promise<{ FAR_LAND: FarLandData }>> = {
  'Stor-Jangen': () => import('./farland/storJangen'),
  Grinsbol: () => import('./farland/grinsbol'),
  Tollesrud: () => import('./farland/tollesrud'),
  'Åsterud': () => import('./farland/asterud'),
  'Larssäter': () => import('./farland/larssater'),
  'Södra Hulteby': () => import('./farland/sodraHulteby'),
  'Lindås': () => import('./farland/lindas'),
  Lungsund: () => import('./farland/lungsund'),
  'Önskanäs': () => import('./farland/onskanas'),
  'Ämten': () => import('./farland/amten'),
  'Västerbäck': () => import('./farland/vasterback'),
  Ytterkolksele: () => import('./farland/ytterkolksele'),
};

/** The parts a stage drives through. The ground can also hold the next part's, for the run-out past the finish. */
const partsOf = (def: StageDef) => {
  const ground = (def.ground ?? []).filter((p) => !p.data);
  return def.legs && def.legs.length > 1 ? ground.filter((p) => def.legs!.includes(p.part)) : ground.slice(0, 1);
};

/**
 * The real far land of a stage's parts, or null where one of them has none or a file cannot be read: the hills beyond the real
 * ground are then made up (render/stage.ts), as the thin haze over far land would show an empty edge round that part.
 */
export async function loadFarLand(def: StageDef): Promise<FarLand | null> {
  const parts = partsOf(def);
  if (!parts.length || parts.some((p) => !FILES[p.part])) return null;
  try {
    const lands = await Promise.all(parts.map(async (part) => {
      const { cell, perMetre, ground, trees } = (await FILES[part.part]!()).FAR_LAND;
      if (!wellPacked(ground[2]) || !wellPacked(trees[2])) throw new Error('not a packed grid');
      const [g, t] = [new Grid(part, ground, cell, perMetre), new Grid({ ...part, y: 0 }, trees, cell, 1)];
      return { cell, ground: (x: number, z: number) => g.at(x, z) - sunkBy(t.at(x, z)), trees: (x: number, z: number) => t.at(x, z) };
    }));
    const [first] = lands;
    if (lands.length === 1) return first!;
    const at = (x: number, z: number) => lands.find((l) => !Number.isNaN(l.ground(x, z)));
    return { cell: first!.cell, ground: (x, z) => at(x, z)?.ground(x, z) ?? NaN, trees: (x, z) => at(x, z)?.trees(x, z) ?? NaN };
  } catch (e) {
    console.warn('No far land:', e);
    return null;
  }
}

/** The camera's far plane where there is far land (m); its haze is complete there (farHaze). */
export const FAR_PLANE = 6000;
/** Where the far land takes over from the ring (m from the road), about the end of the real 20 m ground, and where its forest stands at full height. */
export const FAR_FROM = 260;
const FOREST_FROM = 340;
/** How far the far land lies under the ring where they overlap (m), and under its lakes' water. */
const SINK = 3;
/** How far under its height the ground is drawn, by its trees (-1 = water). */
const sunkBy = (trees: number) => SINK * Math.min(1, Math.max(0, -trees));
const TILE = 1200;
/** The far land is built this far past the road's extent (m), beyond the end of its files. */
const FAR_EXTENT = 3300;
/** How high up its trees the forest's surface lies. */
const CROWNS = 0.45;
const FOREST = 0x3f5a34;
const OPEN = 0x969a62;

/** A clump of forest, one per wooded cell: this many flat spruces this far (m) from its middle, 1 high, this wide (m) at the foot. */
const CLUMP = 16;
const CLUMP_REACH = 26;
const SPRUCE_WIDTH = 7;

function clump(mixed: boolean): THREE.BufferGeometry {
  const r = rng(41);
  const v: number[] = [];
  const colors: number[] = [];
  for (let k = 0; k < CLUMP; k++) {
    // Evenly over the clump's round, each turned its own way.
    const [a, d, turn, top] = [k * 2.4, CLUMP_REACH * Math.sqrt((k + 0.5) / CLUMP), k * 1.1, 0.75 + r() * 0.45];
    const [x, z, w] = [Math.cos(a) * d, Math.sin(a) * d, (SPRUCE_WIDTH / 2) * (0.8 + r() * 0.5)];
    if (mixed && k % 3 !== 0) {
      // Broad crowns among the pointed tops. Keep the distant canopy continuous.
      const a = w * Math.cos(turn), b = w * Math.sin(turn);
      const lean = 0.34 * Math.sin(turn * 5);
      const left = top * (0.74 + 0.17 * Math.cos(turn));
      const right = top * (0.74 + 0.18 * Math.sin(turn));
      v.push(x - a * 0.7, 0, z - b * 0.7, x + a * 0.8, 0, z + b * 0.8, x - a, left, z - b,
        x - a, left, z - b, x + a * 0.8, 0, z + b * 0.8, x + a, right, z + b,
        x - a, left, z - b, x + a, right, z + b, x + a * lean, top, z + b * lean);
      const tone = 0.8 + r() * 0.4;
      for (const shade of [0.45, 0.45, 1, 1, 0.45, 1, 1, 1, 1.15]) colors.push(tone * shade, tone * shade, tone * shade);
      continue;
    }
    v.push(x - Math.cos(turn) * w, 0, z - Math.sin(turn) * w, x + Math.cos(turn) * w, 0, z + Math.sin(turn) * w, x, top, z);
    const tone = 0.75 + r() * 0.5;
    // Dark between the trunks, light at the tops.
    colors.push(...[0.45, 0.45, 1.15].flatMap((shade) => [tone * shade, tone * shade, tone * shade]));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return geo;
}

/**
 * The land from where the ring ends to the far land's edge: the ground with its forest as one surface at the crowns'
 * height, and flat spruces standing up through it, which give the forest its edge against the sky.
 */
export function buildFarLand(stage: Stage, far: FarLand): THREE.Group {
  const step = far.cell / 2;
  const [x0, z0] = [stage.xs, stage.zs].map((v) => Math.floor((v.reduce((a, b) => Math.min(a, b)) - FAR_EXTENT) / far.cell) * far.cell) as [number, number];
  const [nx, nz] = [stage.xs, stage.zs].map((v, i) => Math.ceil((v.reduce((a, b) => Math.max(a, b)) + FAR_EXTENT - [x0, z0][i]!) / step)) as [number, number];
  // The distance to the road, as far as it matters.
  const dist = new Float32Array((nx + 1) * (nz + 1)).fill(Infinity);
  const near = Math.ceil(FOREST_FROM / step);
  for (let k = 0; k < stage.xs.length; k += 5) {
    const [ci, cj] = [Math.round((stage.xs[k]! - x0) / step), Math.round((stage.zs[k]! - z0) / step)];
    for (let j = cj - near; j <= cj + near; j++)
      for (let i = ci - near; i <= ci + near; i++) {
        const v = j * (nx + 1) + i;
        dist[v] = Math.min(dist[v]!, Math.hypot(x0 + i * step - stage.xs[k]!, z0 + j * step - stage.zs[k]!));
      }
  }
  // Beside the road the near ground and its trees are drawn as far as the fog reaches: there it only takes over beyond that.
  const tiles = new Map<string, { beside: boolean; quads: number[]; clumps: [x: number, y: number, z: number, height: number][] }>();
  const tileAt = (i: number, j: number, beside: boolean) => {
    const key = `${beside},${Math.floor((i * step) / TILE)},${Math.floor((j * step) / TILE)}`;
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = { beside, quads: [], clumps: [] }));
    return tile;
  };
  const index = new Int32Array(dist.length).fill(-1);
  const positions: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  const [forest, open] = [new THREE.Color(FOREST), new THREE.Color(OPEN)];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const v = j * (nx + 1) + i;
      const [x, z] = [x0 + i * step, z0 + j * step];
      const y = far.ground(x, z);
      if (Number.isNaN(y)) continue;
      const trees = far.trees(x, z);
      const grown = THREE.MathUtils.smoothstep(dist[v]!, FAR_FROM, FOREST_FROM);
      const beside = dist[v]! < FAR_FROM;
      const sunk = 1 - THREE.MathUtils.smoothstep(dist[v]!, FAR_FROM - 10, FAR_FROM + 10);
      index[v] = positions.push(x, y + Math.max(0, trees) * CROWNS * grown - SINK * sunk, z) / 3 - 1;
      c.lerpColors(open, forest, Math.min(1, Math.max(0, trees / 8)));
      colors.push(c.r, c.g, c.b);
      if (i % 2 === 0 && j % 2 === 0 && trees >= 5 && dist[v]! > CLUMP_REACH) tileAt(i, j, beside).clumps.push([x, y - 1, z, trees]);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const v = j * (nx + 1) + i;
      const q = [v, v + 1, v + nx + 1, v + nx + 2];
      if (q.some((u) => index[u]! < 0)) continue;
      const [a, b, d, e] = q.map((u) => index[u]!) as [number, number, number, number];
      tileAt(i, j, q.every((u) => dist[u]! < FAR_FROM - 30)).quads.push(a, d, b, b, d, e);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex([...tiles.values()].flatMap((t) => t.quads));
  geo.computeVertexNormals();
  const beyond = (material: THREE.MeshToonNodeMaterial) => {
    material.maskNode = throughHaze().not();
    return material;
  };
  // Stands lighter and darker, and the gaps between crowns, each gone where it would be finer than a few pixels.
  const p = positionWorld.xz;
  const grain = (size: number) => mx_noise_float(p.div(size)).mul(smoothstep(0.7, 0.2, fwidth(p.div(size)).length()));
  const ground = () => {
    const material = new THREE.MeshToonNodeMaterial({ vertexColors: true });
    material.colorNode = materialColor.mul(grain(6).mul(0.4).add(grain(110).mul(0.35)).add(1));
    return material;
  };
  const spruces = () => {
    const material = new THREE.MeshToonNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
    // Lit from above whichever side is seen, as the crowns they stand for.
    material.normalNode = normalViewGeometry;
    return material;
  };
  const [grounds, forests] = [[ground(), beyond(ground())], [spruces(), beyond(spruces())]] as const;
  const shape = clump(isGrinsbol(stage.def));
  const m = new THREE.Matrix4();
  const turn = new THREE.Matrix4();
  const r = rng(29);
  const group = new THREE.Group();
  for (const { beside, quads, clumps } of tiles.values()) {
    const look = beside ? 1 : 0;
    if (quads.length) {
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'color', 'normal']) g.setAttribute(name, geo.getAttribute(name));
      g.setIndex(quads);
      // Its own vertices only: computeBoundingSphere would take every vertex of the shared buffer.
      g.boundingSphere = new THREE.Sphere().setFromPoints(quads.map((v) => new THREE.Vector3().fromArray(positions, v * 3)));
      group.add(new THREE.Mesh(g, grounds[look]));
    }
    if (!clumps.length) continue;
    const trees = new THREE.InstancedMesh(shape, forests[look]!, clumps.length);
    clumps.forEach(([x, y, z, height], n) => {
      const width = isGrinsbol(stage.def) ? 1 + 0.25 * Math.sin(z * 0.4 + x) : 1;
      trees.setMatrixAt(n, m.makeScale(width, height, width).premultiply(turn.makeRotationY(r() * 6.28)).setPosition(x, y, z));
      trees.setColorAt(n, c.copy(forest).multiplyScalar(0.85 + r() * 0.3));
    });
    trees.computeBoundingSphere();
    group.add(trees);
  }
  return group;
}

/**
 * Hazes `scene` as far land asks for, thins out the trees of the built stage in it (throughHaze), and has what stands beside
 * the road (the finish 4 km off, houses) hidden with its ground beyond the fog, where the far plane used to cut it off.
 * Call before `tileCuller` and before anything is drawn.
 */
export function hazeFarLand(scene: THREE.Scene, stageGroup: THREE.Object3D) {
  farHaze(scene);
  const materials = new Set<THREE.NodeMaterial>();
  stageGroup.traverse((o) => {
    if (o.name === TILE_NAME && o instanceof THREE.InstancedMesh) materials.add(o.material as THREE.NodeMaterial);
  });
  stageGroup.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.castShadow) return;
    o.name = TILE_NAME;
    if (o instanceof THREE.InstancedMesh) o.computeBoundingSphere();
    else o.geometry.computeBoundingSphere();
  });
  for (const m of materials) {
    // Its shadow is not seen through the haze between it and the sun.
    m.maskShadowNode ??= m.maskNode ?? bool(true);
    m.maskNode = m.maskNode ? bool(m.maskNode as THREE.Node<'bool'>).and(throughHaze()) : throughHaze();
  }
}
