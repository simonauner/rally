import * as THREE from 'three/webgpu';
import { bool, max, mix, modelWorldMatrix, positionLocal, renderGroup, uniform, varying } from 'three/tsl';
import type { Car } from '../physics/car';
import type { BodyShape } from './bodies/shape';

// Map the body to [-1, 1] on each axis. Keep the box out of the scene until the first drive.
const toBody = uniform(new THREE.Matrix4().makeTranslation(0, 1e6, 0)).setGroup(renderGroup);
const centre = new THREE.Vector3();
const half = new THREE.Vector3();

/** From the world to car coordinates, and the cabin there: its middle (z), half length and half width, at the belt line and at the roof. */
const toCar = uniform(toBody.value.clone()).setGroup(renderGroup);
const atBelt = uniform(new THREE.Vector3()).setGroup(renderGroup);
const atRoof = uniform(new THREE.Vector3()).setGroup(renderGroup);
/** The height of the belt line and the roof. */
const heights = uniform(new THREE.Vector2(0, 1)).setGroup(renderGroup);
/** How far below the belt line the cabin is seen into (m): past its deck (cabinDeck in carMesh.ts). */
const DECK = 0.08;
/** The glass bulges out past the straight lines between its corners (m). */
const BULGE = 0.04;

/** Follow the rendered pose, including pitch and roll, and the model's offset from the centre of mass. */
export function updatePlantMask(car: Pick<Car, 'pos' | 'quat' | 'params'>, { belt, roof, screen, backlight, cabinHalfX }: BodyShape) {
  toCar.value.compose(car.pos, car.quat, half.set(1, 1, 1)).invert();
  atBelt.value.set((screen[0] + backlight[0]) / 2, (screen[0] - backlight[0]) / 2 + BULGE, cabinHalfX + BULGE);
  atRoof.value.set((screen[1] + backlight[1]) / 2, (screen[1] - backlight[1]) / 2 + BULGE, cabinHalfX * 0.83 + BULGE); // the roof's width as in decals.ts
  heights.value.set(belt, roof);
  const b = car.params.body;
  centre.set(0, (b.topY + b.bottomY) / 2, b.centerZ ?? 0).applyQuaternion(car.quat).add(car.pos);
  half.set(b.halfX, (b.topY - b.bottomY) / 2, b.halfZ);
  toBody.value.compose(centre, car.quat, half).invert();
}

// Transform once per vertex after wind and instancing, then cut even leaves that straddle a window.
const p = varying(toBody.mul(modelWorldMatrix.mul(positionLocal)).xyz).abs();
const outside = max(max(p.x, p.y), p.z).greaterThan(1);

const c = varying(toCar.mul(modelWorldMatrix.mul(positionLocal)).xyz);
const up = c.y.sub(heights.x).div(heights.y.sub(heights.x));
const cabin = mix(atBelt, atRoof, up.clamp());
const outsideGlass = c.y.lessThan(heights.x.sub(DECK)).or(up.greaterThan(1)).or(c.z.sub(cabin.x).abs().greaterThan(cabin.y)).or(c.x.abs().greaterThan(cabin.z));

const masked = <M extends THREE.NodeMaterial>(material: M, shown: THREE.Node<'bool'>): M => {
  material.maskNode = material.maskNode ? bool(material.maskNode as THREE.Node<'bool'>).and(shown) : shown;
  return material;
};

/** For plants: cut off by the whole car. */
export const outsideCar = <M extends THREE.NodeMaterial>(material: M): M => masked(material, outside);

/** For the snow the car ploughs into: cut away only behind the windows, as it lies close against the bodywork outside. */
export const outsideCabin = <M extends THREE.NodeMaterial>(material: M): M => masked(material, outsideGlass);
