import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { prepareStagePipelines } from '../src/render/stagePipelines';
import { TILE_NAME } from '../src/render/tiles';

const stage = new THREE.Group();
const grass = new THREE.BoxGeometry();
const plant = new THREE.MeshLambertMaterial();
const field = new THREE.InstancedMesh(grass, plant, 5);
const nextField = new THREE.InstancedMesh(grass, plant, 3);
const road = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshToonMaterial());
road.geometry.setDrawRange(1, 3);
for (const mesh of [field, nextField, road]) {
  mesh.name = TILE_NAME;
  mesh.visible = false;
  stage.add(mesh);
}
const hidden = new THREE.Mesh();
hidden.visible = false;
const landmark = new THREE.Mesh();
landmark.geometry.setAttribute('card', new THREE.Float32BufferAttribute([1], 1));
stage.add(hidden, landmark);
const restore = prepareStagePipelines(stage);
assert.equal(field.visible, true);
assert.equal(field.frustumCulled, false);
assert.equal(field.count, 0);
assert.equal(nextField.visible, false);
assert.equal(grass.drawRange.count, Infinity);
assert.equal(road.geometry.drawRange.count, 0);
assert.equal(landmark.frustumCulled, false);
assert.equal(hidden.visible, false);
restore();
assert.equal(field.count, 5);
assert.equal(field.visible, false);
assert.equal(field.frustumCulled, true);
assert.deepEqual(road.geometry.drawRange, { start: 1, count: 3 });
assert.equal(landmark.frustumCulled, true);

// Prefer an existing visible batch even when it comes later in the stage.
nextField.visible = true;
const finish = prepareStagePipelines(stage);
assert.equal(field.visible, false);
assert.equal(nextField.frustumCulled, false);
assert.equal(nextField.count, 3);
finish();
assert.equal(nextField.visible, true);
assert.equal(nextField.frustumCulled, true);
console.log('Stage pipeline preparation and restoration passed.');
