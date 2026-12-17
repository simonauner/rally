import * as THREE from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import type { FogLayer, Weather } from '../physics/weather';
import { lite } from '../quality';
import { fogLayerFar, fogLayerNear, fogLevel, NO_FOG_LAYER, gradeSaturation, gradeTint, skyTone, sunwardAmount } from './lighting';
import { sunDisc, sunStrength } from './sunRays';

/**
 * Visibility and light per weather, on top of time of day. `grey` = how much the sky is greyed out; `sun` and `hemi` =
 * the light's strength: cloud and mist spread the sun's light over the sky, so the shadows are faint; `grade` = the
 * colour cast and saturation the whole picture gets on top of the light's: rain is cold and green-grey, fog washed out;
 * `rays` = how much of the sun shines through (mist scatters it, cloud hides it); `dim` = how much darker the grey sky and fog are.
 */
const LOOK: Record<Weather, { fog: [number, number] | null; grey: number; sun: number; hemi: number; grade: [number, number, number, number]; rays: number; dim?: number }> = {
  clear: { fog: null, grey: 0, sun: 1, hemi: 1, grade: [1, 1, 1, 1], rays: 1 },
  // Seen across the snow, the sky is white and all the light comes from it.
  overcast: { fog: [35, 320], grey: 0.85, sun: 0.18, hemi: 2.4, grade: [1.02, 1, 0.97, 0.8], rays: 0 },
  // Dark under the clouds against a pale sky, the colours drained, as on a wet forest stage.
  rain: { fog: [25, 200], grey: 0.7, sun: 0.15, hemi: 0.8, grade: [0.93, 1, 0.98, 0.6], rays: 0, dim: 0.85 },
  fog: { fog: [6, 75], grey: 0.85, sun: 0.15, hemi: 1.35, grade: [0.98, 1, 1.02, 0.75], rays: 0.5 },
  snowfall: { fog: [20, 150], grey: 0.7, sun: 0.15, hemi: 1.35, grade: [0.95, 0.98, 1.05, 0.8], rays: 0 },
  thaw: { fog: [40, 250], grey: 0.6, sun: 0.2, hemi: 1.4, grade: [0.95, 0.98, 1.02, 0.75], rays: 0 },
};

/** Fog with thicker fog in the dips is a little thinner above them. */
const LIFTED: [number, number] = [10, 120];

/** Moves a layered fog's edge to where the road is `s` m along the stage, each frame. */
export function followFog(layer: FogLayer, s: number) {
  fogLevel.value = layer.level(s);
}

/** The light thrown back up by snow under an overcast sky. */
const SNOWLIGHT = 0xb9bcc0;

/** 1 in rain and thaw: the road darkens and its wheel tracks and pools mirror `skyTone` (render/stage.ts), and in rain the cars' paint is wet (render/carMesh.ts). */
export const wetness = uniform(0);
/** 1 in thaw: the wet snow on the road turns to grey slush. */
export const slush = uniform(0);

/** How much of the sun there is, 0–1, by the weather and the time of day: without it the snowbanks have no blue side in shadow. */
export const sunlit = uniform(1);

/** Greys out the sky and pulls in the fog, everywhere and thicker in the dips with `layer`, which also lies in other weathers; called after applyLight. */
export function applyWeather(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, weather: Weather, layer?: FogLayer) {
  fogLevel.value = layer ? layer.level(0) : NO_FOG_LAYER;
  [fogLayerNear.value, fogLayerFar.value] = LOOK.fog.fog!;
  wetness.value = weather === 'rain' || weather === 'thaw' ? 1 : 0;
  slush.value = weather === 'thaw' ? 1 : 0;
  const look = LOOK[weather];
  gradeTint.value.multiply(new THREE.Color(look.grade[0], look.grade[1], look.grade[2]));
  gradeSaturation.value *= look.grade[3];
  sunStrength.value *= look.rays;
  sunDisc.value *= look.rays;
  sunwardAmount.value *= look.rays;
  // At night the sun is off but for a trace of moonlight.
  sunlit.value = sun.intensity < 0.1 ? 0 : look.sun;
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
  // The snow on the ground lights what faces down nearly as white as the sky does from above.
  if (weather === 'overcast') hemi.groundColor.setHex(SNOWLIGHT);
  sun.intensity *= look.sun;
  hemi.intensity *= look.hemi;
}

const BOX = 36;
const HALF_H = 12;
const UP = new THREE.Vector3(0, 1, 0);

/** Lit as if facing the camera, and added to the picture, so a grain the lamps miss is unseen instead of a black speck. */
function glitter() {
  const mat = new THREE.MeshLambertNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  mat.normalNode = vec3(0, 0, 1);
  return mat;
}

/**
 * What falls: how many, the drop's speed down (m/s), how much it stretches per m/s the camera moves (0: it is already
 * a streak), and its look. Glitter is the snow grains in the air of a dry winter night, too small to show outside the
 * headlights: the only ones lit by the lamps.
 */
const FALLING = {
  rain: { count: 2600, fall: 11, stretch: 0, geo: () => new THREE.BoxGeometry(0.015, 0.55, 0.015), mat: () => new THREE.MeshBasicMaterial({ color: 0xaab6c4, transparent: true, opacity: 0.55 }) },
  snowfall: { count: 3200, fall: 1.3, stretch: 0.05, geo: () => new THREE.IcosahedronGeometry(0.05, 0), mat: () => new THREE.MeshBasicMaterial({ color: 0xffffff }) },
  glitter: { count: 3200, fall: 0.3, stretch: 1, geo: () => new THREE.OctahedronGeometry(0.01, 0), mat: glitter },
};

/** Rain, snowfall or glitter in a box around the camera; drops that fall out of the box start over at the top. */
export class Precipitation {
  readonly mesh: THREE.InstancedMesh;
  private pos: Float32Array;
  private phase: Float32Array;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private last: THREE.Vector3 | null = null;

  constructor(private kind: keyof typeof FALLING) {
    const { geo, mat } = FALLING[kind];
    const count = FALLING[kind].count / (lite ? 2 : 1);
    // Without a toon material the particles avoid the cel-shading outlines.
    this.mesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(geo(), mat(), count);
    this.mesh.frustumCulled = false;
    this.pos = new Float32Array(count * 3);
    this.phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * BOX;
      this.pos[i * 3 + 1] = (Math.random() - 0.5) * 2 * HALF_H;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * BOX;
      this.phase[i] = Math.random() * Math.PI * 2;
    }
  }

  update(dt: number, camera: THREE.Vector3, time: number) {
    const rain = this.kind === 'rain';
    const { fall, stretch } = FALLING[this.kind];
    // Streaks lie along the particle's velocity as the moving camera sees it.
    if (dt > 0) {
      this.dir.subVectors(camera, this.last ?? camera).divideScalar(dt);
      // Faster than any car means the camera cut or was moved, not that it drove there.
      if (this.dir.length() > 100) this.dir.set(0, 0, 0);
      // Flakes are round when the camera stands still and stretch with its speed, to about half a raindrop's length.
      this.s.y = 1 + this.dir.length() * stretch;
      this.dir.y += fall;
      this.q.setFromUnitVectors(UP, this.dir.normalize());
      (this.last ??= new THREE.Vector3()).copy(camera);
    }
    const wrap = (v: number, size: number) => v - size * Math.floor(v / size + 0.5);
    for (let i = 0; i < this.phase.length; i++) {
      const k = i * 3;
      this.pos[k + 1]! -= fall * dt;
      if (!rain) {
        // The flakes drift sideways.
        this.pos[k]! += Math.sin(time * 0.9 + this.phase[i]!) * 0.4 * dt;
        this.pos[k + 2]! += Math.cos(time * 0.7 + this.phase[i]!) * 0.4 * dt;
      }
      // The box follows the camera: position is computed relative to the camera and wrapped around.
      const x = camera.x + wrap(this.pos[k]! - camera.x, BOX);
      const y = camera.y + wrap(this.pos[k + 1]! - camera.y, 2 * HALF_H);
      const z = camera.z + wrap(this.pos[k + 2]! - camera.z, BOX);
      this.pos[k] = x;
      this.pos[k + 1] = y;
      this.pos[k + 2] = z;
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(x, y, z), this.q, this.s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
