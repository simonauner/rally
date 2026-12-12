import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, diffuseColor, instanceColor, mix, vec3, vertexColor } from 'three/tsl';
import { rng } from '../physics/rng';
import { lite } from '../quality';

export type TreeKind = 'spruce' | 'pine' | 'birch';

/** Bare birches' and aspens' boughs in winter, under the snow on them. */
export const BARE_BOUGHS = 0x6b5a54;
const TREE_SNOW = 0xf0f3f6;
/** How far a spruce's longest boughs reach from the trunk, at scale 1 (m). */
export const SPRUCE_REACH = 2.6;

/**
 * The spruces' and pines' colours: needles, what lies along the boughs' backs (the light needles, or snow), the dark
 * behind a spruce's boughs, and bark. In winter nearly black-green, with the bark dark against the snow.
 */
const conifers = (winter: boolean) =>
  winter
    ? { spruce: 0x35483a, spruceTop: TREE_SNOW, core: 0x1f2a24, pine: 0x3f5340, pineTop: TREE_SNOW, bark: 0x4a382e, pineBark: 0x70503f }
    : { spruce: 0x3f6638, spruceTop: 0x5b8550, core: 0x24391f, pine: 0x3d5f3a, pineTop: 0x64875a, bark: 0x6b4a32, pineBark: 0x9a5f3c };

/** A part of a tree in its own colour; `tint` parts also take the tree's colour (setColorAt), through `TintMaterial`. */
export interface TreePart {
  geo: THREE.BufferGeometry;
  color: number;
  tint?: boolean;
  /** Snow on what faces up. */
  snowy?: boolean;
}

/** A tree's parts as one geometry with their colours per vertex, so each kind of tree is one draw call, not one per part. */
export function treeGeometry(parts: TreePart[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  const snow = new THREE.Color(TREE_SNOW);
  return mergeGeometries(
    parts.map(({ geo, color, tint, snowy }) => {
      // The icosahedra come without an index; the others have one, and they can only be merged all alike.
      const g = geo.index ? geo : mergeVertices(geo);
      const n = g.getAttribute('position').count;
      c.setHex(color);
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) (snowy && g.getAttribute('normal').getY(i) > 0.3 ? snow : c).toArray(colors, i * 3);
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
export class TintMaterial extends THREE.MeshToonNodeMaterial {
  constructor() {
    super({ vertexColors: true });
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    diffuseColor.rgb.assign(vertexColor().mul(mix(vec3(1), instanceColor, attribute('tint', 'float'))));
  }
}

/** A stick from `from` along `dir`, tapering from `thick` at its foot; open-ended, with `sides` sides. */
export function stick(from: THREE.Vector3, dir: THREE.Vector3, len: number, thick: number, sides = 4): THREE.BufferGeometry {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return new THREE.CylinderGeometry(thick * 0.3, thick, len, sides, 1, true).translate(0, len / 2, 0).applyQuaternion(q).translate(from.x, from.y, from.z);
}

/** The direction `pitch` from straight up, towards `yaw`. */
export const towards = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch), Math.sin(pitch) * Math.sin(yaw));

/** Not a toon material: the outline pass would ink every bough black, and the forest would turn into a scribble. */
export const treeMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

/**
 * Drooping boughs in `tiers` round a stem between the heights y0 and y1, `count` of them and `reach` m long at k = 0 (the
 * lowest tier) to 1, and `wide` times their length to each side: the needles in `color` as a flat blade folded along its back, and in `top` what lies on the back, snow or lighter needles.
 */
function boughs(tiers: number, y0: number, y1: number, reach: (k: number) => number, count: (k: number) => number, wide: number, color: number, top: number): TreePart[] {
  const r = rng(91);
  const green: number[] = [];
  const ridges: number[] = [];
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const n = Math.round(count(k));
    for (let b = 0; b < n; b++) {
      const yaw = ((b + r() * 0.7) / n) * Math.PI * 2 + t * 1.3;
      const len = reach(k) * (0.65 + r() * 0.35);
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const y = y0 + (y1 - y0) * k + r() * 0.2;
      const half = len * wide + 0.05;
      /** `out` m from the stem along the bough, `across` m to its side, `up` m above its middle. */
      const at = (out: number, across: number, up: number) => [c * out - s * across, y + up, s * out + c * across];
      const [root, back, tip] = [at(0.05, 0, 0.3), at(len * 0.6, 0, 0.08), at(len, 0, -0.16)];
      const [left, right] = [at(len * 0.55, half, -0.14), at(len * 0.55, -half, -0.14)];
      green.push(...root, ...left, ...back, ...root, ...back, ...right, ...left, ...tip, ...back, ...back, ...tip, ...right);
      // A little above the needles, starting a way out from the stem and uneven to the sides.
      const [foot, ridge, end] = [at(len * 0.25, 0, 0.255), at(len * 0.6, 0, 0.115), at(len, 0, -0.125)];
      const [sl, sr] = [at(len * 0.6, half * (0.3 + r() * 0.25), 0.015), at(len * 0.6, -half * (0.3 + r() * 0.25), 0.015)];
      ridges.push(...foot, ...sl, ...ridge, ...foot, ...ridge, ...sr, ...sl, ...end, ...ridge, ...ridge, ...end, ...sr);
    }
  }
  const geo = (v: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    // Unused, but the cylinders and cones they are merged with have it.
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
    g.computeVertexNormals();
    return g;
  };
  return [
    { geo: geo(green), color },
    { geo: geo(ridges), color: top },
  ];
}

/** A spruce in the tree's scale: boughs from the ground to the top round a dark core; `fine` ones have all of them. */
export function spruce(fine: boolean, winter: boolean): THREE.BufferGeometry {
  const c = conifers(winter);
  const reach = (k: number) => (SPRUCE_REACH - 0.2) * (1 - k) ** 0.75 + 0.2;
  return treeGeometry([
    { geo: new THREE.CylinderGeometry(0.1, 0.2, 2, 6, 1, true).translate(0, 1, 0), color: c.bark },
    { geo: new THREE.ConeGeometry(0.8, 5.6, 7, 1, true).translate(0, 3.6, 0), color: c.core },
    ...(fine && !lite ? boughs(11, 0.5, 6.25, reach, (k) => 12 - 6 * k, 0.2, c.spruce, c.spruceTop) : boughs(6, 0.6, 6.1, reach, (k) => 6 - 3 * k, 0.4, c.spruce, c.spruceTop)),
  ]);
}

/** A pine in the tree's scale: dead boughs up a tall stem, and a ragged crown of needles at the top. */
export function pine(fine: boolean, winter: boolean): THREE.BufferGeometry {
  const c = conifers(winter);
  const full = fine && !lite;
  const r = rng(97);
  const dead: TreePart[] = Array.from({ length: full ? 14 : 5 }, (_, i) => {
    const k = i / (full ? 13 : 4);
    return { geo: stick(new THREE.Vector3(0, 1.5 + 2.8 * k, 0), towards(i * 2.4 + r() * 0.5, 1.45 + r() * 0.2), 0.9 + r() * 0.8, 0.035), color: c.bark, snowy: winter };
  });
  return treeGeometry([
    { geo: new THREE.CylinderGeometry(0.06, 0.17, 6, 6, 1, true).translate(0, 3, 0), color: c.pineBark },
    ...dead,
    ...boughs(full ? 5 : 3, 4.3, 6.1, (k) => 1.7 * Math.sqrt(1 - 0.8 * k), () => (full ? 7 : 4), full ? 0.2 : 0.4, c.pine, c.pineTop),
  ]);
}

/**
 * A leafless crown in the tree's scale, as one geometry: a leader above the trunk and boughs that reach out low
 * down and up near the top, each with three twigs. Every tree shares it, turned and stretched per tree; the boughs
 * lie flatter here than they should look, since the trees are stretched upwards.
 */
export function bareCrown(): THREE.BufferGeometry {
  const r = rng(67);
  const sticks = [stick(new THREE.Vector3(0, 4.8, 0), new THREE.Vector3(0, 1, 0), 2.6, 0.12)];
  const BOUGHS = 10;
  for (let i = 0; i < BOUGHS; i++) {
    const k = i / (BOUGHS - 1);
    // The golden angle apart, so no two boughs stand above each other.
    const yaw = i * 2.4 + r() * 0.5;
    const pitch = 1.3 - 0.5 * k + (r() - 0.5) * 0.2;
    const len = 2.7 - 1.4 * k;
    const from = new THREE.Vector3(0, 2.8 + 3.4 * k, 0);
    const dir = towards(yaw, pitch);
    sticks.push(stick(from, dir, len, 0.07));
    for (const [side, at] of [[-1, 0.3], [1, 0.5], [-1, 0.7]] as const) {
      const foot = from.clone().addScaledVector(dir, len * (at + r() * 0.1));
      sticks.push(stick(foot, towards(yaw + side * (0.6 + r() * 0.4), pitch * 0.75), len * (1.05 - at) * (0.6 + r() * 0.3), 0.04));
    }
  }
  return mergeGeometries(sticks)!;
}

/** How light each tree beyond the corridor is; its colours are in its shape. */
export const EDGE_SHADES = [0xffffff, 0xe8e8e8, 0xd4d4d4];

/**
 * What the trees beyond the corridor look like: a shape and a material per sort, in the tree's scale. The spruces and
 * pines are as the ones along the road but with a tenth of the triangles; the birches take their leaves' colour.
 */
export function edgeLooks(winter: boolean): { kind: TreeKind; geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const c = conifers(winter);
  const r = rng(101);
  const tiers: TreePart[] = [];
  for (const [radius, y, h] of [[1.9, 2.1, 3.6], [1.45, 4.1, 3.2], [0.9, 6.2, 3.4]] as const) {
    tiers.push({ geo: new THREE.ConeGeometry(radius, h, 6, 1, true).translate(0, y, 0), color: c.spruce });
    // Snow or lighter needles on two of the sides of each tier, a little outside the others.
    for (const turn of [r() * 2, 3 + r() * 2]) tiers.push({ geo: new THREE.ConeGeometry(radius * 0.95, h * 0.8, 1, 1, true, turn, 1).translate(0, y + h * 0.1 + 0.08, 0), color: c.spruceTop });
  }
  const stem = (color: number): TreePart => ({ geo: new THREE.CylinderGeometry(0.06, 0.2, 7.6, 4, 1, true).translate(0, 3.8, 0), color });
  const crown = [[1.4, 6.9], [1.1, 5.7]].map(([radius, y]): TreePart => ({ geo: new THREE.IcosahedronGeometry(radius, 0).scale(1, 0.8, 1).translate(0, y!, 0), color: c.pine, snowy: winter }));
  const twigs = Array.from({ length: 7 }, (_, i): TreePart => ({ geo: stick(new THREE.Vector3(0, 3.2 + 0.6 * i, 0), towards(i * 2.4, 0.9), 1.8, 0.06, 3), color: BARE_BOUGHS, snowy: true }));
  const mat = treeMaterial();
  return [
    { kind: 'spruce', geo: treeGeometry(tiers), mat },
    { kind: 'pine', geo: treeGeometry([stem(c.pineBark), ...crown]), mat },
    winter
      ? { kind: 'birch', geo: treeGeometry([stem(0xe6e1d6), ...twigs]), mat }
      : { kind: 'birch', geo: treeGeometry([stem(0xe6e1d6), { geo: new THREE.IcosahedronGeometry(1.6, 1).scale(1, 1.7, 1).translate(0, 5.3, 0), color: 0xffffff, tint: true }]), mat: new TintMaterial() },
  ];
}
