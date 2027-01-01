import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { evictions, groundCache, groundKey, packLandscape, restoreLandscape } from '../src/render/groundCache';
import type { StageDef } from '../src/physics/stage';

const def: StageDef = { name: 'Grinsbol', version: '1.9.0', recordsSince: '1.8.0', points: [] };
const key = groundKey(def);
const day = 86_400_000;
const now = 100 * day;
const entry = (key: string, age = 0, mb = 50) => ({ key, bytes: mb * 1024 * 1024, count: 1, used: now - age });
const stale = [
  { ...def, name: 'Removed' },
  { ...def, version: '1.8.9' },
  { ...def, winter: true },
].map((d) => entry(groundKey(d)));
assert.deepEqual(evictions([...stale, entry(key)], new Set([key]), now), stale.map((e) => e.key));
assert.deepEqual(evictions([entry(key)], new Set([groundKey({ ...def, name: 'Renamed' })]), now), [key]);
assert.deepEqual(evictions([entry(key, 14 * day)], new Set([key]), now), [key]);
assert.deepEqual(evictions([entry(key, 14 * day - 1)], new Set([key]), now), []);
const current = new Set(['A', 'B', 'C']);
const entries = [entry('A', day), entry('B', 3 * day), entry('C', 0, 100)];
assert.deepEqual(evictions(entries, current, now), []);
assert.deepEqual(evictions(entries, current, now, 1), ['B']);
assert.deepEqual(evictions(entries, current, now, 100 * 1024 * 1024), ['A', 'B']);

// Node has no IndexedDB. A blocked or unavailable store must not prevent a normal build.
const cache = groundCache([def]);
assert.equal(await cache.read(def), undefined);
await cache.write(def, { ground: [] });

// Structured cloning is the boundary between the scene and IndexedDB.
function triangle(lake: boolean) {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]), 3));
  if (!lake) geo.setAttribute('fieldWeight', new BufferAttribute(new Float32Array([0, 0.5, 1]), 1));
  geo.setIndex([0, 2, 1]);
  geo.computeVertexNormals();
  if (!lake) geo.setAttribute('color', new BufferAttribute(new Float32Array(9), 3));
  geo.setAttribute(lake ? 'treeline' : 'wet', new BufferAttribute(new Float32Array([0.1, 0.2, 0.3]), 1));
  return geo;
}
const ring = {
  far: true,
  positions: new Float64Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]),
  colors: new Float32Array(12),
  field: new Float32Array([1, 0, 0.5, 0]),
  idx: new Uint32Array([0, 2, 1, 1, 2, 3]),
  index: new Int32Array([0, 1, 2, 3]),
  trees: [new Float64Array([0.123456789, 0, 1, 2, 3, 0xabcdef, 1])],
};
const lake = triangle(true);
const { bytes, tiles, scenery } = structuredClone(packLandscape({ ground: [triangle(false)], lakes: [lake], ring }));
// Ground and lake triangles, the grid and the seven values per tree.
assert.equal(bytes, 126 + 12 + 90 + 96 + 48 + 16 + 24 + 16 + 56);
const restored = restoreLandscape(tiles, scenery, true)!;
assert.deepEqual(restored.ring, ring);
assert.deepEqual(restored.ground[0]!.getAttribute('fieldWeight').array, new Float32Array([0, 0.5, 1]));
assert.equal(restoreLandscape(tiles, { ...scenery, ring: { ...ring, field: new Float32Array(1) } }, true), undefined);
assert.deepEqual(restored.lakes![0].getAttribute('treeline').array, lake.getAttribute('treeline').array);
assert.equal(restoreLandscape(tiles, scenery, false), undefined);
assert.equal(restoreLandscape(tiles, undefined, true)?.ring, undefined);
scenery.ring.trees[0] = new Float64Array(6);
assert.equal(restoreLandscape(tiles, scenery, true), undefined);
