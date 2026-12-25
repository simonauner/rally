/**
 * The dark a standing car leaves on a room's floor (carSelect.ts): deep where each tyre meets it, faint under the body.
 * The sun's shadow and the screen's occlusion (realLook.ts) are both too wide to gather there. Part of the floor's own
 * colour, so there is no plate to see edge-on, and it follows the wheels as they are drawn. A garage photo has no floor
 * (garagePhotos.ts), so there it is a sheet of its own.
 */

import * as THREE from 'three/webgpu';
import { materialColor, positionWorld, uniform, vec2 } from 'three/tsl';
import type { Car } from '../physics/car';

/** How dark it is where a tyre stands and under the middle of the body, 0–1. */
const TYRE = 0.75;
const BODY = 0.3;
/** Half the patch a tyre stands on, across and along (m), and how far from it the dark fades. */
const PATCH = [0.08, 0.05] as const;
const TYRE_FADE = [0.06, 0.12] as const;
const BODY_FADE = 0.3;
/** The gap under a tyre where its contact is gone, and under the body's wheels where the body's shade is (m). */
const TYRE_LIFT = 0.05;
const BODY_LIFT = 0.4;

/** Each wheel's place on the floor (x, z) and how dark it is there. */
const wheels = Array.from({ length: 4 }, () => uniform(new THREE.Vector3()));
/** The middle of the wheels and half the distance between them, across and along. */
const body = uniform(new THREE.Vector4());
const bodyDark = uniform(0);

/** A dark patch round `at`, whole within `half` and fading out over `fade`. */
const patch = (at: THREE.Node<'vec2'>, half: THREE.Node<'vec2'>, fade: THREE.Node<'vec2'>) => {
  const out = positionWorld.xz.sub(at).abs().sub(half).max(0).div(fade);
  return out.dot(out).negate().exp();
};

/** How much of the floor's light the car leaves (0–1). */
function lightLeft() {
  let light: THREE.Node<'float'> = patch(body.xy, body.zw, vec2(BODY_FADE)).mul(bodyDark).oneMinus();
  for (const w of wheels) light = light.mul(patch(w.xy, vec2(...PATCH), vec2(...TYRE_FADE)).mul(w.z).oneMinus());
  return light;
}

/** Makes a room's floor take the car's contact shadow. */
export function contactShadowed<M extends THREE.MeshLambertNodeMaterial | THREE.MeshToonNodeMaterial>(floor: M): M {
  floor.colorNode = materialColor.mul(lightLeft());
  return floor;
}

/** The contact shadow alone, for a picture with a see-through background. Deeper than in a room, whose sun adds a shadow of its own. */
export function contactShadowSheet() {
  const material = new THREE.MeshBasicNodeMaterial({ color: 0, transparent: true, depthWrite: false });
  material.opacityNode = lightLeft().pow(4).oneMinus();
  return new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), material);
}

/** Moves the shadow to the car on the floor at y = 0, or takes it away without one. shortcut: for a car along z, as every room's is; turn the patches with the car if one ever is not. */
export function updateContactShadow(car: Car | null) {
  if (!car) {
    for (const w of wheels) w.value.z = 0;
    bodyDark.value = 0;
    return;
  }
  const near = (gap: number, reach: number) => THREE.MathUtils.clamp(1 - gap / reach, 0, 1);
  let gaps = 0;
  car.wheels.forEach((w, i) => {
    const gap = w.centerW.y - car.params.wheelRadius;
    gaps += gap;
    wheels[i]!.value.set(w.centerW.x, w.centerW.z, TYRE * near(gap, TYRE_LIFT));
  });
  const xs = car.wheels.map((w) => w.centerW.x);
  const zs = car.wheels.map((w) => w.centerW.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  body.value.set((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2);
  bodyDark.value = BODY * near(gaps / 4, BODY_LIFT);
}
