import assert from 'node:assert/strict';
import { balance, heard, SOUND_VIEWS, type SoundView } from '../src/soundView';

const parts = ['exhaust', 'front', 'road', 'body', 'crowd', 'crash'] as const;
const near = (a: readonly number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-9, `${a} / ${b}`));

// The near chase camera leaves the sound as it was.
for (const part of parts) {
  const h = heard('bakifrån nära', part, 1, 0);
  assert.equal(h.level, 1);
  assert.equal(h.treble, 0);
  assert.equal(h.cabin, 0);
  near(h.ears, [1, 0, 0, 1]);
}
for (const view of Object.keys(SOUND_VIEWS) as SoundView[])
  for (const part of parts)
    for (let a = 0; a < 2 * Math.PI; a += 0.3) {
      const h = heard(view, part, Math.cos(a), Math.sin(a));
      assert.ok(h.level > 0.3 && h.level < 1.6 && h.treble <= 0);
      assert.ok(h.ears.every((v) => v >= -1e-9 && v <= Math.SQRT2 + 1e-9), `${view} ${part} ${h.ears}`);
    }
// Looking back swaps the sides; from the car's left its nose and tail are left and right, and its sides in the middle.
near(heard('förarvy', 'road', -1, 0).ears, [0, 1, 1, 0]);
near(heard('sidovy (skador)', 'road', 0, -1).ears, [0.5, 0.5, 0.5, 0.5]);
const tail = heard('sidovy (skador)', 'exhaust', 0, -1).ears;
const nose = heard('sidovy (skador)', 'front', 0, -1).ears;
assert.ok(tail[3] > tail[0] && nose[0] > nose[3]);
// The driver hears the body more and the outside a little duller, but the road louder than from behind, and boxier.
assert.ok(heard('förarvy', 'body', 1, 0).level > 1 && heard('förarvy', 'road', 1, 0).treble < 0);
assert.ok(heard('förarvy', 'road', 1, 0).level > 1 && heard('förarvy', 'exhaust', 1, 0).cabin > 0);
assert.ok(heard('motorhuv', 'front', 1, 0).level > heard('motorhuv', 'exhaust', 1, 0).level);

assert.equal(balance(2, 2), 0);
assert.equal(balance(2, 0), -0.5);
assert.equal(balance(0, 1), 0.5);
assert.equal(balance(0, 0), 0);
console.log('test ok');
