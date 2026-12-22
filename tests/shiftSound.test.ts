import { applyUpgrades } from '../src/career/career';
import assert from 'node:assert/strict';
import { forwardShift, renderShift, shiftProfile } from '../src/shiftSound';
import { CARS } from '../src/physics/params';
import { rng } from '../src/physics/rng';

// The shifts are made of noise, and about one run in twenty fell just outside the limits below by chance.
Math.random = rng(1);

const sequence = [0, 1, 1, 2, 2, 3, 2, 2, 0, -1, 0, 1];
assert.equal(sequence.filter((gear, i) => forwardShift(sequence[i - 1] ?? 0, gear)).length, 3);
const name = 'Sora 2.0 Turbo';
const stock = shiftProfile({ name });
const race = shiftProfile({ name, fitted: ['gearbox'] });
const dog = shiftProfile({ name, fitted: ['gearbox', 'dogbox'] });
assert.ok(stock.level < race.level && race.level < dog.level);
assert.deepEqual(shiftProfile(CARS.find((m) => m.livery)!.make()), dog);
const kaze = CARS.map((m) => m.make()).find((p) => p.name === 'Kaze 1.8 R')!;
const upgraded = applyUpgrades(kaze, { sequential: 1 });
const sequential = shiftProfile(upgraded);
assert.equal(shiftProfile(kaze).hard, false);
assert.equal(sequential.hard, true);
assert.ok(sequential.cut < stock.cut / 2);
assert.ok(upgraded.gearbox.shiftTime * sequential.engage < (kaze.gearbox.shiftTime * stock.engage + 0.046) / 3);
for (const profile of [stock, race, dog, sequential]) {
  for (const rate of [44100, 48000]) {
    for (const down of [true, false]) {
      const out = new Float32Array(Math.ceil(rate * 0.12));
      renderShift(out, rate, profile, down ? 0 : 1, down);
      assert.ok(out.every((x) => Math.abs(x) < 1));
      assert.ok(out.some((x) => Math.abs(x) > 0.1 * profile.level));
      // A synchronised shift eases in. A sequential strike must be audible immediately.
      const onset = out.slice(0, Math.floor(rate * 0.006));
      const rms = Math.sqrt(onset.reduce((sum, x) => sum + x * x, 0) / onset.length);
      if (profile === stock) {
        const energy = (start: number, end: number) => {
          const samples = out.slice(rate * start, rate * end);
          return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
        };
        // Two separate contacts with an audible gap between them.
        const gap = energy(0.029, 0.038);
        assert.ok(energy(0.005, 0.014) > 2 * gap);
        assert.ok(energy(0.051, 0.063) > 3 * gap);
      }
      if (profile === sequential) {
        assert.ok(rms > 0.1);
        // The housing must still carry energy after the initial impact.
        const body = out.slice(rate * 0.024, rate * 0.044);
        assert.ok(Math.sqrt(body.reduce((sum, x) => sum + x * x, 0) / body.length) > 0.18);
      }
      assert.ok(out[0] === 0 && out[out.length - 1] === 0);
      assert.ok(out.slice(-rate / 100).every((x) => Math.abs(x) < 0.02));
    }
  }
}
