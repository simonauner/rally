// A snowbank is pressed down under the car, rises beside it, stays so, and is whole again after a restart.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import type { Car } from '../src/physics/car';
import { SnowDents } from '../src/render/snowDents';

// Flat ground with a bank 0.7 m high from x = -1 outwards, and road on the other side, as rows along z (left, +x, first).
const COLS = 41;
const ROWS = 41;
const geo = new THREE.BufferGeometry();
const pos: number[] = [];
const idx: number[] = [];
for (let r = 0; r < ROWS; r++)
  for (let c = 0; c < COLS; c++) {
    const x = 5 - c * 0.25;
    pos.push(x, x < -1 ? 0.7 : 0, (r - 20) * 0.75);
    const v = r * COLS + c;
    if (r && c) idx.push(v - COLS - 1, v - COLS, v - 1, v - 1, v - COLS, v);
  }
geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
geo.setAttribute('lip', new THREE.Float32BufferAttribute(new Float32Array(COLS * ROWS), 1));
geo.setIndex(idx);
geo.computeVertexNormals();
geo.computeBoundingSphere();
const mesh = new THREE.Mesh(geo);
mesh.userData.snowbank = COLS;
const lumps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3), undefined, 2);
lumps.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2.5, 0.7, 0));
lumps.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-4.5, 0.7, 6));
lumps.computeBoundingSphere();
lumps.userData.snowLumps = true;
const group = new THREE.Group().add(mesh, lumps);

const y = (x: number, z: number) => geo.getAttribute('position').getY((Math.round(z / 0.75) + 20) * COLS + Math.round((5 - x) / 0.25));
const before = [...geo.getAttribute('position').array];
const normals = [...geo.getAttribute('normal').array];
const dents = new SnowDents(group, () => 0);
const car = {
  pos: new THREE.Vector3(0, 0.5, 0),
  quat: new THREE.Quaternion(),
  params: { body: { halfX: 0.8, halfZ: 2, bottomY: -0.3, topY: 0.9 } },
} as unknown as Car;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);

dents.update(car);
assert.deepEqual([...geo.getAttribute('position').array], before, 'a car on the road leaves the bank alone');

// Close beside it, without touching.
car.pos.x = -0.05;
dents.update(car);
assert.deepEqual([...geo.getAttribute('position').array], before, 'nor does one passing close by');

car.pos.y = 2;
car.pos.x = -2.5;
dents.update(car);
assert.deepEqual([...geo.getAttribute('position').array], before, 'so does one flying over it');

car.pos.y = 0.5;
dents.update(car);
near(y(-2.5, 0), 0.2); // the body's underside
assert.ok(y(-3.5, 0) > 0.2 && y(-3.5, 0) < 0.7, 'its sides slope');
assert.ok(y(-3.75, 0) > 0.7 && y(-3.75, 0) <= 0.77 + 1e-3, 'a rim beside it');
near(y(-4.5, 0), 0.7);
// What falls into the hole lands on its bottom, between the vertices too, and on the slope.
near(dents.heightAt(-2.6, 0.3)!, 0.2);
const slope = dents.heightAt(-3.45, 0.1)!;
assert.ok(slope > 0.2 && slope < 0.7, String(slope));
assert.equal(dents.heightAt(-4.6, 0), undefined, 'untouched snow is the stage\'s');
near(y(0, 0), 0);
assert.ok(lumps.instanceMatrix.array[13]! < 0, 'the hump under the car is gone');
near(lumps.instanceMatrix.array[29]!, 0.7);
assert.ok(geo.getAttribute('normal').array.every(Number.isFinite));
const up = geo.getAttribute('normal');
for (let v = 0; v < up.count; v++) assert.ok(up.getY(v) > 0, 'every normal points up');

// On its side the body reaches down to the ground, and no further.
car.quat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
dents.update(car);
near(y(-2.5, 0), 0);

// It lies as it was when the car has left, and is whole after a restart.
car.pos.x = 20;
dents.update(car);
near(y(-2.5, 0), 0);
near(dents.heightAt(-2.5, 0)!, 0);
dents.reset();
assert.equal(dents.heightAt(-2.5, 0), undefined);
assert.deepEqual([...geo.getAttribute('position').array], before);
geo.getAttribute('normal').array.forEach((n, i) => near(n, normals[i]!));
assert.ok(geo.getAttribute('lip').array.every((l) => l === 0));
near(lumps.instanceMatrix.array[13]!, 0.7);
console.log('snow dents ok');
