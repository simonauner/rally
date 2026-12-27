import assert from 'node:assert/strict';
import { renderLimiter } from '../src/limiterSound';
import { renderBrennerFlutter } from '../src/brennerFlutter';
import { EXHAUST_RATE } from '../src/exhaustSynthesis';

const ms = EXHAUST_RATE / 1000;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function check(x: Float32Array) {
  assert.ok(x.every(v => Number.isFinite(v) && Math.abs(v) < 1));
  assert.equal(Math.abs(x[0]!), 0);
  assert.equal(Math.abs(x.at(-1)!), 0);
}

const { launch: sora, cuts: boxerCuts } = renderLimiter('sora');
const { launch: mesa, cuts: inlineCuts } = renderLimiter('mesa');
for (const [x, cuts] of [[sora, boxerCuts], [mesa, inlineCuts]] as const) {
  assert.equal(cuts.length, x.length);
  assert.ok(cuts.every(v => v >= -0.57 && v <= 0));
  assert.ok(cuts.some(v => v < -0.45));
  assert.ok(Math.abs(cuts[0]! - cuts.at(-1)!) < 0.002);
  check(x);
  assert.equal(x.length, 2200 * ms);
  assert.ok(rms(x) > 0.085 && rms(x) < 0.11);
}
// The engine recovers in sync with the exhaust attacks.
function checkOnsets(x: Float32Array, cuts: Float32Array, times: number[]) {
  const edges = x.map((v, i) => v - (x[i - 1] ?? 0));
  for (const t of times) {
    assert.equal(Math.abs(cuts[t * ms]!), 0);
    const before = rms(edges.subarray((t - 15) * ms, t * ms));
    const after = rms(edges.subarray(t * ms, (t + 15) * ms));
    assert.ok(after > 1.5 * before, `missing attack at ${t} ms`);
  }
}
checkOnsets(sora, boxerCuts, [28, 317, 613, 1131, 1523, 1827]);
checkOnsets(mesa, inlineCuts, [20, 338, 884, 1156, 1661, 1935]);

const short = renderBrennerFlutter(true);
const long = renderBrennerFlutter(false);
check(short);
check(long);
assert.equal(short.length, 230 * ms);
assert.equal(long.length, 1080 * ms);
const pulse = (t: number) => long.subarray(t * ms, (t + 35) * ms);
assert.ok(rms(pulse(0)) > 3 * rms(pulse(920)));
assert.equal(rms(pulse(420)), 0);
// The last chirps are lower than the first pair.
function crossings(x: Float32Array) {
  return x.reduce((n, v, i) => n + Number(v > 0 && x[i - 1]! <= 0), 0);
}
assert.ok(crossings(pulse(0)) > 1.5 * crossings(pulse(920)));
