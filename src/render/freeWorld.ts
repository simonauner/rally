import * as THREE from 'three/webgpu';
import type { FreeBuilding, FreeWorld, Pt } from '../physics/freeWorld';
import { rng } from '../physics/rng';
import { COLORS } from './terrain';

/** The ground mesh's grid (m). */
const STEP = 4;
/** Ground colour per land cover class (ESA WorldCover). */
const COVER_COLOR: Record<number, number> = { 10: 0x6f7d4c, 20: 0x8b8a52, 30: 0x9aa85a, 40: 0xb4ac62, 50: 0x8d8f80, 60: 0x9b8f74, 80: 0x47809b, 90: 0xa09a64, 100: 0x8f9a6a };
const FALU_RED = 0x8b2b1f;
const HOUSE_COLORS = [FALU_RED, FALU_RED, 0xf2efe6, 0xe6c86a, 0xd8d2c0];
const ROOF = 0x3b3633;

/** The ground, roads, buildings and trees of a free roaming area. */
export function buildFreeWorld(world: FreeWorld): THREE.Group {
  const group = new THREE.Group();
  group.add(buildGround(world), buildRoads(world), buildBuildings(world), buildTrees(world));
  return group;
}

function buildGround(world: FreeWorld): THREE.Mesh {
  const n = Math.round((2 * world.half) / STEP) + 1;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3);
  const c = new THREE.Color(), verge = new THREE.Color(0x6f5a3e);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = i * STEP - world.half, z = j * STEP - world.half, k = (j * n + i) * 3;
      pos[k] = x;
      pos[k + 1] = world.heightAt(x, z);
      pos[k + 2] = z;
      c.setHex(COVER_COLOR[world.cover(x, z)] ?? 0x7d8a52);
      // Bare earth along the road edges.
      c.lerp(verge, Math.max(0, 1 - world.edgeAt(x, z) / 3) * 0.7);
      col.set([c.r, c.g, c.b], k);
    }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Each road as a ribbon just above the ground, which is flat across it. */
function buildRoads(world: FreeWorld): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  for (const r of world.roads) {
    c.setHex(COLORS[r.surface] ?? COLORS.gravel!);
    // Tarmac on top where roads cross, so the main road wins at junctions.
    const lift = r.surface === 'asphalt' ? 0.09 : 0.06;
    const pts = resample(r.pts, 3);
    pts.forEach((p, k) => {
      const a = pts[Math.max(0, k - 1)]!, b = pts[Math.min(pts.length - 1, k + 1)]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const lx = -(b.z - a.z) / len, lz = (b.x - a.x) / len;
      for (const s of [-1, 1]) {
        const x = p.x + lx * s * (r.width / 2), z = p.z + lz * s * (r.width / 2);
        pos.push(x, world.heightAt(x, z) + lift, z);
        col.push(c.r, c.g, c.b);
      }
      if (k > 0) {
        const v = pos.length / 3 - 4;
        idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

function resample(pts: Pt[], every: number): Pt[] {
  const out: Pt[] = [pts[0]!];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!, b = pts[k]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / every));
    for (let s = 1; s <= steps; s++) out.push({ x: a.x + ((b.x - a.x) * s) / steps, z: a.z + ((b.z - a.z) * s) / steps });
  }
  return out;
}

/**
 * The buildings from their footprints: walls from the lowest ground under them, a gable roof along the long side on
 * four-cornered houses and barns, a flat roof on the rest.
 */
function buildBuildings(world: FreeWorld): THREE.Mesh {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  const tri = (a: number[], b: number[], d: number[]) => {
    pos.push(...a, ...b, ...d);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  };
  for (const b of world.buildings) {
    const ring = ccw(b.ring);
    const ground = Math.min(...ring.map((p) => world.heightAt(p.x, p.z)));
    const y0 = ground - 1, y1 = ground + b.walls;
    c.setHex(wallColor(b));
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k]!, q = ring[(k + 1) % ring.length]!;
      tri([p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z]);
      tri([p.x, y0, p.z], [q.x, y1, q.z], [p.x, y1, p.z]);
    }
    c.setHex(ROOF);
    const rect = ring.length === 4 && b.kind !== 'other' ? ring : null;
    if (rect) {
      // The ridge runs along the longer pair of sides, halfway across.
      const long = Math.hypot(rect[1]!.x - rect[0]!.x, rect[1]!.z - rect[0]!.z) >= Math.hypot(rect[2]!.x - rect[1]!.x, rect[2]!.z - rect[1]!.z);
      const [a, bb, cc, d] = long ? rect : [rect[1]!, rect[2]!, rect[3]!, rect[0]!];
      const width = Math.hypot(d!.x - a!.x, d!.z - a!.z);
      const ry = y1 + Math.min(4, width * 0.4);
      const m1 = [(a!.x + d!.x) / 2, ry, (a!.z + d!.z) / 2], m2 = [(bb!.x + cc!.x) / 2, ry, (bb!.z + cc!.z) / 2];
      const A = [a!.x, y1, a!.z], B = [bb!.x, y1, bb!.z], C = [cc!.x, y1, cc!.z], D = [d!.x, y1, d!.z];
      tri(A, B, m2);
      tri(A, m2, m1);
      tri(C, D, m1);
      tri(C, m1, m2);
      c.setHex(wallColor(b));
      tri(D, A, m1);
      tri(B, C, m2);
    } else {
      const contour = ring.map((p) => new THREE.Vector2(p.x, p.z));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
        const v = [ring[i!]!, ring[j!]!, ring[k!]!];
        tri([v[0]!.x, y1, v[0]!.z], [v[2]!.x, y1, v[2]!.z], [v[1]!.x, y1, v[1]!.z]);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // Double-sided: footprints come in either winding, and a wrongly turned roof face should still show.
  const mesh = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function wallColor(b: FreeBuilding) {
  if (b.kind === 'barn') return FALU_RED;
  if (b.kind === 'other') return 0xb9b8b0;
  return HOUSE_COLORS[b.id % HOUSE_COLORS.length]!;
}

/** The ring wound counter-clockwise seen from above (+y), so the walls face outwards. */
function ccw(ring: Pt[]): Pt[] {
  let area = 0;
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k]!, q = ring[(k + 1) % ring.length]!;
    area += p.x * q.z - q.x * p.z;
  }
  return area < 0 ? ring : [...ring].reverse();
}

/** The side of a tile of trees (m): one instanced mesh per tile, so the ones out of view are culled. */
const TREE_TILE = 200;

/** Spruces: a trunk and a cone, one instance each per tree, in tiles. */
function buildTrees(world: FreeWorld): THREE.Group {
  const group = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6), crownGeo = new THREE.ConeGeometry(1.6, 4.5, 8);
  const trunkMat = new THREE.MeshToonMaterial({ color: 0x6b4a32 }), crownMat = new THREE.MeshToonMaterial({ color: 0xffffff });
  const greens = [0x4f7a4a, 0x46703f, 0x58804c, 0x3f6638].map((h) => new THREE.Color(h));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const r = rng(47);
  const tiles = new Map<number, typeof world.trees>();
  for (const t of world.trees) {
    const k = Math.floor((t.x + world.half) / TREE_TILE) * 1000 + Math.floor((t.z + world.half) / TREE_TILE);
    const list = tiles.get(k);
    if (list) list.push(t);
    else tiles.set(k, [t]);
  }
  for (const trees of tiles.values()) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, trees.length);
    trees.forEach((t, i) => {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      s.setScalar(t.scale);
      trunks.setMatrixAt(i, m.compose(p.set(t.x, t.y + 1.1 * t.scale, t.z), q, s));
      crowns.setMatrixAt(i, m.compose(p.set(t.x, t.y + 4.2 * t.scale, t.z), q, s));
      crowns.setColorAt(i, greens[Math.floor(r() * greens.length)]!);
    });
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    crowns.castShadow = true;
    group.add(trunks, crowns);
  }
  return group;
}
