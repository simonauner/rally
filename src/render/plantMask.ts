import * as THREE from 'three/webgpu';
import { bool, max, modelWorldMatrix, positionLocal, renderGroup, uniform, varying } from 'three/tsl';
import type { Car } from '../physics/car';

// Map the body to [-1, 1] on each axis. Keep the box out of the scene until the first drive.
const toBody = uniform(new THREE.Matrix4().makeTranslation(0, 1e6, 0)).setGroup(renderGroup);
const centre = new THREE.Vector3();
const half = new THREE.Vector3();

/** Follow the rendered pose, including pitch and roll, and the model's offset from the centre of mass. */
export function updatePlantMask(car: Pick<Car, 'pos' | 'quat' | 'params'>) {
  const b = car.params.body;
  centre.set(0, (b.topY + b.bottomY) / 2, b.centerZ ?? 0).applyQuaternion(car.quat).add(car.pos);
  half.set(b.halfX, (b.topY - b.bottomY) / 2, b.halfZ);
  toBody.value.compose(centre, car.quat, half).invert();
}

// Transform once per vertex after wind and instancing, then cut even leaves that straddle a window.
const p = varying(toBody.mul(modelWorldMatrix.mul(positionLocal)).xyz).abs();
const outside = max(max(p.x, p.y), p.z).greaterThan(1);

export function outsideCar<M extends THREE.NodeMaterial>(material: M): M {
  material.maskNode = material.maskNode ? bool(material.maskNode as THREE.Node<'bool'>).and(outside) : outside;
  return material;
}
