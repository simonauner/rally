import assert from 'node:assert/strict';
import { ContactShade } from '../src/render/contactShade';

const map = new ContactShade();
assert.equal(map.bake(), undefined);
// Across a corner of four tiles, including negative world coordinates.
map.add(-12, 0, 0.9, 0.7);
map.add(-12, 0, 0.65, 0.4);
map.add(48, 36, 0.7, 0.6);
const baked = map.bake()!;
const center = baked.at(-12, 0);
assert.ok(center > 0.65 && center <= 0.71);
for (const x of [-12.01, -11.99]) for (const z of [-0.01, 0.01]) {
  assert.equal(baked.at(x, z), center);
}
assert.ok(baked.at(-12.4, 0) < center && baked.at(-12.4, 0) > 0);
assert.equal(baked.at(-13, 0), 0);
assert.equal(baked.at(12, 12), 0);
assert.equal(baked.at(600, -600), 0);
assert.ok(baked.at(48, 36) > 0.5);
assert.ok(baked.atlas.image.width <= 4096);
