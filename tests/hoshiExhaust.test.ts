import assert from 'node:assert/strict';
import { HOSHI_RATE, renderHoshiExhaust } from '../src/hoshiExhaust';

const { bangs, launch, cuts } = renderHoshiExhaust();
const ms = HOSHI_RATE / 1000;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
function check(x: Float32Array) {
  assert.ok(x.every(v => Number.isFinite(v) && Math.abs(v) < 1));
  assert.ok(rms(x) > 0.075 && rms(x) < 0.125);
  assert.equal(Math.abs(x[0]!), 0);
  assert.equal(Math.abs(x.at(-1)!), 0);
}

// A source starts at a slot boundary. Each hit must die away without leaking into the next.
const slot = 240 * ms;
assert.equal(bangs.length, 8 * slot);
for (let i = 0; i < 8; i++) {
  const x = bangs.subarray(i * slot, (i + 1) * slot);
  check(x);
  assert.ok(rms(x.subarray(0, 30 * ms)) > 8 * rms(x.subarray(180 * ms)));
  if (i) assert.notDeepEqual(x, bangs.subarray((i - 1) * slot, i * slot));
}

// The live engine recovers on each attack and stays audible between cuts.
assert.equal(cuts.length, launch.length);
assert.ok(cuts.every(v => v >= -0.55 && v <= 0));
assert.ok(cuts[840 * ms]! < -0.5);
check(launch);
assert.equal(launch.length, 1940 * ms);
const edges = launch.map((v, i) => v - (launch[i - 1] ?? 0));
for (const onset of [36, 335, 800, 1116, 1606, 1868]) {
  const at = onset * ms;
  assert.equal(Math.abs(cuts[at]!), 0);
  assert.ok(rms(edges.subarray(at, at + 12 * ms)) > rms(edges.subarray(at - 12 * ms, at)));
}
