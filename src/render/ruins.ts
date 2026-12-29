import * as THREE from 'three/webgpu';
import { attribute, float, floor, fract, fwidth, hash, mix, mx_noise_float, smoothstep, uv, vec2 } from 'three/tsl';
import { COURSE } from '../physics/real/ruins';
import { rng } from '../physics/rng';
import type { Prop, Stage } from '../physics/stage';

/**
 * The slag stone ruins at Trummelsberg (physics/real/ruins.ts), after photos on Wikimedia Commons and in the restoration
 * report: pillars of near-black cast blocks in pale mortar, each under a thin sheet metal cap, some on a hewn footing, and
 * the round stump of the roasting furnace on boulders, with a lip near its top and moss on it.
 */

const MORTAR = 0xb4b3ae;
const SHEET = 0x2c2e30;
const FOOTING = 0x8a8880;
const MOSS = 0x59652f;
const BOULDER = 0x77756e;
/** A block's length along its course, with its joint (m). */
const BLOCK = 0.37;

export function buildRuins(stage: Stage, list: Prop[]): THREE.Mesh {
  const [at, normals, colors, uvs, kinds]: number[][] = [[], [], [], [], []];
  const c = new THREE.Color();
  const [a, b, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** A flat four-cornered face, counter-clockwise from outside; `u` is how far along its course it starts (m), or null where it isn't of slag stone. */
  const quad = (q: THREE.Vector3[], hex: number, u: number | null = null, seed = 0) => {
    n.crossVectors(a.subVectors(q[1]!, q[0]!), b.subVectors(q[3]!, q[0]!)).normalize();
    c.setHex(hex);
    const [w, h] = [q[0]!.distanceTo(q[1]!), q[0]!.distanceTo(q[3]!)];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = q[i]!;
      at!.push(p.x, p.y, p.z);
      normals!.push(n.x, n.y, n.z);
      colors!.push(c.r, c.g, c.b);
      uvs!.push((u ?? 0) + (i === 1 || i === 2 ? w : 0), i >= 2 ? h : 0);
      kinds!.push(u === null ? 0 : 1, seed);
    }
  };
  /** A ring of `sides` walls round (x, z) from y0 to y1, its radius going from r0 to r1, with a lid if `top` is given. */
  const drum = (x: number, z: number, yaw: number, sides: number, r0: number, r1: number, y0: number, y1: number, hex: number, slag: number | null, top?: number) => {
    const corner = (k: number, r: number, y: number) => new THREE.Vector3(x + Math.sin(yaw + (k / sides) * Math.PI * 2) * r, y, z + Math.cos(yaw + (k / sides) * Math.PI * 2) * r);
    const side = 2 * Math.max(r0, r1) * Math.sin(Math.PI / sides);
    for (let k = 0; k < sides; k++) {
      quad([corner(k, r0, y0), corner(k + 1, r0, y0), corner(k + 1, r1, y1), corner(k, r1, y1)], hex, slag === null ? null : k * side, slag ?? 0);
      if (top !== undefined) {
        const middle = new THREE.Vector3(x, y1, z);
        quad([corner(k, r1, y1), corner(k + 0.5, r1 * (sides === 4 ? Math.SQRT1_2 : 1), y1), corner(k + 1, r1, y1), middle], top);
      }
    }
  };
  for (const p of list) {
    const r = rng(Math.round(p.x * 10) * 7919 + Math.round(p.z * 10));
    r();
    const seed = Math.floor(r() * 997);
    const [half, h] = [p.hl!, p.h!];
    if (p.kind === 'pillar') {
      // The ground under its corners; the wall reaches down into it, its courses counted from its foot.
      const square = (w: number, y0: number, y1: number, hex: number, slag: number | null, top?: number) => drum(p.x, p.z, p.yaw + Math.PI / 4, 4, w * Math.SQRT2, w * Math.SQRT2, y0, y1, hex, slag, top);
      square(half, p.y - 4 * COURSE, p.y + h, MORTAR, seed);
      if (r() < 0.45) square(half + 0.16, p.y - 1.2, p.y + 0.18 + r() * 0.15, FOOTING, null, FOOTING);
      // The short one has a slab of limestone on it instead.
      if (h > 1.2) square(half + 0.05, p.y + h, p.y + h + 0.05, SHEET, null, SHEET);
      else square(half + 0.06, p.y + h, p.y + h + 0.07, 0xa9a493, null, 0xa9a493);
      continue;
    }
    const foot = Math.min(...[0, 1, 2, 3].map((k) => stage.sceneryHeightAt(p.x + Math.sin((k * Math.PI) / 2) * half, p.z + Math.cos((k * Math.PI) / 2) * half)));
    const low = foot + 0.5;
    drum(p.x, p.z, 0, 20, half * 0.94, half, low, low + h * 0.68, MORTAR, seed);
    drum(p.x, p.z, 0, 20, half, half + 0.16, low + h * 0.68, low + h * 0.72, MORTAR, seed);
    drum(p.x, p.z, 0, 20, half + 0.16, half + 0.1, low + h * 0.72, low + h * 0.9, MORTAR, seed + 1);
    drum(p.x, p.z, 0, 20, half + 0.1, half * 0.6, low + h * 0.9, low + h, MOSS, null, MOSS);
    for (let k = 0; k < 16; k++) {
      const [t, w] = [((k + r() * 0.5) / 16) * Math.PI * 2, 0.32 + r() * 0.16];
      drum(p.x + Math.sin(t) * (half - 0.1), p.z + Math.cos(t) * (half - 0.1), r() * 6, 6, w, w * 0.6, foot - 0.5, low + r() * 0.15, BOULDER, null, BOULDER);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at!, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals!, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors!, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs!, 2));
  geo.setAttribute('slag', new THREE.Float32BufferAttribute(kinds!, 2));
  const mesh = new THREE.Mesh(geo, slagMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The faces' own colours, with blocks of slag laid in the mortar where the wall is of slag stone, melting together where they are too fine to show. */
function slagMaterial(): THREE.MeshToonNodeMaterial {
  const slag = attribute('slag', 'vec2');
  const seed = slag.y;
  const rough = mx_noise_float(uv().mul(5).add(seed));
  const p = uv().add(vec2(rough, mx_noise_float(uv().mul(4).sub(seed))).mul(0.022));
  const course = floor(p.y.div(COURSE));
  // Laid without a bond, but not in line either: each course starts a little to the side of the one below, with longer and shorter blocks.
  const along = p.x.div(BLOCK).add(hash(course.add(seed)).mul(0.6));
  const block = floor(along);
  const inside = (v: THREE.Node<'float'>, joint: number) => {
    const px = fwidth(v).clamp(0.001, 0.5);
    const edge = fract(v).sub(0.5).abs().mul(2).oneMinus();
    return smoothstep(float(joint).sub(px), float(joint).add(px).add(0.06), edge);
  };
  const near = smoothstep(0.25, 0.7, fwidth(uv().y.div(COURSE))).oneMinus();
  const stone = mix(0.7, inside(along, 0.13).mul(inside(p.y.div(COURSE), 0.17)), near);
  const tone = hash(block.mul(17).add(course.mul(131)).add(seed)).mul(0.05).add(0.045).add(rough.mul(0.02));
  const own = attribute('color', 'vec3');
  const dark = vec2(tone, tone.mul(1.22));
  const material = new THREE.MeshToonNodeMaterial();
  material.colorNode = mix(own.mul(rough.mul(0.12).add(1)), mix(own, dark.xxy, stone), slag.x);
  return material;
}
