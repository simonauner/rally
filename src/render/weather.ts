import * as THREE from 'three/webgpu';
import { abs, cameraProjectionMatrix, cos, cross, floor, Fn, fract, instancedBufferAttribute, length, materialColor, max, mix, normalize, positionGeometry, screenSize, sin, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import { wetRoad, type FogLayer, type Weather } from '../physics/weather';
import { lite } from '../quality';
import { cloudiness, fogLayerFar, mistDensity, mistPower, fogLayerNear, fogLevel, NO_FOG_LAYER, gradeSaturation, gradeTint, skyTone, SUN_OFF, sunwardAmount } from './lighting';
import { ownStreak } from './realLook';
import { sunDisc, sunStrength } from './sunRays';
import { WIND_WAY } from './wind';

/**
 * Visibility and light per weather, on top of time of day. `grey` = how much the sky is greyed out; `sun` and `hemi` =
 * the light's strength: cloud and mist spread the sun's light over the sky, so the shadows are faint; `grade` = the
 * colour cast and saturation the whole picture gets on top of the light's: rain is cold and green-grey, fog washed out;
 * `rays` = how much of the sun shines through (mist scatters it, cloud hides it); `dim` = how much darker the grey sky and fog are.
 */
interface Look { fog: [number, number] | null; grey: number; sun: number; hemi: number; grade: [number, number, number, number]; rays: number; dim?: number; mist?: [number, number] }
/** Cloudy without snow: soft light from a high grey sky, and still a long view. */
const OVERCAST: Look = { fog: [90, 460], grey: 0.8, sun: 0.2, hemi: 1.25, grade: [0.97, 1, 1.02, 0.85], rays: 0, dim: 0.95 };
const CLEAR: Look = { fog: null, grey: 0, sun: 1, hemi: 1, grade: [1, 1, 1, 1], rays: 1 };
const LOOK: Record<Weather, Look> = {
  clear: CLEAR,
  wetClear: CLEAR,
  overcast: OVERCAST,
  wetOvercast: OVERCAST,
  // Dark under the clouds against a pale sky, the colours drained, as on a wet forest stage.
  rain: { fog: [40, 320], grey: 0.7, sun: 0.15, hemi: 0.8, grade: [0.93, 1, 0.98, 0.6], rays: 0, dim: 0.85, mist: [0.6, 1] },
  fog: { fog: [6, 100], grey: 0.8, sun: 0.15, hemi: 1.4, grade: [0.96, 1.03, 0.95, 1.6], rays: 0, dim: 0.58, mist: [2.8, 1.6] },
  snowfall: { fog: [20, 150], grey: 0.7, sun: 0.15, hemi: 1.35, grade: [0.95, 0.98, 1.05, 0.8], rays: 0 },
  thaw: { fog: [40, 250], grey: 0.6, sun: 0.2, hemi: 1.4, grade: [0.95, 0.98, 1.02, 0.75], rays: 0 },
};

/** Overcast over snow: seen across it, the sky is white and all the light comes from it. */
const OVERCAST_SNOW: Look = { fog: [35, 320], grey: 0.85, sun: 0.18, hemi: 2.4, grade: [1.02, 1, 0.97, 0.8], rays: 0 };

/** Fog with thicker fog in the dips is a little thinner above them. */
const LIFTED: [number, number] = [10, 120];

/** Moves a layered fog's edge to where the road is `s` m along the stage, each frame. */
export function followFog(layer: FogLayer | undefined, s: number) {
  fogLevel.value = layer ? layer.level(s) : NO_FOG_LAYER;
}

/** The light thrown back up by snow under an overcast sky. */
const SNOWLIGHT = 0xb9bcc0;

/** 1 on wet roads (wetRoad): the road darkens and its wheel tracks and pools mirror `skyTone` (render/stage.ts). */
export const wetness = uniform(0);
/** 1 while rain falls: it rings the pools, and the cars' paint is wet (render/carMesh.ts). */
export const raining = uniform(0);
/** 1 in thaw: the wet snow on the road turns to grey slush. */
export const slush = uniform(0);

/** How much of the sun there is, 0–1, by the weather and the time of day: without it the snowbanks have no blue side in shadow. */
export const sunlit = uniform(1);

/** Greys out the sky and pulls in the fog, everywhere and thicker in the dips with `layer`, which also lies in other weathers; called after applyLight. `snow`: on a winter stage. */
export function applyWeather(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, weather: Weather, layer?: FogLayer, snow = false) {
  fogLevel.value = NO_FOG_LAYER; // The old single layer is only used for comparison in fog.html.
  [fogLayerNear.value, fogLayerFar.value] = LOOK.fog.fog!;
  wetness.value = wetRoad(weather) ? 1 : 0;
  raining.value = weather === 'rain' ? 1 : 0;
  slush.value = weather === 'thaw' ? 1 : 0;
  const snowlit = snow && weather === 'overcast';
  const look = snowlit ? OVERCAST_SNOW : LOOK[weather];
  gradeTint.value.multiply(new THREE.Color(look.grade[0], look.grade[1], look.grade[2]));
  gradeSaturation.value *= look.grade[3];
  sunStrength.value *= look.rays;
  sunDisc.value *= look.rays;
  sunwardAmount.value *= look.rays;
  // At night the sun is off but for a trace of moonlight.
  sunlit.value = sun.intensity < SUN_OFF ? 0 : look.sun;
  cloudiness.value = look.fog ? look.grey : 0;
  mistDensity.value = 0;
  if (!look.fog) return;
  const sky = (scene.background as THREE.Color).clone();
  // Same lightness, less colour: an overcast day turns grey and an overcast night stays dark.
  const l = sky.r * 0.3 + sky.g * 0.59 + sky.b * 0.11;
  sky.lerp(new THREE.Color(l, l, l), look.grey).multiplyScalar(look.dim ?? 1);
  scene.background = sky;
  skyTone.value.copy(sky);
  const fog = scene.fog as THREE.Fog;
  const [near, far] = weather === 'fog' && layer ? LIFTED : look.fog;
  scene.fog = new THREE.Fog(sky, Math.min(fog.near, near), Math.min(fog.far, far));
  // `look.mist` = [how many e-folds of fog there are out to `far` in the open (2.3 = 90 % fog), the curve's power].
  if (look.mist) {
    mistPower.value = look.mist[1];
    mistDensity.value = look.mist[0] ** (1 / look.mist[1]) / (scene.fog as THREE.Fog).far;
  }
  // The snow on the ground lights what faces down nearly as white as the sky does from above.
  if (snowlit) hemi.groundColor.setHex(SNOWLIGHT);
  sun.intensity *= look.sun;
  hemi.intensity *= look.hemi;
}

const UP = new THREE.Vector3(0, 1, 0);
/** The snowflakes' sideways drift repeats after this many seconds (both its periods, 20π/9 and 20π/7, divide it). */
const DRIFT_PERIOD = 20 * Math.PI;

/** Lit as if facing the camera, and added to the picture, so a grain the lamps miss is unseen instead of a black speck. */
function glitter() {
  const mat = new THREE.MeshLambertNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  mat.normalNode = vec3(0, 0, 1);
  return mat;
}

const SNOW_BOX = new THREE.Vector3(36, 24, 36);
/**
 * What falls: how many in a box of what size (m) around the camera, the drop's velocity (m/s), how much it stretches
 * per m/s the camera moves (0: it is already a streak), whether it drifts sideways, and its look. Rain is a square that
 * the shader draws out to a thin streak facing the camera, a little aslant in the wind. Glitter is the snow grains in
 * the air of a dry winter night, too small to show outside the headlights. Snowfall in the dark is lit the same way, so
 * only the lamps show it.
 */
const FALLING = {
  rain: { count: 16000, box: new THREE.Vector3(32, 16, 32), vel: new THREE.Vector3(WIND_WAY.x * 1.7, -10, WIND_WAY.y * 1.7), stretch: 0, drift: false, geo: () => new THREE.PlaneGeometry(2, 2), mat: () => new THREE.MeshBasicNodeMaterial({ color: 0xaab6c4, transparent: true, depthWrite: false, side: THREE.DoubleSide }) },
  snowfall: { count: 3200, box: SNOW_BOX, vel: new THREE.Vector3(0, -1.3, 0), stretch: 0.05, drift: true, geo: () => new THREE.IcosahedronGeometry(0.05, 0), mat: () => new THREE.MeshBasicNodeMaterial({ color: 0xffffff }) },
  glitter: { count: 3200, box: SNOW_BOX, vel: new THREE.Vector3(0, -0.3, 0), stretch: 1, drift: true, geo: () => new THREE.OctahedronGeometry(0.01, 0), mat: glitter },
};
/** A raindrop is drawn as long as it falls in this many seconds, by its size: 12–22 cm standing still, longer at speed. */
const EXPOSURE = [0.0058, 0.0111];
/** Half a raindrop's width by its size (m), and at least this many pixels, so a far one thins out instead of flickering. */
const HALF_WIDTH = [0.002, 0.0043];
const HALF_PIXELS = 0.87;
/** No rain nearer the camera than this (m, fading in): a drop there is a bar across the picture. */
const NEAREST = [1, 2.4];
/** How much a small and a large raindrop cover at their middle. */
const COVER = [0.21, 0.47];

/**
 * Rain, snowfall or glitter in a box around the camera; drops that fall out of the box start over at the top. Where each
 * drop is follows from its start and the time alone, so the vertex shader places it and the CPU only sets a few uniforms
 * per frame: no per-drop loop or matrix upload.
 */
export class Precipitation {
  readonly mesh: THREE.InstancedMesh;
  /** The camera's position: the box is centred on it. */
  private camera = uniform(new THREE.Vector3());
  /** Seconds of falling, wrapped to DRIFT_PERIOD so the drift's sines keep their precision on a long stage. */
  private clock = uniform(0);
  /** How far the drops have moved, wrapped to the box's size for the same reason. */
  private moved = uniform(new THREE.Vector3());
  /** The drops' velocity as the moving camera sees it: a raindrop's streak lies along it. */
  private seen = uniform(new THREE.Vector3());
  /** Turns every drop's up to its velocity as the moving camera sees it (a quaternion). */
  private turn = uniform(new THREE.Vector4(0, 0, 0, 1));
  /** How much longer than round a drop is drawn. */
  private stretch = uniform(1);
  private time = 0;
  private q = new THREE.Quaternion();
  private dir = new THREE.Vector3();
  private last: THREE.Vector3 | null = null;

  /** `dark`: night with the headlights on, where snowfall shows only where a lamp lights it. */
  constructor(private kind: keyof typeof FALLING, dark = false) {
    const { geo, mat, drift, box, vel } = FALLING[kind];
    this.seen.value.copy(vel);
    const count = FALLING[kind].count / (lite ? 2 : 1);
    // Where each drop starts (anywhere in a box) and the phase of its drift.
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seeds[i * 4] = (Math.random() - 0.5) * box.x;
      seeds[i * 4 + 1] = (Math.random() - 0.5) * box.y;
      seeds[i * 4 + 2] = (Math.random() - 0.5) * box.z;
      seeds[i * 4 + 3] = Math.random() * Math.PI * 2;
    }
    const seed = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(seeds, 4), 'vec4');
    const phase = seed.w;
    // The flakes drift sideways: the integral of a sideways speed of sin(0.9 t + phase) · 0.4 m/s, and cos(0.7 t + phase) · 0.4 m/s.
    const sideways = drift
      ? vec3(cos(this.clock.mul(0.9).add(phase)).mul(-0.4 / 0.9), 0, sin(this.clock.mul(0.7).add(phase)).mul(0.4 / 0.7))
      : vec3(0, 0, 0);
    // Relative to the camera, wrapped around the box that follows it.
    const size = vec3(box.x, box.y, box.z);
    const rel = seed.xyz.add(sideways).add(this.moved).sub(this.camera);
    const wrapped = rel.sub(size.mul(floor(rel.div(size).add(0.5))));
    const material = kind === 'snowfall' && dark ? glitter() : mat();
    if (kind === 'rain') {
      // As a camera's exposure draws a drop: a streak along its way across the picture, thin and soft, its ends pointed.
      const big = fract(phase.mul(7.3));
      const far = length(wrapped);
      // A pixel's size at the drop: the projection's vertical scale is one over the tangent of half the angle of view.
      const pixel = far.mul(2).div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y));
      const along = this.seen.mul(mix(EXPOSURE[0]!, EXPOSURE[1]!, big)).mul(positionGeometry.y);
      const across = normalize(cross(this.seen, wrapped)).mul(max(mix(HALF_WIDTH[0]!, HALF_WIDTH[1]!, big), pixel.mul(HALF_PIXELS))).mul(positionGeometry.x);
      material.positionNode = this.camera.add(wrapped).add(along).add(across);
      // It fades out before the box's walls, where the drops wrap round.
      const cover = smoothstep(box.x / 4, box.x / 2, far).oneMinus().mul(smoothstep(NEAREST[0]!, NEAREST[1]!, far)).mul(mix(COVER[0]!, COVER[1]!, big));
      material.opacityNode = varying(cover).mul(abs(positionGeometry.x).oneMinus()).mul(positionGeometry.y.mul(positionGeometry.y).oneMinus());
    } else {
      // The flake's own shape, stretched and turned (v + 2 q × (q × v + w v)).
      const local = positionGeometry.mul(vec3(1, this.stretch, 1));
      const axis = this.turn.xyz;
      const turned = local.add(cross(axis, cross(axis, local).add(local.mul(this.turn.w))).mul(2));
      material.positionNode = this.camera.add(wrapped).add(turned);
    }
    // A streak of its own motion already: the speed blur leaves it as it is.
    material.colorNode = Fn(() => {
      ownStreak.assign(1);
      return materialColor;
    })();
    // The instance matrices stay identity.
    this.mesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(geo(), material, count);
    this.mesh.frustumCulled = false;
  }

  update(dt: number, camera: THREE.Vector3) {
    const { vel, stretch, box } = FALLING[this.kind];
    // Streaks lie along the particle's velocity as the moving camera sees it.
    if (dt > 0) {
      this.dir.subVectors(camera, this.last ?? camera).divideScalar(dt);
      // Faster than any car means the camera cut or was moved, not that it drove there.
      if (this.dir.length() > 100) this.dir.set(0, 0, 0);
      // Flakes are round when the camera stands still and stretch with its speed, to about half a raindrop's length.
      this.stretch.value = 1 + this.dir.length() * stretch;
      this.dir.sub(vel);
      this.seen.value.copy(this.dir);
      this.q.setFromUnitVectors(UP, this.dir.normalize());
      this.turn.value.set(this.q.x, this.q.y, this.q.z, this.q.w);
      (this.last ??= new THREE.Vector3()).copy(camera);
    }
    this.time = (this.time + dt) % DRIFT_PERIOD;
    this.clock.value = this.time;
    const m = this.moved.value;
    m.set((m.x + vel.x * dt) % box.x, (m.y + vel.y * dt) % box.y, (m.z + vel.z * dt) % box.z);
    this.camera.value.copy(camera);
  }
}
