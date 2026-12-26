import assert from 'node:assert/strict';
import { BodyNoise, type Knock, renderKnock, renderSnow } from '../src/bodySound';
import { rng } from '../src/physics/rng';
import { FlatWorld } from '../src/physics/specs';
import { DT, makeCar } from './sim';

/** Three seconds on the springs, the front left wheel's length changing by `travel` m over `seconds`, a second in. */
function run(travel: number, seconds: number, contact = true, times = 1) {
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  const noise = new BodyNoise();
  const hits: (Knock & { t: number })[] = [];
  for (let i = 0; i < 3 / DT; i++) {
    const t = i * DT - 1;
    // The wheel is pushed in and comes back, `times` times.
    const phase = Math.max(0, Math.min(times, t / seconds));
    car.wheels.forEach((w, k) => Object.assign(w, { contact, length: 0.13 - (k ? 0 : (travel * (1 - Math.cos(2 * Math.PI * phase))) / 2) }));
    const hit = noise.step(car, DT);
    if (hit) hits.push({ ...hit, t });
  }
  return hits;
}

// Quiet on a smooth road, in the air and over what is too small or too slow to feel.
assert.deepEqual(run(0, 1), []);
assert.deepEqual(run(0.03, 0.1, false), []);
assert.deepEqual(run(0.002, 0.1), []);
assert.deepEqual(run(0.01, 1), []);
// A bump knocks as the wheel is pushed in, on its side, and harder the bigger it is.
const small = run(0.01, 0.1);
const big = run(0.02, 0.1);
assert.ok(small[0]!.t > 0 && small[0]!.t < 0.06, String(small[0]!.t));
assert.ok(small[0]!.pan < 0 && big[0]!.strength > small[0]!.strength);
// A row of equal bumps is not a drum roll.
const row = run(0.01, 0.1, true, 10).length;
assert.ok(row >= 1 && row <= 5, String(row));
// The car heaving slowly on its springs is no bump.
assert.deepEqual(run(0.12, 2), []);

for (const rate of [44100, 48000]) {
  const snow = new Float32Array(rate * 2);
  renderSnow(snow, rate, rng(17));
  assert.ok(Math.abs(Math.sqrt(snow.reduce((s, v) => s + v * v, 0) / snow.length) - 0.1) < 1e-4);
  assert.ok(snow.every((v) => Math.abs(v) < 1.5));
  const out = new Float32Array(Math.ceil(rate * 0.46));
  renderKnock(out, rate, rng(17));
  const loudest = out.reduce((m, v, i) => (Math.abs(v) > Math.abs(out[m]!) ? i : m), 0);
  assert.ok(Math.abs(Math.abs(out[loudest]!) - 1) < 1e-6);
  assert.ok(out[0] === 0 && out[out.length - 1] === 0);
  assert.ok(loudest / rate < 0.1);
}
console.log('test ok');
