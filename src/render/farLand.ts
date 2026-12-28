import * as THREE from 'three/webgpu';
import { bool, fwidth, materialColor, mx_noise_float, normalViewGeometry, positionWorld, smoothstep } from 'three/tsl';
import { rng } from '../physics/rng';
import type { Stage } from '../physics/stage';
import { FAR_FROM, SINK, type FarLand } from './farLandData';
import { farHaze, throughHaze } from './lighting';
import { TILE_NAME } from './tiles';

export { loadFarLand, type FarLand, type FarLandData } from './farLandData';

/** The camera's far plane where there is far land (m); its haze is complete there (farHaze). */
export const FAR_PLANE = 6000;
/** Where its forest stands at full height (m from the road). */
const FOREST_FROM = 340;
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

function clump(): THREE.BufferGeometry {
  const r = rng(41);
  const v: number[] = [];
  const colors: number[] = [];
  for (let k = 0; k < CLUMP; k++) {
    // Evenly over the clump's round, each turned its own way.
    const [a, d, turn, top] = [k * 2.4, CLUMP_REACH * Math.sqrt((k + 0.5) / CLUMP), k * 1.1, 0.75 + r() * 0.45];
    const [x, z, w] = [Math.cos(a) * d, Math.sin(a) * d, (SPRUCE_WIDTH / 2) * (0.8 + r() * 0.5)];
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
  const shape = clump();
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
      trees.setMatrixAt(n, m.makeScale(1, height, 1).premultiply(turn.makeRotationY(r() * 6.28)).setPosition(x, y, z));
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
