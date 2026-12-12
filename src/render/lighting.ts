import * as THREE from 'three/webgpu';
import { dot, mix, normalView, positionViewDirection, uniform, vec3, vec4 } from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { LAMP_BROKEN, type Car } from '../physics/car';
import type { Light } from '../physics/stage';
import { lite, SHADOW_SIZE } from '../quality';
import { sunColor, sunStrength } from './sunRays';

interface LightPreset {
  sky: number;
  fog: [near: number, far: number];
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number];
  /** Sun position relative to the car; a low sun gives long shadows. */
  sunOffset: [number, number, number];
  headlights: boolean;
  /** Cel-shading outline colour; must be darker than the scene, or it shows as light lines. */
  outline: number;
  /** Bloom strength around the lamps' lenses; only the dark makes them glow out into the picture. */
  bloom: number;
  /** The whole picture's colour cast and saturation (1 = unchanged), so each time of day has one mood. */
  grade: [r: number, g: number, b: number, saturation: number];
  /** How strongly the sun shines into the picture when the camera faces it (render/sunRays.ts); a low sun most. */
  rays: number;
}

/** Lighting per time of day. Day is what has always been there; the rest are darker with a lower sun. */
export const LIGHTS: Record<Light, LightPreset> = {
  day: { sky: 0xcfe3ee, fog: [120, 520], hemi: [0xe8f3ff, 0x8a7a5a, 1.1], sun: [0xfff1d6, 2.4], sunOffset: [40, 70, -30], headlights: false, outline: 0x1c1c24, bloom: 0, grade: [1, 1, 1, 1], rays: 0.5 },
  dawn: { sky: 0xe8c3a8, fog: [80, 380], hemi: [0xc4c8e4, 0x5a4c58, 0.7], sun: [0xffb47a, 1.7], sunOffset: [70, 16, 40], headlights: true, outline: 0x1c1c24, bloom: 0.4, grade: [1.15, 1, 0.78, 1.1], rays: 0.2 },
  dusk: { sky: 0x6a6a96, fog: [50, 260], hemi: [0x8088bc, 0x2e2838, 0.4], sun: [0xff8a5c, 0.6], sunOffset: [-70, 10, 30], headlights: true, outline: 0x101018, bloom: 0.7, grade: [0.97, 0.94, 1.06, 0.85], rays: 0.1 },
  night: { sky: 0x020306, fog: [20, 140], hemi: [0x34406c, 0x0c0c14, 0.008], sun: [0x9fb3ff, 0.01], sunOffset: [30, 60, 40], headlights: true, outline: 0x000000, bloom: 1, grade: [0.9, 0.96, 1.1, 0.75], rays: 0 },
};

/** Unlit lines on the car (shut lines) dim with the ambient light, or they glow at night. 1 = day. */
export const ambientLevel = uniform(1);
/** The sky's colour from the light (applyLight) and then the weather (applyWeather), for what reflects it. */
export const skyTone = uniform(new THREE.Color());

/** How much a surface mirrors (Schlick): `f0` looking straight at it, nearly everything along it. */
export const schlick = (f0: number): THREE.Node<'float'> => positionViewDirection.dot(normalView).clamp(0, 1).oneMinus().pow(5).mul(1 - f0).add(f0);

/** The colour grade's cast and saturation, from the light (applyLight) and then the weather (applyWeather). */
export const gradeTint = uniform(new THREE.Color(1, 1, 1));
export const gradeSaturation = uniform(1);

const LUMA = vec3(0.2126, 0.7152, 0.0722);

/** The colour that comes out of `graded` as `c`, for what should look the same in every light and weather. */
export function ungraded(c: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const uncast = c.div(vec3(gradeTint.r, gradeTint.g, gradeTint.b));
  const luma = vec3(dot(uncast, LUMA));
  return uncast.sub(luma).div(gradeSaturation).add(luma);
}

/** A stage's picture in its grade: saturation around the luminance, then the colour cast. */
export function graded(picture: THREE.Node<'vec4'>): THREE.Node<'vec4'> {
  const luma = vec3(dot(picture.rgb, LUMA));
  return vec4(mix(luma, picture.rgb, gradeSaturation).mul(gradeTint), picture.a);
}

export function applyLight(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, preset: LightPreset) {
  gradeTint.value.setRGB(preset.grade[0], preset.grade[1], preset.grade[2]);
  gradeSaturation.value = preset.grade[3];
  sunColor.value.setHex(preset.sun[0]);
  sunStrength.value = preset.rays;
  scene.background = new THREE.Color(preset.sky);
  skyTone.value.setHex(preset.sky);
  scene.fog = new THREE.Fog(preset.sky, ...preset.fog);
  hemi.color.setHex(preset.hemi[0]);
  hemi.groundColor.setHex(preset.hemi[1]);
  hemi.intensity = preset.hemi[2];
  ambientLevel.value = preset.hemi[2] / LIGHTS.day.hemi[2];
  sun.color.setHex(preset.sun[0]);
  sun.intensity = preset.sun[1];
}

/** View depths where each shadow cascade ends, in metres; the last one fades out towards its end. Lite: shadows end sooner. */
const CASCADE_ENDS = lite ? [20, 80] : [20, 60, 200];
/** The widest vertical field of view any camera uses (main.ts). */
const WIDEST_FOV = 75;

/**
 * Cascaded shadows: one shadow map per slice of the view, sharp near the camera and coarse far off.
 * Returns a function to call every frame, which refits the cascades when the window's shape changes.
 */
export function cascadedShadows(sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera): () => void {
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  // The far slices are hundreds of metres deep along the light. The bias is a fraction of that depth (about 6 cm
  // in the nearest cascade; the node scales it up for the farther ones).
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1000;
  sun.shadow.bias = -0.00006;
  const csm = new CSMShadowNode(sun, {
    cascades: CASCADE_ENDS.length,
    maxFar: CASCADE_ENDS.at(-1),
    mode: 'custom',
    // How far towards the sun a tree may stand and still cast into a slice.
    lightMargin: 100,
    customSplitsCallback: (_count, _near, far, breaks) => breaks.push(...CASCADE_ENDS.map((end) => end / far)),
  });
  csm.fade = true;
  Object.assign(sun.shadow, { shadowNode: csm });

  let fittedAspect = 0;
  return () => {
    // The node has no camera before the first render.
    if (!csm.camera || camera.aspect === fittedAspect) return;
    fittedAspect = camera.aspect;
    // Fitted to the widest view, so the shadow texels don't change size (and shimmer) as the view widens with speed.
    const fov = camera.fov;
    camera.fov = WIDEST_FOV;
    csm.updateFrustums();
    camera.fov = fov;
    camera.updateProjectionMatrix();
  };
}

/** Lamp positions in the car's local coordinates (x = left). */
const LAMP_POS = [
  [0.6, 0.0, 2.0],
  [-0.6, 0.0, 2.0],
] as const;

/** How far the roof light bar reaches, twice the headlights' 120 m. */
export const BAR_REACH = 240;

/** Two headlights that follow the car; a damaged lamp shines dimmer and a broken one not at all. */
export class Headlights {
  readonly group = new THREE.Group();
  private spots: THREE.SpotLight[];
  /** Faint light thrown back onto the car by the lit snow around it, so the body isn't a black silhouette. */
  private bounce = new THREE.PointLight(0xd8e0ff, 0, 7, 2);
  /** The roof light bar's wide beam, out over the road edges and twice as far as the headlights; off without a bar. */
  private bar = new THREE.SpotLight(0xf4f6ff, 0, BAR_REACH, 0.75, 0.5, 0.6);

  constructor() {
    this.spots = LAMP_POS.map(([x, y, z]) => {
      // Soft all the way out, so the beam has no edge: full along the road, fading over the verges and up in the trees.
      // Fades slowly with distance, or the snow at the bonnet burns out before the road ahead is lit.
      const s = new THREE.SpotLight(0xfff2d0, 0, 120, 0.8, 1, 0.6);
      s.position.set(x, y, z);
      // A little up and outward: the snow next to the car gets less of it, the trees and the road's edges in corners more.
      s.target.position.set(x * 5, y + 2, z + 30);
      this.group.add(s, s.target);
      return s;
    });
    // Above and a little behind the car, so it reaches the roof, the sides and the rear.
    this.bounce.position.set(0, 2.6, -1.2);
    this.group.add(this.bounce);
    this.bar.target.position.set(0, -1.5, 30);
    this.group.add(this.bar, this.bar.target);
  }

  update(car: Car) {
    this.group.position.copy(car.pos);
    this.group.quaternion.copy(car.quat);
    this.spots.forEach((s, i) => {
      const dmg = car.lamps[i]!;
      s.intensity = dmg >= LAMP_BROKEN ? 0 : 5.5 * (1 - 0.6 * dmg);
    });
    this.bounce.intensity = (0.5 * (this.spots[0]!.intensity + this.spots[1]!.intensity)) / 23;
    const roof = car.damage.roof;
    this.bar.position.set(0, car.params.body.topY + 0.1, 0.3);
    this.bar.intensity = !car.params.lightBar || roof >= LAMP_BROKEN ? 0 : 6.5 * (1 - 0.6 * roof);
  }
}
