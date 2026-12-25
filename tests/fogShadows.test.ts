import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { blocksFogLight, FogShadows } from '../src/render/fogShadows';

const material = new THREE.MeshBasicMaterial();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(), material);
ground.receiveShadow = true;
assert.ok(blocksFogLight(ground, material));
const grass = new THREE.InstancedMesh(ground.geometry, ground.material, 1);
grass.receiveShadow = true;
assert.ok(!blocksFogLight(grass, material));
const trees = new THREE.InstancedMesh(ground.geometry, ground.material, 1);
trees.castShadow = true;
assert.ok(blocksFogLight(trees, material));

const shadows = new FogShadows();
const scene = new THREE.Scene();
const car = new THREE.Group();
car.position.set(224, 13, -870);
car.rotation.set(0.1, 0.7, -0.07);
const front = new THREE.Vector3(0.6, 0.2, 2);
const rear = new THREE.Vector3(0.6, 0.3, -2.5);
const draws: THREE.Camera[] = [];
let target: THREE.RenderTarget | null = null;
const renderer = {
  getRenderTarget: () => target,
  setRenderTarget: (value: THREE.RenderTarget | null) => target = value,
  getRenderObjectFunction: () => null,
  setRenderObjectFunction: () => {},
  render: (_scene: THREE.Scene, camera: THREE.Camera) => {
    assert.equal(car.visible, false);
    assert.ok(scene.overrideMaterial);
    camera.updateMatrixWorld();
    draws.push(camera);
  },
} as unknown as THREE.WebGPURenderer;
const draw = () => shadows.draw(renderer, scene, car, front, rear);

draw();
assert.equal(draws.length, 0);
shadows.strength.value.set(1, 1, 0);
draw();
assert.deepEqual(draws, [shadows.front.camera]);
shadows.strength.value.set(1, 0, 1);
draw();
assert.deepEqual(draws, [shadows.front.camera, shadows.rear.camera]);
assert.equal(car.visible, true);
assert.equal(scene.overrideMaterial, null);
assert.equal(target, null);

for (const map of [shadows.front, shadows.rear]) {
  const project = (distance: number) => new THREE.Vector3(0, map.front ? front.y : rear.y, map.front ? distance : -distance)
    .applyQuaternion(car.quaternion).add(car.position).applyMatrix4(map.projection.value);
  const a = project(3), b = project(7);
  assert.ok(Math.abs(a.x - 0.5) < 1e-6 && Math.abs(a.y - 0.5) < 1e-6);
  assert.ok(0 < a.z && a.z < b.z && b.z < 1);
}
console.log('Fog shadow passes follow the car, skip disabled lamps and restore the scene.');
