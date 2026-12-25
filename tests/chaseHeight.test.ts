import assert from 'node:assert/strict';
import { ChaseHeight } from '../src/render/chaseHeight';

function climb(fps: number) {
  const height = new ChaseHeight();
  let offset = 0;
  for (let frame = 0; frame < fps / 5; frame++) offset = height.update(1 / fps, 1 / fps);
  return offset;
}

// The same 20 cm rise in 200 ms should look the same on slow and fast displays.
assert.ok(climb(30) < 0);
assert.ok(Math.abs(climb(30) - climb(120)) < 1e-8);
const height = new ChaseHeight();
const bump = height.update(0.04, 1 / 60);
assert.ok(bump < -0.03);
assert.equal(height.update(0, 0), bump);
height.reset();
assert.equal(height.update(0, 1 / 60), 0);

for (const direction of [-1, 1]) {
  height.reset();
  let offset = 0;
  for (let i = 0; i < 120; i++) {
    offset = height.update(direction * 0.1, 1 / 60);
    assert.ok(Math.abs(offset) <= 0.15);
  }
  assert.ok(Math.abs(offset) < 0.001, 'steady slope returns to normal framing');
}
