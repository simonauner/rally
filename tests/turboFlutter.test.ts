import assert from 'node:assert/strict';
import { CARS } from '../src/physics/params';
import { applyUpgrades } from '../src/career/career';
import { FLUTTER, FlutterRelease, flutterAtBoost, flutterOverExhaust, flutterPulses } from '../src/turboFlutter';

const valve = new FlutterRelease();
const tick = (pedal: number, boost: number, shift = false, als = false) => valve.update(pedal, boost, shift, als);
assert.equal(tick(0, 1), 0);
assert.equal(tick(1, 0.29), 0);
assert.equal(tick(0, 0.24), 0);
assert.equal(tick(1, 0.92), 0);
assert.equal(tick(1, 0.79, true), 0.92);
assert.equal(tick(0, 0.65, true), 0);
assert.equal(tick(0, 0.41), 0);
tick(0.55, 0.49);
assert.equal(tick(0.55, 0.4, true), 0.49);
assert.equal(tick(0.55, 0.36, true), 0);
assert.equal(tick(1, 0.7), 0);
assert.equal(tick(0.45, 0.64), 0);
assert.equal(tick(0, 0.57), 0.64);
tick(1, 1);
assert.equal(tick(0, 0.9, false, true), 0);
assert.equal(tick(0, 0.9), 0);
tick(1, 1);
valve.reset();
assert.equal(tick(0, 1), 0);
assert.equal(flutterPulses(0.5, true).length, 1);
assert.equal(flutterPulses(1, true).length, 2);
assert.equal(flutterPulses(0.4, false).length, 3);
const pulses = flutterPulses(1, false);
assert.equal(pulses.length, 6);
assert.equal(pulses[0]!.at, 0);
for (let i = 1; i < pulses.length; i++) {
  const pulse = pulses[i]!;
  const previous = pulses[i - 1]!;
  const interval = pulse.at - previous.at;
  assert.ok(interval >= 0.085 && interval <= 0.106);
  assert.ok(pulse.level < previous.level);
}

const cars = CARS.map((m) => m.make());
assert.deepEqual(Object.keys(FLUTTER).sort(), cars.filter((c) => c.engine.turbo).map((c) => c.name).sort());
for (const car of cars) {
  const turbo = car.engine.turbo;
  if (!turbo) continue;
  const profile = FLUTTER[car.name]!;
  assert.equal(profile.bar, turbo.bar);
  assert.equal(flutterAtBoost(profile, turbo.bar, false), profile);
  const series = flutterPulses(1, false, profile);
  assert.equal(series.length, profile.pulses);
  assert.ok(series.every((p, i) => p.hz > 1000 && p.hz < 4000 && (!i || p.at - series[i - 1]!.at > 0.055)));
  assert.ok(series.at(-1)!.at < 0.9);
}
for (const [name, part] of [['Kvarn 240 Turbo', 'wastegate'], ['Hoshi 2.0 4WD', 'boost']] as const) {
  const car = cars.find((c) => c.name === name)!;
  const tuned = applyUpgrades(car, { [part]: 1 });
  const base = FLUTTER[name]!;
  const changed = flutterAtBoost(base, tuned.engine.turbo!.bar, false);
  assert.ok(changed.level > base.level && changed.pitch < base.pitch && changed.spacing > base.spacing);
}
for (const name of ['Sora 2.0 Turbo', 'Sora II 2.0 Rally']) {
  const base = FLUTTER[name]!;
  assert.equal(flutterAtBoost(base, 1.5, true), base);
  assert.deepEqual([base.pitch, base.spacing, base.pulses, base.air, base.tone, base.level], [1, 1, 6, 0.38, 0.68, 1]);
}

// Louder only where a free exhaust drowns it.
assert.equal(flutterOverExhaust(6500, 0), 1);
assert.equal(flutterOverExhaust(2500, 1), 1);
assert.ok(flutterOverExhaust(6500, 1) > 2 && flutterOverExhaust(6500, 1) > flutterOverExhaust(3500, 1));
