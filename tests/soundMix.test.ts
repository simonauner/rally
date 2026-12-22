import assert from 'node:assert/strict';
import { ceiling, CEILING_IN, KNOCK_DUCK, knockOverEngine } from '../src/soundMix';

// Untouched while there is room, then never past full scale, never folding back, the same both ways.
assert.equal(ceiling(0), 0);
assert.equal(ceiling(0.7), 0.7);
let last = -1;
for (let x = -CEILING_IN; x <= CEILING_IN; x += 0.01) {
  const y = ceiling(x);
  assert.ok(y >= last && Math.abs(y) < 0.981 && Math.abs(y) <= Math.abs(x) + 1e-12);
  assert.ok(Math.abs(y + ceiling(-x)) < 1e-12);
  last = y;
}
// No step where the bend begins.
assert.ok(Math.abs(ceiling(0.701) - 0.701) < 1e-4);

assert.equal(knockOverEngine(0, 1), 1);
assert.ok(knockOverEngine(1, 1) > knockOverEngine(1, 0) && knockOverEngine(1, 1) <= 2.2 + 1e-9);
assert.ok(KNOCK_DUCK.bump === 1 && KNOCK_DUCK.stop < 1 && KNOCK_DUCK.landing < 1);
console.log('test ok');
