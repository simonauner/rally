import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Group, InstancedMesh, Mesh } from 'three/webgpu';
import { StageProfile } from '../src/render/stageProfile';

const profile = new StageProfile();
const root = new Group();
const geometry = new BufferGeometry();
geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
geometry.setIndex([0, 1, 2]);
root.add(new Mesh(geometry));
profile.start(root);
profile.lap('empty', root);
assert.equal(profile.parts.empty.bytes, 0);

// The ring shares attributes across tiles and is added to the main group after its own measurements.
const ring = new Group();
ring.add(new Mesh(geometry), new Mesh(geometry));
profile.lap('ground', ring);
assert.equal(profile.parts.ground.bytes, 9 * 4 + 3 * 2);
ring.add(new InstancedMesh(geometry, undefined, 2));
profile.lap('trees', ring);
ring.add(new InstancedMesh(geometry, undefined, 3));
profile.lap('trees', ring);
assert.equal(profile.parts.trees.bytes, 5 * 16 * 4);
root.add(ring);
profile.lap('revisit', root);
assert.equal(profile.parts.revisit.bytes, 0);
