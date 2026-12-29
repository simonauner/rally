import assert from 'node:assert/strict';
import { renderLimiter } from '../src/limiterSound';
import { renderBrennerFlutter } from '../src/brennerFlutter';
import { EXHAUST_RATE } from '../src/exhaustSynthesis';
import { corbeauBangGain, renderCorbeauBangs } from '../src/corbeauExhaust';

const ms = EXHAUST_RATE / 1000;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function check(x: Float32Array) {
  assert.ok(x.every(v => Number.isFinite(v) && Math.abs(v) < 1));
  assert.equal(Math.abs(x[0]!), 0);
  assert.equal(Math.abs(x.at(-1)!), 0);
}

const bangs = renderCorbeauBangs();
assert.deepEqual(bangs, renderCorbeauBangs());
const slot = 240 * ms;
assert.equal(bangs.length, 8 * slot);
for (let i = 0; i < 8; i++) {
  const hit = bangs.subarray(i * slot, (i + 1) * slot);
  check(hit);
  // A sharp front and a noisy wash still audible after 40 ms, fading within the slot.
  const attack = rms(hit.subarray(0, 30 * ms));
  const edge = hit.map((v, k) => v - (hit[k - 1] ?? 0));
  assert.ok(attack > 0.23 && attack < 0.5);
  assert.ok(rms(edge.subarray(40 * ms, 75 * ms)) > 0.045);
  assert.ok(rms(hit.subarray(180 * ms)) < attack / 4);
  assert.ok(rms(hit.subarray(235 * ms)) < 0.012);
  if (i) assert.notDeepEqual(hit, bangs.subarray((i - 1) * slot, i * slot));
}

// At the scripted shift pressure, keep the first 75 ms close to the quieter lift reports.
const reportLevel = (i: number, size: number) =>
  rms(bangs.subarray(i * slot, i * slot + 75 * ms)) * corbeauBangGain(i < 3, size);
const target = (reportLevel(7, 0.34) + reportLevel(6, 0.275)) / 2;
for (let i = 0; i < 3; i++) {
  const deltaDb = 20 * Math.log10(reportLevel(i, 0.5) / target);
  assert.ok(Math.abs(deltaDb) < 2, `shift ${i} differs from overrun by ${deltaDb} dB`);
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
