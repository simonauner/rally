import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Stage } from '../physics/stage';
import { rng } from '../physics/rng';
import { uv, vec3 } from 'three/tsl';
import { barkTexture } from './foliage';
import { detailTexture } from './detailTexture';
import { stone, stoned } from './stones';
import { tiled } from './tiles';
import { outsideCar } from './plantMask';
import { lowLighting } from './lighting';
import type { ContactShade } from './contactShade';
import { roadNoise } from './roadShape';

/** Bake the loss of skylight around trunks into the terrain colours. Index
 * the footprint in each 4 m cell it touches so a vertex needs one lookup. */
export function trunkShade(stage: Stage) {
  const cells = new Map<number, { x: number; z: number; radius: number }[]>();
  const bucket = (v: number) => Math.floor(v / 4);
  for (const t of stage.trunks) {
    if (t.hidden || t.scale < 0.48) continue;
    const radius = Math.min(1.9, t.scale * 1.45);
    for (let i = bucket(t.x - radius); i <= bucket(t.x + radius); i++) {
      for (let j = bucket(t.z - radius); j <= bucket(t.z + radius); j++) {
        const key = i * 65536 + j;
        let list = cells.get(key);
        if (!list) cells.set(key, list = []);
        list.push({ x: t.x, z: t.z, radius });
      }
    }
  }
  return (x: number, z: number) => {
    const list = cells.get(bucket(x) * 65536 + bucket(z));
    let shade = 0;
    if (list) for (const t of list) {
      const d = ((x - t.x) ** 2 + (z - t.z) ** 2) / (t.radius * t.radius);
      if (d < 1) shade = Math.max(shade, (1 - d) ** 2);
    }
    return 1 - 0.53 * shade;
  };
}

const up = new THREE.Vector3(0, 1, 0);
type Point = [number, number, number];

/** Local vertex shading keeps the underside of bark and the foot of the
 * moss dark even without a shadow pass. One indexed mesh per cluster. */
type Contact = [x: number, z: number, radius: number, strength: number];
function patch(kind: 'roots' | 'moss' | 'wood' | 'stump', feet: Contact[]) {
  const parts: THREE.BufferGeometry[] = [];
  const random = rng(942);
  function paint(g: THREE.BufferGeometry, base: number, cap: number) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const colors = new Float32Array(p.count * 3);
    const c = new THREE.Color(), top = new THREE.Color(cap);
    for (let i = 0; i < p.count; i++) {
      const h = Math.min(1, Math.max(0, p.getY(i) * 8));
      const green = THREE.MathUtils.smoothstep(n.getY(i) + random() * 0.42, 0.36, 1.1);
      c.setHex(base).lerp(top, green).multiplyScalar((0.42 + 0.73 * h) * (0.8 + random() * 0.38)).toArray(colors, 3 * i);
    }
    parts.push(g.setAttribute('color', new THREE.BufferAttribute(colors, 3)));
  }
  function limb(a: Point, b: Point, foot: number, end: number, cap = 0x775f42) {
    // Sample the lower part of each woody limb along its actual centreline.
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.14);
    for (let i = 0; i <= steps; i++) {
      const t = i / Math.max(steps, 1);
      if (THREE.MathUtils.lerp(a[1], b[1], t) > 0.16) continue;
      feet.push([THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[2], b[2], t),
        0.14 + 2.4 * THREE.MathUtils.lerp(foot, end, t), 0.58]);
    }
    const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from);
    const g = new THREE.CylinderGeometry(end, foot, dir.length(), 5);
    const coords = g.getAttribute('uv');
    for (let i = 0; i < coords.count; i++) coords.setY(i, coords.getY(i) * dir.length() * 1.8);
    const mid = from.addScaledVector(dir, 0.5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize())).translate(mid.x, mid.y, mid.z);
    paint(g, 0x594432, cap);
  }
  function cushion(x: number, z: number, size: number, rock = false) {
    feet.push([x, z, size * 1.65, rock ? 0.74 : 0.55]);
    const g = stone(size, 87 + parts.length, rock ? 1 : 0);
    g.scale(1, rock ? 0.83 : 0.52, 0.84).translate(x, -0.015, z);
    paint(g, rock ? 0x79746a : 0x596333, rock ? 0x969978 : 0x94a74c);
  }
  if (kind === 'roots') {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + random() * 0.55;
      const x = Math.cos(a), z = Math.sin(a);
      const bend: Point = [x * 0.36, 0.012, z * 0.36];
      limb([0, 0.09 + random() * 0.25, 0], bend, 0.075 + random() * 0.046, 0.055);
      limb(bend, [x * (0.55 + random() * 0.49) - z * 0.18, -0.045, z * 0.81 + x * 0.18], 0.061, 0.012, 0x79743a);
    }
    cushion(0.35, 0.23, 0.36);
    cushion(-0.2, -0.46, 0.24);
  } else if (kind === 'moss') {
    cushion(0, 0, 0.43);
    cushion(0.36, 0.16, 0.28);
    cushion(-0.26, 0.27, 0.2);
    cushion(-0.34, -0.15, 0.3, true);
  } else if (kind === 'stump') {
    limb([0, -0.07, 0], [0.015, 0.21, 0], 0.23, 0.16, 0xaa895b);
    for (let i = 0; i < 7; i++) {
      const x = 0.13 * Math.cos(i * 0.9), z = 0.13 * Math.sin(i * 0.9);
      limb([x, 0.14, z], [x, 0.23 + random() * 0.12, z], 0.047, 0.013, 0xb48b60);
      limb([x, 0.1, z], [x * 3, -0.045, z * 3], 0.09, 0.02, 0x7d803b);
    }
    cushion(0.27, 0.06, 0.29);
  } else {
    // A broken limb with a pale snap, a side branch and bark chips.
    limb([-0.67, 0.062, 0], [0.24, 0.045, -0.08], 0.095, 0.055, 0x857347);
    limb([0.21, 0.045, -0.08], [0.86, 0, 0.14], 0.054, 0.019);
    limb([0.08, 0.05, -0.05], [0.39, 0.016, -0.5], 0.032, 0.01);
    limb([-0.59, 0.04, 0.05], [-0.38, 0.19, 0.21], 0.038, 0.021, 0xc49b69);
    for (let i = 0; i < 6; i++) {
      const x = random() - 0.5, z = random() - 0.5;
      if (i < 2) {
        // Fallen cones, with overlapping scales round their axis.
        for (let j = 0; j < 4; j++) {
          const g = new THREE.CylinderGeometry(0.017, 0.03 - 0.002 * j, 0.031, 6);
          paint(g.rotateZ(1.47).translate(x + 0.022 * j, 0.025, z), 0x654120, 0xb9814c);
        }
        continue;
      }
      paint(stone(0.047, i, 0).scale(1.6, 0.55, 0.74).rotateY(i * 2.4).translate(x, 0.014, z), 0x715132, 0xad8253);
    }
  }
  return mergeGeometries(parts)!;
}

type Foot = { x: number; y: number; z: number; room: number; scale: number; fall: number };

/** Cluster fallen wood and moss round the actual trees. Local seeds keep
 * each patch fixed when a partial stage is built or a stand changes. */
export function woodland(stage: Stage, trees: Foot[], contacts?: ContactShade) {
  const roots: THREE.Matrix4[] = [], moss: THREE.Matrix4[] = [], wood: THREE.Matrix4[] = [], stumps: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(), size = new THREE.Vector3(), pos = new THREE.Vector3();
  for (const t of trees) {
    if (t.room < 1.7 || t.room > 15 || t.scale < 0.48) continue;
    const r = rng(Math.imul(Math.round(t.x * 10), 73856093) ^ Math.imul(Math.round(t.z * 10), 19349663));
    function place(list: THREE.Matrix4[], x: number, y: number, z: number, k: number) {
      const h = Math.min(0.65, k * 0.58);
      const dx = (stage.heightAt(x + h, z) - stage.heightAt(x - h, z)) / (2 * h);
      const dz = (stage.heightAt(x, z + h) - stage.heightAt(x, z - h)) / (2 * h);
      if (dx * dx + dz * dz > 0.64) return;
      if (list === wood) y -= 0.022;
      const ratio = 0.74 + 0.5 * r();
      const m = new THREE.Matrix4().compose(pos.set(x, y, z), q.setFromAxisAngle(up, r() * 6.28), size.set(k, k * (0.78 + 0.47 * r()), k * ratio));
      // Shear the foot along the hillside, keeping roots against the upright stem.
      const e = m.elements;
      e[1] = dx * e[0] + dz * e[2];
      e[9] = dx * e[8] + dz * e[10];
      list.push(m);
    }
    if (t.fall < 0) place(roots, t.x, t.y, t.z, Math.min(1.3, t.scale));
    const thickMoss = roadNoise(t.x * 0.14, t.z * 0.14) < 0;
    for (let i = 0; i < (thickMoss ? 4 : 2); i++) {
      const angle = r() * 6.28, distance = 0.6 + r() * 3.4;
      const x = t.x + distance * Math.cos(angle), z = t.z + distance * Math.sin(angle);
      const hit = stage.roadAt(x, z);
      const edge = hit.d - hit.width / 2;
      if (edge < 1.45 || !stage.wooded(hit.s, hit.side, edge) || stage.clearAt(x, z) || stage.inStream(x, z) || stage.waterAt(x, z) !== null) continue;
      const branch = i === 0 && r() < 0.48;
      const patch = branch ? (edge > 3 && r() < 0.21 ? stumps : wood) : moss;
      place(patch, x, stage.heightAt(x, z), z, (branch ? 0.72 : 0.5) + r() * 0.82);
    }
  }
  const bark = outsideCar(new THREE.MeshLambertNodeMaterial({ vertexColors: true }));
  const woodGrain = detailTexture(barkTexture(), uv()).r.sub(0.48).mul(2.15).add(0.87).max(0.18);
  bark.colorNode = vec3(woodGrain);
  const mineral = outsideCar(stoned(new THREE.MeshLambertNodeMaterial({ vertexColors: true }), 0x7d913e));
  bark.setupLightingModel = mineral.setupLightingModel = lowLighting;
  return (['roots', 'moss', 'wood', 'stump'] as const).flatMap((kind, i) => {
    const list = [roots, moss, wood, stumps][i]!;
    if (!list.length) return [];
    const feet: Contact[] = [];
    const inst = new THREE.InstancedMesh(patch(kind, feet), kind === 'moss' ? mineral : bark, list.length);
    list.forEach((m, j) => {
      inst.setMatrixAt(j, m);
      if (!contacts) return;
      const e = m.elements;
      const k = Math.hypot(e[0], e[2]);
      for (const [x, z, radius, strength] of feet) {
        contacts.add(e[12] + x * e[0] + z * e[8], e[14] + x * e[2] + z * e[10], k * radius, strength);
      }
    });
    inst.receiveShadow = true;
    const tiles = tiled(inst, 48);
    for (const m of tiles) m.userData.detailRange = kind === 'wood' ? 32 : 46;
    return tiles;
  });
}
