import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { bareCrown, CROWN_STRETCHES, forestPlant, leafyCrown, pine, spruce, treeGeometry } from '../src/render/trees';
import { CARD } from '../src/render/foliage';
import { TILE_NAME, tileCuller } from '../src/render/tiles';

// Reuse the original triangle budget when splitting leaf groups over forks.
const crowns = CROWN_STRETCHES.map((stretch, i) => {
  const tree = treeGeometry(leafyCrown(stretch));
  assert.ok(tree.index!.count / 3 <= [194, 286, 418][i]!, 'leafy crown exceeds its triangle budget');
  return tree;
});

const models = [
  ...crowns,
  ...[false, true].flatMap((winter) => [spruce(true, winter), spruce(true, winter, true), pine(true, winter), pine(false, winter)]),
  ...[false, true].flatMap(winter => [pine(true, winter, !winter, true), spruce(true, winter, true, !winter)]),
  ...[false, true].map((fine) => treeGeometry(bareCrown(fine))),
];

// The lower live branches must survive winter and the simpler model.
for (const winter of [false, true]) for (const fine of [false, true]) {
  const base = (young: boolean) => {
    const tree = pine(fine, winter, !winter, young);
    const pos = tree.getAttribute('position');
    const card = tree.getAttribute('card');
    let lowest = Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (card.getX(i) !== CARD) continue;
      assert.ok(Math.hypot(pos.getX(i), pos.getZ(i)) <= 2.2, 'pine exceeds its roadside clearance');
      lowest = Math.min(lowest, pos.getY(i));
    }
    assert.ok(tree.index!.count / 3 <= (fine ? 358 : 84));
    return lowest;
  };
  assert.ok(base(true) + 1.5 < base(false));
}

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

// A close patch keeps the extra shoots until the last corner leaves the
// near band. The far limit hides the tile before the rest of the forest.
for (const kind of [0, 1, 2]) {
  const full = forestPlant(kind);
  const mesh = new THREE.InstancedMesh(full, new THREE.MeshBasicMaterial(), 1);
  mesh.name = TILE_NAME;
  mesh.userData.groundDetail = true;
  mesh.userData.detailRange = 62;
  mesh.computeBoundingSphere();
  const cull = tileCuller(mesh);
  const move = (x: number) => cull(new THREE.Vector3(x, 0, 0), 520);
  move(25);
  assert.equal(mesh.geometry, full);
  move(35);
  const sparse = mesh.geometry;
  assert.ok(sparse.index!.count < full.index!.count);
  assert.ok(sparse.index!.array.every(i => i < full.attributes.position!.count));
  move(25);
  assert.equal(mesh.geometry, sparse);
  move(68);
  assert.equal(mesh.visible, false);
  move(16);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.geometry, full);
}
