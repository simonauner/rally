import * as THREE from 'three/webgpu';
import { float, mix, normalWorld, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';

/** A tree that hides the sky: its foot, how wide its crown is (`scale`, 1 = a normal tree) and its top's height above the foot (m). */
export interface SkyTree { x: number; y: number; z: number; scale: number; height: number }

/** The map's texel (m). */
const CELL = 4;
/** How far (m) from a tree the sky is worked out; farther off all of it shows. */
const REACH = 48;
/** The area (m²) a crown of scale 1 covers, its thin rim left out. */
const CROWN = 11;
/** How much light a crown stops, straight down: exp(-this) comes through where the crowns just cover the ground. */
const DENSITY = 1.3;
/** The rays towards the sky: compass directions, and elevations that each stand for as much of the light on flat ground. */
const AROUND = 8;
const SIN2 = [0.125, 0.375, 0.625, 0.875];
/** The light left where no sky shows at all: what the trunks, the crowns and the ground throw between them. */
const LEAST = 0.3;
/** The most the light on open ground may rise over what the times of day and the weathers are tuned to. */
const MOST = 1.15;

export interface SkyMap { x0: number; z0: number; nx: number; nz: number; /** Per texel: the share of the sky's light that reaches the ground (0–1), the ground's height, the treetops' height (m), the additional lateral light at a forest edge. */ data: Float32Array }

/** How much of the sky shows from the ground between `trees`, on a grid over them all: rays through crowns that dim them the more, the denser they stand. */
export function skyMap(trees: SkyTree[], sun?: readonly [number, number, number]): SkyMap {
  // Project the existing first moment of sky visibility onto the sun.
  // High sun leaves less of a difference between the two forest edges.
  const length = sun ? Math.hypot(...sun) || 1 : 1;
  const sunX = sun ? sun[0] / length : 0, sunZ = sun ? sun[2] / length : 0;
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const t of trees) {
    minX = Math.min(minX, t.x);
    maxX = Math.max(maxX, t.x);
    minZ = Math.min(minZ, t.z);
    maxZ = Math.max(maxZ, t.z);
  }
  const x0 = minX - REACH - CELL;
  const z0 = minZ - REACH - CELL;
  const nx = Math.ceil((maxX + REACH + CELL - x0) / CELL) + 1;
  const nz = Math.ceil((maxZ + REACH + CELL - z0) / CELL) + 1;
  const count = nx * nz;
  const [cover, foot, tall, dim] = [0, 1, 2, 3].map(() => new Float32Array(count)) as [Float32Array, Float32Array, Float32Array, Float32Array];
  // Each tree is shared out over the four texels it stands between.
  for (const t of trees) {
    const [fx, fz] = [(t.x - x0) / CELL, (t.z - z0) / CELL];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const w = ((CROWN * t.scale * t.scale) / (CELL * CELL)) * (di ? fx - i : 1 - fx + i) * (dj ? fz - j : 1 - fz + j);
      const c = (j + dj) * nx + i + di;
      cover[c]! += w;
      foot[c]! += w * t.y;
      tall[c]! += w * t.height;
    }
  }
  const near = new Uint8Array(count);
  const r = Math.ceil(REACH / CELL);
  for (let c = 0; c < count; c++) {
    if (!cover[c]) continue;
    foot[c]! /= cover[c]!;
    tall[c]! /= cover[c]!;
    // How much a metre of the way through the crowns here dims.
    dim[c] = (DENSITY * cover[c]!) / Math.max(1, tall[c]!);
    const [i, j] = [c % nx, Math.floor(c / nx)];
    for (let b = Math.max(0, j - r); b <= Math.min(nz - 1, j + r); b++) near.fill(1, b * nx + Math.max(0, i - r), b * nx + Math.min(nx - 1, i + r) + 1);
  }
  const rays = Array.from({ length: AROUND }, (_, k) => (k / AROUND) * 2 * Math.PI).flatMap((yaw) => SIN2.map((s2) => ({ dx: Math.cos(yaw), dz: Math.sin(yaw), rise: Math.sqrt(s2 / (1 - s2)) * CELL, way: CELL / Math.sqrt(1 - s2) })));
  const data = new Float32Array(count * 4);
  for (let c = 0; c < count; c++) {
    data[c * 4] = 1;
    if (!near[c]) continue;
    const [i, j] = [c % nx, Math.floor(c / nx)];
    let seen = 0;
    let sideX = 0, sideZ = 0;
    let [weight, ground, top] = [0, 0, 0];
    for (const { dx, dz, rise, way } of rays) {
      let depth = 0;
      // Sampled half a texel in, then every texel, until the ray is out of the trees or of reach.
      for (let n = 0.5; n < r; n++) {
        const [a, b] = [Math.round(i + dx * n), Math.round(j + dz * n)];
        if (a < 0 || b < 0 || a >= nx || b >= nz) break;
        const at = b * nx + a;
        if (!dim[at]) continue;
        if (rise * n < tall[at]!) depth += dim[at]! * way;
        const w = cover[at]! / (n * n);
        weight += w;
        ground += w * foot[at]!;
        top += w * (foot[at]! + tall[at]!);
      }
      const light = Math.exp(-depth);
      seen += light;
      sideX += light * dx;
      sideZ += light * dz;
    }
    data[c * 4] = seen / rays.length;
    data[c * 4 + 1] = weight ? ground / weight : 0;
    data[c * 4 + 2] = weight ? top / weight : 0;
    // At a forest edge the open side lights the trunks and shrubs. Opposite directions
    // cancel on an open field, in the middle of a straight road and deep in the stand.
    data[c * 4 + 3] = (Math.hypot(sideX, sideZ) + 0.62 * (sideX * sunX + sideZ * sunZ)) / rays.length;
  }
  return { x0, z0, nx, nz, data };
}

const mapTexture = (data: Float32Array, nx: number, nz: number) => {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]!);
  const tex = new THREE.DataTexture(half, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
};

/**
 * The sky's light, as three's own hemisphere light but dimmer among trees, where they hide the sky: the same everywhere
 * until `shadeBy`. The stage's road keeps the light that the times of day and the weathers are tuned to, as an eye used to
 * the forest sees it: the ground under the trees is darker than it and open ground a little lighter.
 */
export class SkyLight extends THREE.HemisphereLight {
  /** The map (skyMap), and where it lies: its first texel's middle and one over its size. */
  readonly map = texture(mapTexture(new Float32Array([1, 0, 0, 0]), 1, 1));
  readonly corner = uniform(new THREE.Vector2());
  readonly perMetre = uniform(new THREE.Vector2());
  /** One over the share of the light that reaches the stage's road. */
  readonly gain = uniform(1);

  private skyAlong = new Float32Array(0);

  /** Average a short stretch of road, so a gap between two crowns cannot flash the exposure. */
  roadSky(s: number) {
    const at = (offset: number) => this.skyAlong[Math.max(0, Math.min(this.skyAlong.length - 1, Math.round(s) + offset))] ?? 1;
    return (at(-8) + at(-4) + at(0) * 2 + at(4) + at(8)) / 6;
  }

  /** `road`: the x and z of points along the stage's road. */
  shadeBy(trees: SkyTree[], road: { xs: ArrayLike<number>; zs: ArrayLike<number> }, daylight = false, sun?: readonly [number, number, number]) {
    if (!trees.length) return;
    const { x0, z0, nx, nz, data } = skyMap(trees, daylight ? sun : undefined);
    this.skyAlong = Float32Array.from(road.xs, (x, k) => {
      const i = Math.round((x - x0) / CELL);
      const j = Math.round((road.zs[k]! - z0) / CELL);
      return i < 0 || i >= nx || j < 0 || j >= nz ? 1 : data[(j * nx + i) * 4]!;
    });
    const seen = this.skyAlong.slice().sort();
    this.gain.value = 1 / THREE.MathUtils.lerp(LEAST, 1, seen[seen.length >> 1]!);
    // Meter the road before baking. Pack indirect brightness and a signed
    // colour shift into R and A. Keep the ordinary edge fill in other light.
    for (let i = 0; i < data.length; i += 4) {
      const sky = data[i]!;
      const edge = data[i + 3]!;
      if (!daylight) {
        data[i] = THREE.MathUtils.lerp(LEAST, 1, sky + edge * 0.65);
        data[i + 3] = 0;
        continue;
      }
      const floor = sky - 0.8 * sky * (1 - sky) ** 2 + edge * 2.65;
      // Preserve direct sun and the open road. Lower the diffuse floor
      // below dense crowns, with warm bounce near a sun-facing opening.
      const shelter = 1 - THREE.MathUtils.smoothstep(floor, 0.035, 0.31);
      data[i] = THREE.MathUtils.lerp(LEAST, 1, Math.min(1, floor - 0.13 * shelter));
      data[i + 3] = Math.min(1, edge * 3.8) - 0.72 * shelter;
    }
    this.map.value.dispose();
    this.map.value = mapTexture(data, nx, nz);
    this.corner.value.set(x0 - CELL / 2, z0 - CELL / 2);
    this.perMetre.value.set(1 / (nx * CELL), 1 / (nz * CELL));
  }
}

class SkyLightNode extends THREE.HemisphereLightNode {
  static get type() {
    return 'SkyLightNode';
  }

  setup(builder: THREE.NodeBuilder) {
    const { map, corner, perMetre, gain } = this.light as SkyLight;
    // No mipmaps, so the level is given: a light is also worked out where the shader may not take derivatives.
    const here = map.sample(vec2(positionWorld.x, positionWorld.z).sub(corner).mul(perMetre)).level(float(0));
    // Up through the crowns more and more of the sky shows, all of it at their tops.
    const below = smoothstep(here.g, here.b.max(here.g.add(1)), positionWorld.y).oneMinus();
    const seen = mix(1, here.r.min(1), below);
    const bounce = vec3(0.16, 0.085, -0.13).mul(here.a.mul(below)).add(1);
    const { colorNode, groundColorNode, lightDirectionNode } = this as unknown as Record<'colorNode' | 'groundColorNode' | 'lightDirectionNode', THREE.Node<'vec3'>>; // three's types leave them out
    const sky = mix(groundColorNode, colorNode, normalWorld.dot(lightDirectionNode).mul(0.5).add(0.5));
    (builder.context as { irradiance: THREE.Node<'vec3'> }).irradiance.addAssign(sky.mul(bounce).mul(seen.mul(gain).min(MOST)));
    return undefined as never;
  }
}
(SkyLight as unknown as { registerNode(node: typeof SkyLightNode): void }).registerNode(SkyLightNode); // new in r187, not in three's types
