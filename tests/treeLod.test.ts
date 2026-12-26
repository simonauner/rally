import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { bareCrown, CROWN_STRETCHES, leafyCrown, pine, spruce, treeGeometry } from '../src/render/trees';
import { TILE_NAME, tileCuller } from '../src/render/tiles';

const models = [
  ...CROWN_STRETCHES.map((stretch) => treeGeometry(leafyCrown(stretch))),
  ...[false, true].flatMap((winter) => [spruce(true, winter), spruce(true, winter, true), pine(true, winter), pine(false, winter)]),
  ...[false, true].map((fine) => treeGeometry(bareCrown(fine))),
];

for (const full of models) {
  const mesh = new THREE.InstancedMesh(full, new THREE.MeshBasicMaterial(), 2);
  mesh.name = TILE_NAME;
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(120, 0, 0));
  mesh.computeBoundingSphere();
  const cull = tileCuller(mesh);
  const move = (x: number) => cull(new THREE.Vector3(x, 0, 0), 520);
  move(-160);
  const reduced = mesh.geometry;
  assert.ok(reduced.index!.count < full.index!.count);
  assert.equal(reduced.index!.count % 3, 0);
  assert.ok(reduced.index!.array.every((i) => i < full.attributes.position!.count));
  for (const [name, attr] of Object.entries(full.attributes)) assert.equal(reduced.attributes[name], attr);
  // No collapse into a line or a point when reconnecting the outer corners.
  const triangle = new THREE.Triangle();
  for (let i = 0; i < reduced.index!.count; i += 3) {
    const p = full.attributes.position!;
    triangle.a.fromBufferAttribute(p, reduced.index!.getX(i));
    triangle.b.fromBufferAttribute(p, reduced.index!.getX(i + 1));
    triangle.c.fromBufferAttribute(p, reduced.index!.getX(i + 2));
    assert.ok(triangle.getArea() > 0);
  }
  move(-97);
  assert.equal(mesh.geometry, reduced);
  move(-70);
  assert.equal(mesh.geometry, full);
  move(-97);
  assert.equal(mesh.geometry, full);
  move(300);
  assert.equal(mesh.geometry, reduced);
  move(130);
  assert.equal(mesh.geometry, full);
}
