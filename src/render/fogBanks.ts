import * as THREE from 'three/webgpu';
import { Fn, If, Loop, float, frameId, getViewPosition, interleavedGradientNoise, max, mix, screenCoordinate, select, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { FogShadows } from './fogShadows';
import type { CarMesh } from './carMesh';
import type { Stage } from '../physics/stage';
import type { FogLayer } from '../physics/weather';
import { lite } from '../quality';
import { sunlit } from './weather';
import { WIND_WAY } from './wind';
import { type Headlights, skyAt, mistDensity } from './lighting';

export const fogDefaults = {
  density: 0.6, height: 0, softness: 2, size: 85, variation: 0.65,
  ground: 0.6, depth: 1.5, wind: 0.65, direction: THREE.MathUtils.radToDeg(WIND_WAY.angle()),
  beams: 1, spread: 1, pitch: -0.5, upward: 0.3, tails: 1, halo: 1,
  sunShade: 0.5, beamShade: lite ? 0 : 0.85, tailShade: lite ? 0 : 0.8,
};
export type FogSettings = typeof fogDefaults;

// One map for the whole route, including switchbacks. Half floats keep the
// filtered heights in metres; the edge of the map is an empty border.
export function fogField(stage: Pick<Stage, 'xs' | 'ys' | 'zs' | 'heightAt'>, layer: FogLayer) {
  const { xs, ys, zs } = stage;
  const extent = (values: Float64Array) => [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))] as const;
  const [x0, x1] = extent(xs);
  const [z0, z1] = extent(zs);
  const step = Math.max(6, Math.ceil(Math.max(x1 - x0, z1 - z0) / 1500));
  const radius = Math.ceil(96 / step);
  const pad = radius + 2;
  const w = Math.ceil((x1 - x0) / step) + 2 * pad + 1;
  const h = Math.ceil((z1 - z0) / step) + 2 * pad + 1;
  const nearest = new Int32Array(w * h).fill(-1);
  const distance = new Float32Array(w * h).fill(Infinity);
  // Splat road samples into the grid so long stages only need terrain queries
  // near the road. Sample every three metres (the road has a point per metre).
  for (let s = 0; s < xs.length; s += 3) {
    const x = (xs[s]! - x0) / step + pad;
    const z = (zs[s]! - z0) / step + pad;
    for (let j = Math.round(z) - radius; j <= Math.round(z) + radius; j++) {
      for (let i = Math.round(x) - radius; i <= Math.round(x) + radius; i++) {
        const d = (i - x) ** 2 + (j - z) ** 2;
        const k = j * w + i;
        if (d >= distance[k]!) continue;
        distance[k] = d;
        nearest[k] = s;
      }
    }
  }
  const data = new Uint16Array(w * h * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let k = 0; k < nearest.length; k++) {
    const s = nearest[k]!;
    if (s < 0) continue;
    const d = Math.sqrt(distance[k]!) * step;
    const x = x0 + (k % w - pad) * step;
    const z = z0 + (Math.floor(k / w) - pad) * step;
    // The thin layer follows the ground. The deeper bank has a level top and
    // can fill a hollow even when the nearby road climbs out of it.
    data[k * 4] = half(d < 48 ? stage.heightAt(x, z) : ys[s]!);
    data[k * 4 + 1] = half(layer.level(s));
    data[k * 4 + 2] = half(1 - THREE.MathUtils.smoothstep(d, 18, 43));
    data[k * 4 + 3] = half(1 - THREE.MathUtils.smoothstep(d, 46, 90));
  }
  return { data, w, h, x: x0 - (pad + 0.5) * step, z: z0 - (pad + 0.5) * step, step };
}

// Periodic value noise. All octaves wrap, so wind can carry the pattern across
// the road indefinitely. A fixed seed keeps the banks in place on restart.
function fogNoise() {
  const n = 256;
  const data = new Uint8Array(n * n);
  let seed = 193;
  const values = Float32Array.from(data, () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296));
  const fade = (x: number) => x * x * (3 - 2 * x);
  const sample = (x: number, y: number, period: number) => {
    const u = x * period / n, v = y * period / n;
    const i = Math.floor(u), j = Math.floor(v);
    const at = (a: number, b: number) => values[(b % period) * n + a % period]!;
    const row = (b: number) => THREE.MathUtils.lerp(at(i, b), at(i + 1, b), fade(u - i));
    return THREE.MathUtils.lerp(row(j), row(j + 1), fade(v - j));
  };
  for (let i = 0; i < data.length; i++) {
    const x = i % n, y = Math.floor(i / n);
    data[i] = Math.round(255 * (0.58 * sample(x, y, 4) + 0.28 * sample(x, y, 8) + 0.14 * sample(x, y, 24)));
  }
  const noise = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.needsUpdate = true;
  return noise;
}

export class FogBanks {
  readonly settings = { ...fogDefaults };
  enabled = true;
  private readonly bank = uniform(new THREE.Vector4());
  private readonly ground = uniform(new THREE.Vector3());
  private readonly drift = uniform(new THREE.Vector2());
  private readonly terrain?: THREE.DataTexture;
  private readonly carSpace = uniform(new THREE.Matrix4());
  private readonly shape = uniform(new THREE.Vector4());
  private readonly lights = Array.from({ length: 5 }, () => ({
    origin: uniform(new THREE.Vector3()), power: uniform(new THREE.Vector3()),
  }));
  private readonly bounds = new THREE.Vector4();

  constructor(stage: Stage, layer?: FogLayer, private readonly shadows?: FogShadows) {
    if (!layer) return;
    const { data, w, h, x, z, step } = fogField(stage, layer);
    this.terrain = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    this.terrain.magFilter = this.terrain.minFilter = THREE.LinearFilter;
    this.terrain.needsUpdate = true;
    this.bounds.set(x, z, step * w, step * h);
  }

  update(dt: number, headlights: Headlights | null, car: Pick<CarMesh, 'headlampPositions' | 'tailLights'>, dipped = false) {
    const s = this.settings;
    this.shadows?.strength.value.set(
      // As faint as the sun is in this weather, or the trees' shadows stand out as rays under a grey sky.
      this.enabled ? s.sunShade * sunlit.value : 0,
      this.enabled && s.beams && headlights ? s.beamShade : 0,
      this.enabled && s.tails && headlights ? s.tailShade : 0,
    );
    this.shape.value.set(s.spread, s.halo, Math.tan(THREE.MathUtils.degToRad(s.pitch - (dipped ? 2 : 0))), s.upward * (dipped ? 0.4 : 1));
    if (headlights) {
      headlights.group.updateMatrix();
      this.carSpace.value.copy(headlights.group.matrix).invert();
    }
    const set = (index: number, lamp: THREE.SpotLight | undefined, gain: number) => {
      const { origin, power } = this.lights[index]!;
      if (!lamp || !this.enabled) return power.value.setScalar(0);
      // The road spots share a mount across models. Start the visible shafts at the actual lenses.
      origin.value.copy((index < 2 && car.headlampPositions[index]) || lamp.position);
      const { r, g, b } = lamp.color;
      power.value.set(r, g, b).multiplyScalar(lamp.intensity * gain);
    };
    set(0, headlights?.spots[0], s.beams * 0.32);
    set(1, headlights?.spots[1], s.beams * 0.32);
    set(2, headlights?.bar, s.beams * 0.5);
    set(3, car.tailLights[0], s.tails * 9);
    set(4, car.tailLights[1], s.tails * 9);
    const angle = THREE.MathUtils.degToRad(s.direction);
    this.drift.value.x += dt * s.wind * Math.cos(angle);
    this.drift.value.y += dt * s.wind * Math.sin(angle);
    this.bank.value.set(this.enabled ? s.density : 0, s.height, s.softness, s.size);
    this.ground.value.set(this.enabled ? s.ground : 0, s.depth, s.variation);
  }

  // Soft elliptical beams in car space. The finite lens radius keeps the
  // near field smooth, including when looking back at the car.
  private illumination(p: THREE.Node<'vec3'>, forward: THREE.Node<'float'>, world: THREE.Node<'vec3'>) {
    const white = vec3(0).toVar();
    const red = vec3(0).toVar();
    this.lights.forEach(({ origin, power }, i) => {
      const delta = p.sub(origin);
      if (i < 3) {
        const z = max(delta.z, 0);
        // Keep the full lower lobe on the road and taper only the light above
        // the headlamp axis. The auxiliary bar keeps its own level, symmetric beam.
        const axis = vec2(origin.x.mul(4 / 30), i === 2 ? 0 : this.shape.z);
        const offset = delta.xy.sub(axis.mul(z));
        const width = i === 2
          ? vec2(this.shape.x.mul(0.17), 0.09)
          : vec2(this.shape.x.mul(0.31), select(offset.y.greaterThan(0), this.shape.w, 1).mul(0.16));
        const radial = offset.div(width.mul(z).add(0.22));
        const falloff = radial.dot(radial).add(z.mul(0.085)).add(1);
        white.addAssign(power.mul(smoothstep(-0.1, 0.15, delta.z)).div(falloff.mul(falloff)));
      } else {
        // The road spots start 25 cm behind the lenses.
        const back = float(0.25).sub(delta.z);
        const d = vec3(delta.xy, back.mul(0.42)).div(this.shape.y);
        const falloff = d.dot(d).mul(5).add(1);
        red.addAssign(power.mul(smoothstep(-0.05, 0.12, back)).div(falloff.mul(falloff)));
      }
    });
    if (this.shadows) {
      const { front, rear, strength } = this.shadows;
      // Skip the opposite map and the space beyond the falloff of each lamp.
      If(strength.y.greaterThan(0).and(p.z.greaterThan(0)).and(p.z.lessThan(95)), () => {
        white.mulAssign(front.blocked(world).mul(strength.y).oneMinus());
      });
      If(strength.z.greaterThan(0).and(p.z.lessThan(0)).and(p.z.greaterThan(-12)), () => {
        red.mulAssign(rear.blocked(world).mul(strength.z).oneMinus());
      });
    }
    // More light reaches the eye when the droplets scatter it forward.
    return white.mul(smoothstep(-0.2, 1, forward).mul(4).add(1))
      .add(red.mul(smoothstep(-0.8, 0.6, forward).oneMinus()));
  }

  /** Integrate only the air between the eye and the first visible surface.
   * Done once per pixel before temporal AA, independent of geometry overdraw. */
  apply(lit: THREE.Node<'vec3'>, depth: THREE.Node<'float'>, camera: THREE.PerspectiveCamera) {
    const terrain = this.terrain && texture(this.terrain);
    const noise = texture(fogNoise());
    const steps = lite ? 6 : 12;
    const cameraWorld = uniform(camera.matrixWorld);
    const eye = uniform(camera.position);
    const view = getViewPosition(uv(), depth, uniform(camera.projectionMatrixInverse));
    const way = cameraWorld.mul(vec4(view.normalize(), 0)).xyz;
    const range = view.length().min(180);
    const b = this.bank, g = this.ground;
    const bounds = uniform(this.bounds);
    return Fn(() => {
      const transmission = float(1).toVar();
      const shade = float(0).toVar();
      const scatter = vec3(0).toVar();
      const start = this.carSpace.mul(vec4(eye, 1)).xyz.toVar();
      const ray = this.carSpace.mul(vec4(way, 0)).xyz.toVar();
      // Quadratic spacing concentrates samples around the car and lenses.
      const offset = interleavedGradientNoise(screenCoordinate).add(float(frameId.mod(8)).mul(0.618)).fract();
      const unit = range.div(steps * steps);
      Loop(steps, ({ i }) => {
        const index = float(i);
        const length = index.mul(2).add(1).mul(unit);
        const distance = index.mul(index).mul(unit).add(offset.mul(length));
        const local = float(0).toVar();
        const p = eye.add(way.mul(distance));
        if (terrain) {
          const map = terrain.sample(p.xz.sub(bounds.xy).div(bounds.zw)).level(float(0));
          const broad = noise.sample(p.xz.div(b.w.mul(4))).level(float(0)).r.sub(0.5);
          const wisp = noise.sample(p.xz.sub(this.drift).div(vec2(42, 67))).level(float(0)).r.sub(0.5);
          const variation = broad.mul(3).add(wisp.mul(1.3)).mul(g.z);
          const top = map.g.add(b.y).add(variation.mul(2));
          const pool = smoothstep(b.z.negate(), b.z, top.sub(p.y)).mul(map.a).mul(b.x);
          const low = map.r.add(g.y).sub(p.y).add(wisp.mul(g.z).mul(2));
          const veil = smoothstep(-0.65, 0.65, low).mul(map.b).mul(g.x);
          const density = pool.mul(0.031).add(veil.mul(0.018));
          local.assign(density.mul(max(0, variation.add(1))));
        }
        // The base weather already attenuates the scene. Include its mist
        // in the lamp scattering only, avoiding a second coat of haze.
        const light = this.illumination(start.add(ray.mul(distance)), ray.z.negate(), p);
        const air = mistDensity.mul(distance).negate().exp();
        const opacity = local.add(mistDensity).mul(length).negate().exp().oneMinus();
        const weight = transmission.mul(air).mul(opacity);
        scatter.addAssign(light.mul(weight));
        if (this.shadows?.sun) shade.addAssign(this.shadows.shade(p).mul(weight));
        transmission.mulAssign(local.mul(length).negate().exp());
      });
      // Keep direct lamp scatter separate from the shadow on ambient fog.
      const sky = skyAt(way);
      const base = mix(sky, lit, transmission);
      if (!this.shadows?.sun) return base.add(scatter);
      // The base weather uses a different extinction curve. Limit its shade
      // to avoid subtracting more haze than reached a dark foreground object.
      return base.sub(sky.mul(shade).min(base.mul(this.shadows.strength.x))).add(scatter);
    })();
  }
}
