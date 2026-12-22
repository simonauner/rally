import assert from 'node:assert/strict';
import { GravelWheel, gravelMix, gravelSlip, type Stone } from '../src/gravelSound';
import { rng } from '../src/physics/rng';

const wheel = { surface: 'gravel' as const, contact: true, fz: 3000, omega: 0, kappa: 0, tanAlpha: 0 };
function run(speed: number, patch: Partial<Parameters<GravelWheel['step']>[0]> = {}, left = true, load = 1, fps = 60) {
  const gen = new GravelWheel(rng(6843));
  const hits: Stone[] = [];
  const w = { ...wheel, omega: speed / 0.3, ...patch };
  for (let frame = 0; frame < 60 * fps; frame++) {
    for (let i = 0; i < 240 / fps; i++) {
      const hit = gen.step(w, speed, 0.3, load, left, true, 1 / 240);
      if (hit) hits.push(hit);
    }
  }
  return hits;
}

assert.equal(run(0).length, 0);
assert.equal(run(30, { contact: false }).length, 0);
assert.equal(run(30, {}, true, 0).length, 0);
for (const surface of ['asphalt', 'snow', 'snowbank', 'mud', 'water'] as const) {
  assert.equal(run(30, { surface, kappa: 1 }).length, 0);
}
assert.equal(gravelSlip({ ...wheel, omega: -10 }, 3, 0.3), 0);
const cruise = run(20);
assert.ok(cruise.length > 80 && cruise.length < 165);
assert.ok(run(30).length > cruise.length);
assert.ok(run(0, { omega: 40 }).length > cruise.length);
assert.ok(run(20, { tanAlpha: 0.5 }).length > cruise.length);
assert.ok(run(20, {}, true, 0.25).length < cruise.length);
assert.ok(cruise.every(h => h.pan < 0 && h.delay >= 0.01 && h.delay <= 0.06));
assert.ok(run(20, {}, false).every(h => h.pan > 0));
assert.equal(new Set(cruise.map(h => h.kind)).size, 4);
const plate = cruise.filter(h => h.kind === 3);
assert.ok(plate.length > 0 && plate.length < cruise.length * 0.1);
assert.deepEqual(run(20, {}, true, 1, 30), run(20, {}, true, 1, 120));

assert.equal(gravelMix(30, 1, 0), 0.5);
assert.equal(gravelMix(30, 0, 0), 1);
assert.equal(gravelMix(30, 1, 0.45), 1);
assert.equal(gravelMix(0, 1, 0), 1);
assert.equal(gravelMix(30, 0.5, 0), 0.75);
