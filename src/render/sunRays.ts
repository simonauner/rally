import * as THREE from 'three/webgpu';
import { float, int, mix, screenSize, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { radialBlur } from 'three/addons/tsl/display/radialBlur.js';
import { lite } from '../quality';

/** How strongly the sun shines into the picture, from the light (applyLight) and then the weather (applyWeather). */
export const sunStrength = uniform(0);
/** The sun's colour, from the light. */
export const sunColor = uniform(new THREE.Color());
/** The sun's place in the picture (0–1 from the top left) and how much it shows: 0 behind the camera or far outside. */
const sunUv = uniform(new THREE.Vector2());
const sunShown = uniform(0);
const DISC = 0.025;
const p = new THREE.Vector3();
const fwd = new THREE.Vector3();

/**
 * The sun against the sky in `picture`: a flat disc with a glow, only where the sky shows (`depth` at the far plane),
 * blurred out from the sun so its light falls in shafts between the crowns and around the car.
 * shortcut: screen-space only, so a sun outside the picture throws no shafts; switch to the shadow map's godrays if that shows.
 */
export function withSun(picture: THREE.Node<'vec4'>, depth: THREE.Node<'float'>): THREE.Node<'vec4'> {
  if (lite) return picture;
  const d = uv().sub(sunUv).mul(vec2(screenSize.x.div(screenSize.y), 1)).length();
  const sky = step(0.99999, depth);
  // A flat, nearly white disc with a hard edge, as the rest is drawn, in a glow of the sun's colour.
  const disc = mix(sunColor, vec3(1), 0.7).mul(smoothstep(DISC, DISC * 0.85, d));
  const glow = sunColor.mul(smoothstep(0.3, 0, d).pow(3).mul(0.7));
  const light = disc.add(glow).mul(sky.mul(sunStrength).mul(sunShown));
  const rays = radialBlur(vec4(light, 1), { center: sunUv, weight: float(0.9), decay: float(0.96), count: int(32), exposure: float(5) }) as THREE.Node<'vec4'>;
  return vec4(picture.rgb.add(rays.rgb), picture.a);
}

/** Puts the sun where `camera` sees `sun` shine from; call every frame before rendering. */
export function placeSun(camera: THREE.Camera, sun: THREE.DirectionalLight) {
  camera.getWorldDirection(fwd);
  p.subVectors(sun.position, sun.target.position).normalize();
  const ahead = fwd.dot(p);
  p.multiplyScalar(100).add(camera.position).project(camera);
  sunUv.value.set(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  // Fades out as it leaves the picture, and is gone behind the camera.
  const outside = Math.max(Math.abs(p.x), Math.abs(p.y)) - 1;
  sunShown.value = ahead <= 0 ? 0 : THREE.MathUtils.clamp(1 - outside * 2, 0, 1);
}
