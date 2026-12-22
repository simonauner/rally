import assert from 'node:assert/strict';
import { rolling, squeal } from '../src/asphaltSound';

const wheel = { surface: 'asphalt' as const, contact: true, fz: 3000, kappa: 0, tanAlpha: 0 };
const at = (patch: Partial<Parameters<typeof squeal>[0]>, speed = 20, load = 1, wet = false) => squeal({ ...wheel, ...patch }, speed, load, 'tarmac', wet);

// Silent while the tyre grips: rolling, pulling hard and an ordinary corner.
for (const grip of [{}, { kappa: 0.05 }, { kappa: -0.05 }, { tanAlpha: 0.08 }]) assert.equal(at(grip).level, 0);
// Sounds in a slide, in wheelspin and with the wheels locked, and more the further the tyre slides.
for (const slide of [{ tanAlpha: 0.4 }, { tanAlpha: -0.4 }, { kappa: 0.4 }, { kappa: -1 }]) assert.ok(at(slide).level > 0.9);
assert.ok(at({ kappa: 0.11 }).level > 0.2 && at({ kappa: 0.11 }).level < at({ kappa: 0.15 }).level);
// Wheelspin from a standing start, but not a car standing still.
assert.ok(at({ kappa: 1 }, 0).level > 0.9);
assert.equal(at({ tanAlpha: 0.5 }, 0).level, 0);
// Only on asphalt, on the ground and with a load on the wheel.
assert.equal(at({ kappa: 1, contact: false }).level, 0);
assert.equal(at({ kappa: 1 }, 20, 0).level, 0);
for (const surface of ['gravel', 'mud', 'snow', 'snowbank', 'water'] as const) assert.equal(at({ surface, kappa: 1 }).level, 0);

assert.ok(at({ kappa: 0.4 }).hz > at({ tanAlpha: 0.4 }).hz * 1.3);
assert.ok(at({ tanAlpha: 0.4 }, 20, 1.5).hz < at({ tanAlpha: 0.4 }, 20, 0.7).hz);
assert.ok(at({ tanAlpha: 0.4 }, 20, 1.5).level > at({ tanAlpha: 0.4 }, 20, 0.7).level);
assert.ok(at({ tanAlpha: 1.5 }).rough > at({ tanAlpha: 0.3 }).rough);
assert.ok(at({ tanAlpha: 0.4 }, 20, 1, true).level < at({ tanAlpha: 0.4 }).level / 2);

assert.equal(rolling(0), 0);
assert.ok(rolling(25) > rolling(10));
