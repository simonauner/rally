import * as THREE from 'three/webgpu';
import { Fn, float, If, int, mix, renderGroup, rtt, screenSize, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { radialBlur } from 'three/addons/tsl/display/radialBlur.js';
import { lite, upscale } from '../quality';
import { ungraded } from './lighting';
import type { Effects } from './effects';

/**
 * How strongly the sun shines into the picture, from the light (applyLight) and then the weather (applyWeather). This and
 * the sun's colour are in the render group, as the fog reads them (lighting.ts).
 */
export const sunStrength = uniform(0).setGroup(renderGroup);
/** How much of the sun's disc shows (0–1), from the light (applyLight) and then the weather (applyWeather). */
export const sunDisc = uniform(0);
/** The sun's colour, from the light. */
export const sunColor = uniform(new THREE.Color()).setGroup(renderGroup);
/** The sun's place in the picture (0–1 from the top left) and how much it shows: 0 behind the camera or far outside. */
const sunUv = uniform(new THREE.Vector2());
const sunShown = uniform(0);
const DISC = 0.025;
const p = new THREE.Vector3();
const fwd = new THREE.Vector3();

/**
 * The sun against the sky in `picture`, only where the sky shows (`depth` at the far plane): a disc, the brightest thing
 * in the picture and nearly white against its warm glow, or a low sun reads as the moon. Its light is blurred out from it,
 * so it falls in shafts between the crowns and around the car.
 * With `upscale` the rays are worked out at half the picture's size, soft as they are, and skipped while the sun is out of sight.
 * shortcut: screen-space only, so a sun outside the picture throws no shafts; switch to the shadow map's godrays if that shows.
 */
export function withSun(picture: THREE.Node<'vec4'>, depth: THREE.Node<'float'>, effects?: Effects): THREE.Node<'vec4'> {
  if (lite) return picture;
  const d = uv().sub(sunUv).mul(vec2(screenSize.x.div(screenSize.y), 1)).length();
  const sky = step(0.99999, depth);
  const disc = mix(sunColor, vec3(1), 0.3).mul(smoothstep(DISC, DISC * 0.85, d));
  const glow = sunColor.mul(smoothstep(0.3, 0, d).pow(3).mul(0.7));
  const light = disc.add(glow).mul(sky.mul(sunStrength).mul(sunShown));
  const spread = (from: THREE.Node<'vec4'>) => radialBlur(from, { center: sunUv, weight: float(0.9), decay: float(0.96), count: int(32), exposure: float(5) }) as THREE.Node<'vec4'>;
  let rays: THREE.Node<'vec4'>;
  if (upscale) {
    const source = rtt(vec4(light, 1)).setResolutionScale(0.5);
    const spreadOut = rtt(
      Fn(() => {
        const out = vec4(0).toVar();
        If(sunShown.greaterThan(0), () => {
          // Less the light itself, which is added at full size below.
          out.assign(spread(source as unknown as THREE.Node<'vec4'>).sub(source as unknown as THREE.Node<'vec4'>));
        });
        return out;
      })(),
    ).setResolutionScale(0.5);
    effects?.set('sunRays', (share) => [source, spreadOut].forEach((r) => r.setResolutionScale(0.5 * share)));
    rays = (spreadOut as unknown as THREE.Node<'vec4'>).add(vec4(light, 1));
  } else rays = spread(vec4(light, 1));
  // Ungraded, so a cold grade doesn't turn it grey; no rim, which would be a dark ring against the glow. Over 1, so the
  // tone mapping rolls it off nearly white above the day's haze and glow, which would otherwise outshine it as a dark disc.
  const face = ungraded(vec3(1, 0.9, 0.62)).mul(4);
  const shown = smoothstep(DISC * 1.15, DISC * 0.75, d).mul(sky).mul(sunShown).mul(sunDisc);
  return vec4(mix(picture.rgb.add(rays.rgb), face, shown), picture.a);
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
