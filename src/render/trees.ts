import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cameraPosition, diffuseColor, instanceColor, mix, normalWorld, positionWorld, smoothstep, vec3, vec4, vertexColor } from 'three/tsl';
import { rng } from '../physics/rng';
import { addDistantIndices } from './tiles';
import { lite } from '../quality';
import { BIRCH_WOOD, BOUGH, CARD, carded, cardMaterial, cellUv, FAR, grassUv, HERB_ROWS, PLAIN, SPRUCE_PROFILE, SPRAY, WOOD } from './foliage';
import { forestDay, sunDirection } from './lighting';
import { sunlit } from './weather';

export type TreeKind = 'spruce' | 'pine' | 'birch';

/** Bare birches' and aspens' boughs in winter, under the snow on them. */
export const BARE_BOUGHS = 0x6b5a54;
const TREE_SNOW = 0xf0f3f6;
/** How far a spruce's longest boughs reach from the trunk, at scale 1 (m). */
export const SPRUCE_REACH = 2.6;

/**
 * The spruces' and pines' colours: needles, what lies along the boughs' backs (the light needles, or snow), and bark. In winter nearly black-green, with the bark dark against the snow.
 */
const conifers = (winter: boolean) =>
  winter
    ? { spruce: 0x35483a, spruceTop: TREE_SNOW, pine: 0x3f5340, pineTop: TREE_SNOW, bark: 0x514b4c, pineBark: 0x726159 }
    : { spruce: 0x516e4d, spruceTop: 0x67855d, pine: 0x465f41, pineTop: 0x748e62, bark: 0x6b4a32, pineBark: 0x83634e };

/** A part of a tree in its own colour; `tint` parts also take the tree's colour (setColorAt), through `TintMaterial`. */
export interface TreePart {
  geo: THREE.BufferGeometry;
  /** Offsets in this part's triangle stream to draw at distance, before welding. */
  distant?: number[];
  color: number;
  tint?: boolean;
  /** Snow on what faces up. */
  snowy?: boolean;
  /** What the part is (foliage.ts): a card of the foliage picture, or wood in a birch's bark; else a conifer's wood. */
  card?: number;
  /** How light the part is at a point of it (1: as coloured), for a crown that is dark inside and underneath. */
  shade?: (x: number, y: number, z: number) => number;
}

/**
 * A tree's parts as one geometry with their colours per vertex, so each kind of tree is one draw call, not one per part.
 * The leaves (`tint` parts) are lighter where they face up and darker beneath, so each clump of them reads on its own.
 */
export function treeGeometry(parts: TreePart[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  const shaded = new THREE.Color();
  const snow = new THREE.Color(TREE_SNOW);
  const full = mergeGeometries(
    parts.map(({ geo, color, tint, snowy, card, shade }) => {
      // The icosahedra come without an index; the others have one, and they can only be merged all alike.
      const g = geo.index ? geo : mergeVertices(geo);
      const n = g.getAttribute('position').count;
      c.setHex(color);
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const up = g.getAttribute('normal').getY(i);
        (snowy && up > 0.3 ? snow : tint ? shaded.copy(c).multiplyScalar(0.95 + 0.17 * up) : c).toArray(colors, i * 3);
        if (shade) {
          const p = g.getAttribute('position');
          const k = shade(p.getX(i), p.getY(i), p.getZ(i));
          if (tint && card === CARD) {
            // Skylight cools sheltered foliage. Keep the tree's seasonal
            // pigment, warming only the exposed faces of the sprays.
            const warmth = THREE.MathUtils.clamp(k - 0.86, -0.5, 0.5);
            colors[i * 3]! *= k * (1 + 0.38 * warmth);
            colors[i * 3 + 1]! *= k;
            colors[i * 3 + 2]! *= k * (1 - 0.48 * warmth);
          } else {
            for (let j = 0; j < 3; j++) colors[i * 3 + j]! *= k;
          }
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      // The kind of part and whether it takes the tree's colour, as one attribute: a tile of more than 1024 trees has
      // their places as two vertex buffers, and with one more of its own a tinted tree has nine of WebGPU's eight.
      const kinds = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) kinds.set([card ?? WOOD, tint ? 1 : 0], i * 2);
      g.setAttribute('card', new THREE.BufferAttribute(kinds, 2));
      return g;
    }),
  )!;
  if (parts.some((part) => part.distant)) {
    const indices: number[] = [];
    let start = 0;
    for (const { geo, distant } of parts) {
      const count = geo.index?.count ?? geo.getAttribute('position').count;
      if (distant) {
        for (const i of distant) indices.push(full.index!.getX(start + i));
      } else {
        for (let i = 0; i < count; i++) indices.push(full.index!.getX(start + i));
      }
      start += count;
    }
    addDistantIndices(full, indices);
  }
  return full;
}

/**
 * The material for a `treeGeometry` with a colour per tree: three multiplies every vertex by the instance colour, so
 * the colour is set again afterwards with the instance colour on the `tint` parts only; trunks and snow keep their own.
 * (Dividing the instance colour out of the trunks instead made them flash black now and then.)
 */
export class TintMaterial extends THREE.MeshToonNodeMaterial {
  /** The leaves' drawing and the bark (foliage.ts). */
  private readonly shade: THREE.Node<'vec3'>;

  constructor(edge = false) {
    super({ vertexColors: true });
    this.shade = carded(this, edge);
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    diffuseColor.rgb.assign(vertexColor().mul(mix(vec3(1), instanceColor, attribute('card', 'vec2').y)).mul(this.shade));
  }

  // The sun shines through the leaves' edges when it stands behind the crown, as the camera looks towards it.
  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    const toCamera = cameraPosition.sub(positionWorld).normalize();
    const behind = smoothstep(0.1, 0.8, toCamera.negate().dot(sunDirection));
    const rim = normalWorld.dot(toCamera).abs().oneMinus().pow(2);
    const glow = behind.mul(rim.mul(0.64).add(0.14)).mul(sunlit).mul(attribute('card', 'vec2').y);
    // At low sun, use the shaded colour alone so the warm edge fades in
    // shadow. Blend in the green fill above dawn (11.2°) and reach full
    // strength by the lowest daytime sun (13° on winter stages).
    const highSun = smoothstep(0.20, 0.22, sunDirection.y);
    const fill = diffuseColor.rgb.mul(vec3(0.58, 0.61, 0.42));
    const transmitted = outputNode.rgb.mul(vec3(1.82, 1.48, 0.58));
    const scatter = mix(transmitted, fill.add(transmitted.mul(forestDay)), highSun);
    return super.setupOutput(builder, vec4(outputNode.rgb.add(scatter.mul(glow)), outputNode.a));
  }
}

/** A stick from `from` along `dir`, tapering from `thick` at its foot; open-ended, with `sides` sides. */
export function stick(from: THREE.Vector3, dir: THREE.Vector3, len: number, thick: number, sides = 4): THREE.BufferGeometry {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return new THREE.CylinderGeometry(thick * 0.3, thick, len, sides, 1, true).translate(0, len / 2, 0).applyQuaternion(q).translate(from.x, from.y, from.z);
}

// A thin branch becomes a two-sided strip between opposite edges of its
// original end rings. Pick the widest vertical span for the driver's view.
function distantStick(geo: THREE.BufferGeometry): number[] {
  const p = geo.getAttribute('position');
  const sides = geo.index!.count / 6;
  let low = 0, high = 0;
  for (let i = 1; i < sides; i++) {
    if (p.getY(i) < p.getY(low)) low = i;
    if (p.getY(i) > p.getY(high)) high = i;
  }
  if (low === high) high = Math.floor(sides / 2);
  // The first two indices of each cylinder face are the tip and base.
  const a = low * 6, b = high * 6;
  return [a, a + 1, b, b, a + 1, b + 1];
}

/** The direction `pitch` from straight up, towards `yaw`. */
export const towards = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch), Math.sin(pitch) * Math.sin(yaw));

/** The material of trees in their own colours. */
export const treeMaterial = (winter = false, roughBark = false): THREE.Material => cardMaterial(false, false, winter, roughBark);

/** A flat geometry of triangles `v` (three points each) with a place `uvs` in the foliage picture and a normal `normals` per point. */
function cards(v: number[], uvs: number[], normals: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/**
 * A clump of leaves round `at`, `radius` m: `count` cards of the spray of leaves, turned every way
 * through its middle, each lit as the side of one ball, so the clump is light on its sunny side and dark on the other.
 */
export function leafClump(at: THREE.Vector3, radius: number, r: () => number, count = 7, exposure = 0.5): TreePart {
  const v: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  // Share an outward tilt across each clump, while retaining the rounded
  // lighting of its individual sprays. The uppermost clump faces the sky.
  const outward = new THREE.Vector3(at.x, 0, at.z).normalize().multiplyScalar(0.36);
  outward.y = 0.22 + 0.28 * exposure;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;
  const [a, b, p, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < count; i++) {
    const mid = towards(r() * Math.PI * 2, Math.acos(1 - 2 * r())).multiplyScalar(radius * 0.4 * r()).add(at);
    a.copy(towards(r() * Math.PI * 2, Math.acos(1 - 2 * r())));
    b.copy(towards(r() * Math.PI * 2, Math.acos(1 - 2 * r()))).cross(a).normalize();
    const size = radius * (0.95 + r() * 0.35);
    for (const [x, y] of corners) {
      p.copy(mid).addScaledVector(a, x * size).addScaledVector(b, y * size);
      v.push(p.x, p.y, p.z);
      uvs.push(...cellUv(SPRAY, (x + 1) / 2, (y + 1) / 4));
      // Out from the clump's middle, and a little upwards, as the sky lights it from above.
      n.copy(p).sub(at).normalize().add(outward).normalize();
      normals.push(n.x, n.y, n.z);
    }
  }
  // Bake both the position in the whole crown and the local depth of
  // each leaf group. No per-frame occlusion lookup or extra vertex buffer.
  const reach = Math.hypot(at.x, at.z) + radius;
  const shade = (x: number, y: number, z: number) => {
    const above = THREE.MathUtils.clamp((y - at.y) / radius, -1, 1);
    const edge = Math.min(1, Math.hypot(x, z) / reach);
    return 0.42 + 0.33 * exposure + 0.32 * above + 0.33 * edge;
  };
  return { geo: cards(v, uvs, normals), color: 0xffffff, tint: true, card: CARD, shade };
}

/** The first strips carry the silhouette at distance. Shorter shoots fill
 * the gaps nearby. Two segments let the fern tips bend back down. */
export function forestPlant(kind: number) {
  const fern = kind === 2, grass = kind === 1;
  const v: number[] = [], uvs: number[] = [], normals: number[] = [];
  const count = fern ? 8 : grass ? 3 : 5;
  const keep = fern ? 4 : grass ? 2 : 3;
  const r = rng(314 + kind);
  let split = 0;
  for (let i = 0; i < count; i++) {
    if (i === keep) split = v.length / 3;
    const a = i * 2.4 + r() * 0.24, c = Math.cos(a), s = Math.sin(a);
    const reach = fern ? 0.34 + 0.28 * r() : grass ? 0.12 : 0.17 + 0.14 * r();
    const h = (grass ? 0.54 : fern ? 0.48 : 0.4) * (0.74 + 0.42 * r());
    const offset = fern ? 0 : (r() - 0.5) * 0.33;
    const width = fern ? 0.136 : grass ? 0.46 : 0.29;
    function vertex(x: number, t: number) {
      const along = offset + reach * t;
      const across = width * x * (fern && t === 1 ? 0.52 : 1);
      const y = fern ? h * (t === 1 ? 0.55 : t * 1.7) : h * t;
      v.push(c * along - s * across, y - 0.045, s * along + c * across);
      uvs.push((kind + 0.5 + x * 0.49) / 3, (0.012 + t * 0.976) / HERB_ROWS);
      const tilt = fern ? t * 0.87 - 0.32 : 0.22;
      normals.push(c * tilt - s * x * 0.18, 1, s * tilt + c * x * 0.18);
    }
    for (const [lo, hi] of fern ? [[0, 0.55], [0.55, 1]] as const : [[0, 1]] as const) {
      vertex(-1, lo); vertex(1, lo); vertex(1, hi);
      vertex(-1, lo); vertex(1, hi); vertex(-1, hi);
    }
  }
  return treeGeometry([{ geo: cards(v, uvs, normals), color: 0xffffff, card: CARD,
    distant: Array.from({ length: split }, (_, i) => i),
    shade: (_x, y) => 0.44 + Math.min(0.88, Math.max(0, y * 2.45)) }]);
}

/** Tilt sprays of small leaves out from staggered roots. Each frond
 * uses one strip from the leaf atlas and is lit mainly from above. */
export function fernPatch(arched = false): THREE.BufferGeometry {
  const v: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  // Four bent fronds in the same twelve triangles as six flat ones.
  const quad = [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]] as const;
  const frond = [[-1, 0], [1, 0], [1, 0.58], [-1, 0], [1, 0.58], [-1, 0.58], [-1, 0.58], [1, 0.58], [0, 1]] as const;
  for (let i = 0; i < (arched ? 4 : 6); i++) {
    const yaw = i * 2.4;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const reach = 0.41 + 0.17 * Math.cos(i * 1.7);
    for (const [x, y] of arched ? frond : quad) {
      const along = 0.06 + reach * y;
      const height = arched ? (y === 1 ? 0.24 : y * 0.83) * (1.12 - reach * 0.4) : y * (0.63 - reach * 0.52);
      const across = x * (0.06 + 0.095 * y) + 0.13 * Math.sin(i * 3.8);
      v.push(c * along - s * across, height - 0.04, s * along + c * across);
      uvs.push(...cellUv(SPRAY, 0.5 + x * 0.24, 0.08 + y * 0.42));
      normals.push(c * 0.25, 0.95, s * 0.25);
    }
  }
  return treeGeometry([{ geo: cards(v, uvs, normals), color: 0xffffff, card: CARD, shade: (_x, y) => 0.53 + y * 1.85 }]);
}

/** Stagger three strips of grass or low leafy scrub. Offset the shorter
 * strips so the same six triangles cover a patch instead of a single star. */
export function groundCover(color: number, leafy = false): THREE.BufferGeometry {
  const v: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  for (const [yaw, offset, height] of [[0.3, 0, 1], [1.46, 0.18, 0.68], [2.54, -0.21, 0.82]] as const) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]] as const) {
      const along = x * (leafy ? 0.34 : 0.56);
      const across = offset + y * (leafy ? 0.17 : 0.09);
      v.push(c * along - s * across, y * height * (leafy ? 0.37 : 0.55) - 0.04, s * along + c * across);
      const u = (1 + (offset < 0 ? -x : x)) / 2;
      uvs.push(...(leafy ? cellUv(SPRAY, u, y / 2) : grassUv(u, y)));
      normals.push(-s * 0.10, 0.99, c * 0.10);
    }
  }
  return treeGeometry([{ geo: cards(v, uvs, normals), color, card: CARD, shade: (_x, y) => 0.66 + 1.23 * y }]);
}

/**
 * Drooping boughs in `tiers` round a stem between the heights y0 and y1, `count` of them and `reach` m long at k = 0 (the
 * lowest tier) to 1: the needles in `color` as a card of the bough's drawing folded along its back, and in `top` the snow that lies on the back (TREE_SNOW), if any.
 */
function boughs(kind: 'spruce' | 'pine', tiers: number, y0: number, y1: number, reach: (k: number) => number, count: (k: number) => number, color: number, top: number, simple = false, irregularStand = false): TreePart[] {
  const r = rng(91);
  const green: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  // Only snow needs separate colours for the top and the hanging needles.
  const snowy = top === TREE_SNOW;
  // Unloaded spruce tips sweep sideways too, with less vertical sag.
  const irregular = snowy || kind === 'spruce';
  const variation = rng(241);
  const hanging: number[] = snowy ? [] : green;
  const farGreen: number[] = [];
  const farHanging = snowy ? [] : farGreen;
  const hangingUvs: number[] = snowy ? [] : uvs;
  const hangingNormals: number[] = snowy ? [] : normals;
  for (let t = 0; t < tiers; t++) {
    // Short top shoots overlap the tier below even on a tall, narrow tree.
    const k = 1 - (1 - t / (tiers - 1)) ** 1.25;
    const n = Math.round(count(k));
    for (let b = 0; b < n; b++) {
      const yaw = ((b + r() * (irregularStand ? 1.15 : 0.7)) / n) * Math.PI * 2 + t * 1.3;
      // Shorter groups of branches leave a notch in one side of the crown.
      const notch = Math.max(0, Math.cos(yaw * 2 + k * 5)) ** 3;
      // A loaded side hangs lower. Offset the tips and stagger the whorls without
      // changing the trunk or the maximum reach towards the road.
      // Adjacent branches catch the same drift. Keep the underlying random
      // sequence independent of season so the bare silhouette stays stable.
      const weight = irregular ? variation() : 0;
      const load = snowy ? 0.26 + 0.58 * weight + 0.24 * Math.cos(yaw + k * 4) : weight;
      const sweep = irregular ? (variation() - 0.5) * 0.46 : 0;
      // Group shorter limbs on one side, with open windows between pine fans.
      const shelter = snowy ? 1 : 1 - (kind === 'pine' ? 0.32 : 0.16) * Math.max(0, Math.sin(yaw + k * 1.7));
      const len = shelter * reach(k) * (0.66 + r() * 0.34) * (1 - 0.32 * notch);
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const y = Math.min(6, y0 + (y1 - y0 - 0.3) * k + (r() - 0.5) * (irregularStand ? 0.98 - 0.71 * k : 0.55 - 0.35 * k) + (irregular ? (load - 0.5) * (0.56 - 0.35 * k) : 0));
      // Preserve the two samples once used for a separate snow cap, including on summer trees.
      const spread = 0.78 + 0.49 * r();
      const exposure = 0.25 + 0.48 * r();
      const half = len * (0.38 + 0.06 * Math.sin(yaw + t)) * (irregular ? spread : 1);
      /** `out` m from the stem along the bough, `across` m to its side, `up` m above its middle. */
      const at = (out: number, across: number, up: number) => [c * out - s * across, y + up, s * out + c * across];
      // The boughs hang by their own weight, the long low ones most.
      const droop = len * (0.21 + 0.09 * Math.sin(yaw * 3 + t)) * (1 - 0.6 * k);
      const bend = droop * (snowy ? 0.38 + 1.46 * load : irregular ? 0.56 + 0.55 * load : 1);
      const end = len * Math.sqrt(1 - sweep * sweep);
      const tipY = (irregular ? -0.16 - bend : -0.06 - bend * 0.54 + 0.13 * Math.sin(3 * yaw + k)) + (snowy ? 0.18 * (1 - load) : 0);
      const [root, back, tip] = [at(0, 0, 0.3), at(len * 0.6, -sweep * len * 0.3, 0.08 - bend * 0.45 + (snowy ? load * 0.13 : 0)), at(end, len * sweep, tipY)];
      const wing = (side: number) => at(len * (0.55 + side * sweep * 0.52), half * side, -0.14 - bend * 0.6 + side * sweep * 0.5);
      const [left, right] = [wing(1), wing(-1)];
      // Behind the first rows use a single flat diamond plus the hanging spray. The silhouette stays ragged.
      // Keep the entire bottom whorl. Higher up, join the same four
      // outside corners across the fold, keeping the original UVs.
      const offset = green.length / 3;
      if (!simple) {
        if (t === 0) for (let i = 0; i < 12; i++) farGreen.push(offset + i);
        else farGreen.push(offset, offset + 1, offset + 5, offset + 1, offset + 7, offset + 5);
      }
      if (simple) green.push(...root, ...left, ...right, ...left, ...tip, ...right);
      else green.push(...root, ...left, ...back, ...root, ...back, ...right, ...left, ...tip, ...back, ...back, ...tip, ...right);
      // The same folded blade as a card of the bough's drawing, and a second card hanging from its back with the
      // twigs of one side, so the bough has needles to show from the side too. All of it is lit as facing out and up.
      const u = { root: cellUv(BOUGH, 0.5, 0), left: cellUv(BOUGH, 0, 0.55), right: cellUv(BOUGH, 1, 0.55), back: cellUv(BOUGH, 0.5, 0.6), tip: cellUv(BOUGH, 0.5, 1), rootEdge: cellUv(BOUGH, 0.04, 0), tipEdge: cellUv(BOUGH, 0.04, 1) };
      if (simple) uvs.push(...u.root, ...u.left, ...u.right, ...u.left, ...u.tip, ...u.right);
      else uvs.push(...u.root, ...u.left, ...u.back, ...u.root, ...u.back, ...u.right, ...u.left, ...u.tip, ...u.back, ...u.back, ...u.tip, ...u.right);
      const hang = len * (0.25 + 0.09 * Math.cos(yaw * 4 + t));
      const [rootDown, tipDown] = [at(0, 0, 0.3 - hang * 0.5), at(end, len * sweep, tipY - hang)];
      // At distance only the outer half breaks the silhouette.
      const short = simple && irregular;
      if (!simple) {
        const start = hanging.length / 3;
        for (let i = t === 0 ? 0 : 3; i < 6; i++) farHanging.push(start + i);
      }
      if (!short) {
        hanging.push(...root, ...rootDown, ...tipDown);
        hangingUvs.push(...u.root, ...u.rootEdge, ...u.tipEdge);
      }
      hanging.push(...root, ...tipDown, ...tip);
      hangingUvs.push(...u.root, ...u.tipEdge, ...u.tip);
      const outward = irregular ? exposure : 0.5;
      for (let i = 0; i < (simple ? 6 : 12); i++) normals.push(c * outward, 0.85, s * outward);
      for (let i = 0; i < (short ? 3 : 6); i++) hangingNormals.push(c * 0.5, 0.85, s * 0.5);
    }
  }
  // Each bough is dark at the stem, where the ones above shade it, and light at its tip; the low ones are darker throughout.
  const widest = reach(0);
  const shade = (x: number, y: number, z: number) => (0.42 + 0.75 * Math.min(1, Math.hypot(x, z) / (widest * Math.max(0.25, 1 - (y - y0) / (y1 - y0 + 1))))) * (0.82 + 0.26 * Math.min(1, (y - y0) / (y1 - y0)));
  // Snow follows the folded needle silhouette. The hanging sprays stay green under it.
  const frost = (x: number, y: number, z: number) => shade(x, y, z) * (0.95 + 0.31 * Math.sin(x * 3 + y * 5 + z * 2) + 0.13 * Math.cos(x * 6 - z * 4));
  if (!snowy) return [{ geo: cards(green, uvs, normals), distant: simple ? undefined : farGreen, color, card: CARD, shade }];
  // Patchy frost on the hanging sprays. Bake it into the vertex colours
  // to keep the dark needles visible between patches without another texture.
  const spray = (x: number, y: number, z: number) => {
    const drift = Math.max(0, Math.sin(x * 2 + y * 4 - z * 3));
    return shade(x, y, z) * (0.65 + 3.8 * drift * drift);
  };
  return [
    { geo: cards(green, uvs, normals), distant: simple ? undefined : farGreen, color: top, card: CARD, shade: frost },
    { geo: cards(hanging, hangingUvs, hangingNormals), distant: simple ? undefined : farHanging, color: 0x455356, card: CARD, shade: spray },
  ];
}

// Use the same centre line for the trunk rings and the branch sockets.
// The foot and leader stay on axis. Instancing rotates the bend with the tree.
function stemOffset(kind: TreeKind, h: number): number {
  const bend = kind === 'birch' ? 0.125 : kind === 'pine' ? 0.055 : 0.032;
  return bend * Math.max(0, Math.min((h - 0.11) / 0.41, (1 - h) / 0.48));
}

/** Redistribute the existing rings. A low ring ends the root flare, leaving
 * the middle one for a bend. Distant stems retain their single taper. */
export function trunk(kind: TreeKind, fine: boolean, winter: boolean): THREE.BufferGeometry {
  const height = kind === 'birch' ? 5 : 6.3;
  const foot = kind === 'pine' ? 0.17 : 0.2;
  const tip = kind === 'birch' ? 0.13 : kind === 'pine' ? (winter ? 0.012 : 0.06) : 0.02;
  const geo = new THREE.CylinderGeometry(tip, foot, height, 6, fine ? 3 : 1, true).translate(0, height / 2, 0);
  if (!fine) return geo;
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const rings = [1, 0.52, 0.11, 0];
  for (let i = 0; i < pos.count; i++) {
    const h = rings[Math.round((1 - uv.getY(i)) * 3)]!;
    const a = uv.getX(i) * Math.PI * 2;
    const oval = 1 + 0.065 * Math.cos(2 * a + h * 2);
    const flare = h === 0 ? 1.53 + 0.26 * Math.cos(3 * a) : 1;
    const radius = (foot + (tip - foot) * h) * oval * flare;
    pos.setXYZ(i, stemOffset(kind, h) + radius * Math.sin(a), height * h, radius * Math.cos(a));
    uv.setY(i, h);
  }
  geo.computeVertexNormals();
  // Smooth the duplicated bark seam.
  const normals = geo.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 7) {
    n.fromBufferAttribute(normals, i).add(new THREE.Vector3().fromBufferAttribute(normals, i + 6)).normalize();
    for (const j of [i, i + 6]) normals.setXYZ(j, n.x, n.y, n.z);
  }
  return geo;
}

// Bake darker roots and softer shade under the crown into the trunk vertices.
export const trunkShade = (_x: number, y: number) => y < 0.1 ? 0.57 : y > 3 ? 0.78 : 1;

// Scots pine goes from dark plates at the foot to copper-coloured bark above.
const pineShade = (_x: number, y: number) => y < 0.1 ? 0.34 : y < 3 ? 0.72 : 1.18;

/** Two intersecting, tapered sprays behind the radial boughs. Taper the UVs
 * with the geometry so the clear corners cost no fragments in the shadows. */
function spruceCore(base: number, color: number): TreePart {
  const points: number[] = [], uvs: number[] = [], normals: number[] = [];
  for (const angle of [0, Math.PI / 2]) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const vertex = (side: number, v: number) => {
      const u = side * (0.5 - 0.36 * v);
      points.push(c * u * 3.8, base - 0.4 + (6.98 - base) * v, s * u * 3.8);
      normals.push(c * u, 0.85, s * u);
      uvs.push(...cellUv(SPRUCE_PROFILE, u + 0.5, v));
    };
    vertex(-1, 0); vertex(1, 0); vertex(-1, 1);
    vertex(-1, 1); vertex(1, 0); vertex(1, 1);
  }
  return { geo: cards(points, uvs, normals), color, card: CARD };
}

/** Older spruces in a closed stand have shed their shaded lower branches. */
export function spruce(fine: boolean, winter: boolean, mature = false, irregularStand = false): THREE.BufferGeometry {
  const c = conifers(winter);
  const base = mature ? (winter ? 1.95 : irregularStand ? 2.85 : 2.45) : 0.5;
  const reach = (k: number) => (SPRUCE_REACH - 0.2) * (1 - k) ** 0.75 + 0.2;
  return treeGeometry([
    // Up to the top shoot, or the uppermost boughs hang in the air.
    { geo: trunk('spruce', fine, winter), color: irregularStand ? 0x968579 : c.bark, shade: trunkShade },
    // Broken lower whorls on stems shaded by their neighbours.
    ...(irregularStand && mature && fine && !lite ? Array.from({ length: 10 }, (_, i) => {
      const y = 0.6 + i * 0.23;
      const geo = stick(new THREE.Vector3(stemOffset('spruce', y / 6.3), y, 0), towards(i * 2.41, 1.53 + 0.18 * Math.sin(i)), 0.32 + 0.035 * i + 0.14 * Math.cos(i * 3), 0.022, 3);
      return { geo, distant: distantStick(geo), color: 0x776551 };
    }) : []),
    spruceCore(base, winter ? 0xc5cbd1 : c.spruceTop),
    ...(fine && !lite ? boughs('spruce', mature ? 8 : 11, base, 6.25, reach, (k) => 12 - 6 * k, c.spruce, c.spruceTop, false, irregularStand) : boughs('spruce', 6, base + 0.1, 6.1, reach, (k) => 6 - 3 * k, c.spruce, c.spruceTop, true)),
  ]);
}

/** A pine in the tree's scale: dead boughs up a tall stem, and a ragged crown of needles at the top. */
export function pine(fine: boolean, winter: boolean, irregularStand = false): THREE.BufferGeometry {
  const c = conifers(winter);
  const full = fine && !lite;
  const r = rng(97);
  const dead: TreePart[] = Array.from({ length: full ? 14 : 3 }, (_, i) => {
    const y = 1.5 + 2.8 * (i / (full ? 13 : 2));
    const geo = stick(new THREE.Vector3(fine ? stemOffset('pine', y / 6.3) : 0, y, 0), towards(i * 2.4 + r() * 0.5, 1.45 + r() * 0.2), winter ? 0.28 + r() * 0.98 : irregularStand ? 0.16 + r() * 0.58 : 0.9 + r() * 0.8, winter || irregularStand ? 0.023 : 0.035);
    return { geo, distant: distantStick(geo), color: c.bark, snowy: winter };
  });
  return treeGeometry([
    { geo: trunk('pine', fine, winter), color: irregularStand ? 0xab8d79 : c.pineBark, shade: winter ? pineShade : trunkShade },
    ...dead,
    ...boughs('pine', full ? 5 : 3, winter ? 3.95 : 4.3, 6.1, (k) => 1.7 * Math.sqrt(1 - (winter ? 0.52 : 0.8) * k), () => (full ? 7 : 4), c.pine, c.pineTop, !full, irregularStand),
  ]);
}

/**
 * A leafless crown in the tree's scale, with a leader above the trunk and boughs that reach out low
 * down and up near the top, forking into finer twigs near the road. Each tree turns and stretches the crown. The boughs
 * lie flatter here than they should look, since the trees are stretched upwards.
 */
export function bareCrown(fine = true, bent = fine): TreePart[] {
  const r = rng(67);
  const sticks = [stick(new THREE.Vector3(0, 4.8, 0), new THREE.Vector3(0, 1, 0), 2.6, 0.12)];
  const v: number[] = [], uvs: number[] = [], normals: number[] = [];
  const spray = (base: THREE.Vector3, angle: number, span: number, lift: number) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const [u, h] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
      v.push(base.x + c * u * span, base.y + (h - 0.46) * span * 0.86 + u * lift, base.z + s * u * span);
      normals.push(c * 0.8, 0.6, s * 0.8);
      uvs.push(u, h);
    }
  };
  // The upper leader otherwise projects above the last side branch like a pole.
  // Cluster fine upright shoots around it, with a few descending tips below.
  for (let i = 0; i < (fine ? 8 : 5); i++) {
    const k = i / (fine ? 7 : 4);
    spray(new THREE.Vector3(0, 5.25 + 1.77 * k, 0), i * 2.4, 1.65 - k * 0.72, 0.48 + 0.35 * k);
  }
  const BOUGHS = fine ? 10 : 7;
  for (let i = 0; i < BOUGHS; i++) {
    const k = i / (BOUGHS - 1);
    // The golden angle apart, so no two boughs stand above each other.
    const yaw = i * 2.4 + r() * 0.5;
    const pitch = 1.42 - 0.62 * k + (r() - 0.5) * 0.2;
    const len = (2.7 - 1.4 * k) * (0.82 + 0.21 * Math.sin(yaw * 3));
    const y = 2.65 + 3.65 * k + 0.16 * Math.sin(i * 4);
    const from = new THREE.Vector3(bent ? stemOffset('birch', y / 5) : 0, y, 0);
    const dir = towards(yaw, pitch);
    // A crooked leader turns upwards at the fork. Drop the fine tips behind the first rows.
    const fork = from.clone().addScaledVector(dir, len * 0.54);
    const turn = towards(yaw + 0.55 * Math.sin(i * 3.7), pitch * 0.64);
    sticks.push(stick(from, dir, len * 0.54, 0.056, 3), stick(fork, turn, len * 0.49, 0.029, 3));
    spray(fork, yaw + 0.36 * Math.sin(i * 3.7), len * 0.82, len * (0.14 + k * 0.28));
    for (const side of [-1, 1]) {
      const foot = from.clone().addScaledVector(dir, len * (0.36 + side * 0.12));
      const twig = towards(yaw + side * (0.55 + r() * 0.45), pitch * (0.63 + r() * 0.45));
      if (fine) sticks.push(stick(foot, twig, len * 0.4, 0.024, 3));
      const start = fine ? foot.addScaledVector(twig, len * 0.14) : foot;
      spray(start, Math.atan2(twig.z, twig.x), len * (fine ? 0.65 : 0.74), len * (side * 0.15 + k * 0.32));
    }
  }
  return [
    ...sticks.map((geo, i) => ({ geo, distant: i > (fine ? 4 : 2) ? distantStick(geo) : undefined, color: BARE_BOUGHS, snowy: true })),
    { geo: cards(v, uvs, normals), color: 0xffffff, card: CARD },
  ];
}

/** How much taller than wide the birches by the road are drawn with `leafyCrown`; each tree takes the nearest. */
export const CROWN_STRETCHES = [1.3, 2, 2.8];

/**
 * A birch's or aspen's leafy crown in the tree's scale, over a trunk `stretch` times 5 m tall: a tall oval from 40 % of
 * the way up to above the top, widest low down, of separate lumpy clumps on boughs that rise from the trunk, with the
 * trunk and the sky showing between them. Not stretched itself, so the clumps stay round however tall the tree.
 */
export function leafyCrown(stretch: number): TreePart[] {
  const r = rng(103 + Math.round(stretch * 10));
  const bark = 0xc9c2b4;
  const up = new THREE.Vector3(0, 1, 0);
  const clump = (at: THREE.Vector3, radius: number): TreePart => leafClump(at, radius * 1.15, r, 7, 1);
  const top = 5 * stretch;
  const foot = 0.43 * top;
  const parts: TreePart[] = [{ geo: stick(new THREE.Vector3(0, top - 0.3, 0), up, 1.3, 0.1), color: bark, card: BIRCH_WOOD }, clump(new THREE.Vector3(0, top + 0.9, 0), 0.85)];
  const tiers = Math.max(3, Math.round((top - foot) / 0.9));
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const y = foot + (top - foot) * k;
    const width = 1.65 * Math.sin(Math.PI * (0.18 + 0.76 * k)) ** 0.7 + 0.35;
    for (let b = 0; b < 2; b++) {
      // Opposite each other, the golden angle on from the tier below, so no two clumps hang above each other.
      const yaw = (b + r() * 0.46) * Math.PI + t * 2.4;
      const exposed = Math.cos(yaw + stretch * 3 + k * 0.8);
      // Some near the trunk, some far out: they overlap into one crown with holes, not a string of balls.
      const out = width * (0.54 + r() * 0.48) * (1 + exposed * 0.22);
      const rise = 0.06 + r() * 0.72 + exposed * 0.28;
      const at = new THREE.Vector3(Math.cos(yaw) * out, y + rise, Math.sin(yaw) * out);
      // The bough rises from the trunk a little below its clump, which hangs from its end.
      const from = new THREE.Vector3(stemOffset('birch', (y - 0.6) / top), y - 0.6, 0);
      const to = at.clone().addScaledVector(up, 0.2).sub(from);
      // Spend the fourth side of the upper sticks on visible low forks.
      const geo = stick(from, to.clone().normalize(), to.length(), 0.075, 3);
      parts.push({ geo, distant: t > 0 ? distantStick(geo) : undefined, color: bark, card: BIRCH_WOOD });
      if (t < Math.floor(tiers / 3)) {
        const fork = from.clone().addScaledVector(to, 0.43);
        parts.push({ geo: stick(fork, towards(yaw + 0.76, 0.94), out * 0.58, 0.04, 3), color: bark, card: BIRCH_WOOD });
      }
      // Split the same seven sprays into a dense core and a sparse outer tip.
      const size = (1.05 + r() * 0.4) * (1 - 0.28 * k);
      // Tall birches trail fine sprays below the branch. Shorter crowns fan out.
      const pitch = 1.38 + Math.min(0.84, (stretch - 1.3) * 0.62) + 0.24 * Math.sin(yaw * 3) - 0.26 * k;
      const tip = at.clone().addScaledVector(towards(yaw + 0.38, pitch), size * 0.94);
      // Lower sockets are sheltered by the canopy. The tips see more sky
      // even on the short side of an asymmetric tree.
      const sky = 0.12 + 0.42 * k + 0.16 * (out / width);
      const core = leafClump(at, size, r, 5, sky);
      // The lower fringe and both tip sprays stay intact. Thin only the
      // overlapping sprays inside the upper crown.
      if (t > 0) {
        const p = core.geo.getAttribute('position');
        const sprays = Array.from({ length: 5 }, (_, j) => {
          const first = j * 6;
          let reach = 0;
          for (let i = first; i < first + 6; i++) reach = Math.max(reach, p.getX(i) ** 2 + p.getZ(i) ** 2);
          return { first, reach };
        });
        core.distant = sprays.sort((a, b) => b.reach - a.reach).slice(0, 3).flatMap(({ first }) => Array.from({ length: 6 }, (_, i) => first + i));
      }
      parts.push(core, leafClump(tip, size * 0.62, r, 2, Math.min(1, sky + 0.42)));
    }
  }
  return parts;
}

/** The conifers' tones, on their own colours: no two beside each other quite alike, some yellower and some bluer; the first three are greys, which snow can wear. */
export const TONES = [0xffffff, 0xe8e8e8, 0xd4d4d4, 0xf6f0cc, 0xccdcd8];

/**
 * What the trees beyond the corridor look like: a shape and a material per sort, in the tree's scale. The spruces and
 * pines are as the ones along the road but with a tenth of the triangles; the birches take their leaves' colour.
 */
export function edgeLooks(winter: boolean, mixed = false): { kind: TreeKind; geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const c = conifers(winter);
  const r = rng(101);
  const tiers: TreePart[] = [];
  for (const [radius, y, h] of [[1.9, 2.1, 3.6], [1.45, 4.1, 3.2], [0.9, 6.2, 3.4]] as const) {
    const skirt = new THREE.ConeGeometry(radius, h, 6, 1, true).translate(0, y, 0);
    if (mixed) {
      const points = skirt.getAttribute('position');
      for (let i = 0; i < points.count; i++) {
        const shift = Math.sin(points.getX(i) * 3 + points.getZ(i) * 4 + y);
        points.setY(i, points.getY(i) + shift * 0.46);
        points.setX(i, points.getX(i) + shift * 0.21);
      }
      skirt.computeVertexNormals();
    }
    tiers.push({ geo: skirt, color: c.spruce, card: FAR });
    // Snow or lighter needles on two of the sides of each tier, a little outside the others.
    for (const turn of [r() * 2, 3 + r() * 2]) tiers.push({ geo: new THREE.ConeGeometry(radius * 0.95, h * 0.8, 1, 1, true, turn, 1).translate(0, y + h * 0.1 + 0.08, 0), color: c.spruceTop, card: PLAIN });
  }
  const stem = (color: number): TreePart => ({ geo: new THREE.CylinderGeometry(0.06, 0.2, 7.6, 4, 1, true).translate(0, 3.8, 0), color });
  const crown = [[1.4, 6.9], [1.1, 5.7]].map(([radius, y]): TreePart => ({ geo: new THREE.IcosahedronGeometry(radius, 0).scale(1, 0.8, 1).translate(0, y!, 0), color: c.pine, snowy: winter, card: FAR }));
  const twigs = Array.from({ length: 7 }, (_, i): TreePart => ({ geo: stick(new THREE.Vector3(0, 3.2 + 0.6 * i, 0), towards(i * 2.4, 0.9), 1.8, 0.06, 3), color: BARE_BOUGHS, snowy: true }));
  const mat = cardMaterial(true);
  return [
    { kind: 'spruce', geo: treeGeometry(tiers), mat },
    { kind: 'pine', geo: treeGeometry([stem(c.pineBark), ...crown]), mat },
    winter
      ? { kind: 'birch', geo: treeGeometry([stem(0xe6e1d6), ...twigs]), mat }
      : { kind: 'birch', geo: treeGeometry([stem(0xe6e1d6), { geo: new THREE.IcosahedronGeometry(1.6, 0).scale(1, 1.7, 1).translate(0, 5.3, 0), color: 0xffffff, tint: true, card: FAR }]), mat: new TintMaterial(true) },
  ];
}
