import assert from 'node:assert/strict';
import { applyUpgrades, isWorks, upgradesFor } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { shiftProfiles } from '../src/shiftSound';
import { colourEngine, upgradeSound, UpgradeSoundCache } from '../src/upgradeSound';

const band: [number, number, number] = [1, 2, 3];
const base = {
  harmonic: (k: number) => k,
  intakeHz: band, intake: band, rasp: band,
  cam: { rpm: 5400, harmonic: (k: number) => k * 2 },
  free: { harmonic: (k: number) => k * 3, wild: { harmonic: (k: number) => k * 4 }, intake: band, rasp: band },
};
function build(name: string, ...ids: string[]) {
  const car = CARS.map(c => c.make()).find(p => p.name === name)!;
  for (const id of ids) assert.ok(upgradesFor(name).some(u => u.id === id));
  return applyUpgrades(car, Object.fromEntries(ids.map(id => [id, 1])));
}
const cache = new UpgradeSoundCache();
for (const model of CARS) {
  const p = model.make();
  assert.equal(colourEngine(base, upgradeSound(p)), base);
  const all: Record<string, number> = {};
  for (const u of upgradesFor(p.name)) {
    all[u.id] = 1;
    for (let level = 1; level <= (u.settings?.length ?? 1); level++) {
      const q = applyUpgrades(p, { [u.id]: level });
      const v = cache.get(q);
      assert.equal(cache.get(q), v);
      assert.deepEqual(v, upgradeSound(structuredClone(q)));
      if (isWorks(p.name)) assert.equal(v.box, shiftProfiles.dogbox);
      const tuned = colourEngine(base, v);
      for (const sound of [tuned, tuned.cam, tuned.free, tuned.free.wild]) {
        for (let k = 1; k <= 40; k++) assert.ok(Number.isFinite(sound.harmonic(k)));
      }
    }
  }
  const voice = cache.get(applyUpgrades(p, all));
  for (const value of [voice.intake, voice.frequency, voice.rasp, voice.low, voice.upper, voice.uneven]) {
    assert.ok(value > 0 && value < 2);
  }
}

const gl = 'Kvarn 240 GL';
const cat = build(gl, 'racecat');
const header = build(gl, 'headers1');
assert.equal(cat.exhaust?.loud, header.exhaust?.loud);
const a = cache.get(cat);
const b = cache.get(header);
assert.notEqual(a.rasp, b.rasp);
assert.notEqual(a.upper, b.upper);
assert.deepEqual(cache.get(cat), a);
assert.equal(colourEngine(base, upgradeSound(build(gl, 'exhaust', 'racecat', 'headers1'))), base);
assert.equal(colourEngine(base, upgradeSound(build('Kvarn 240 Turbo', 'exhaust', 'racecat'))), base);
const kaze = build('Kaze 1.8 R', 'throttles', 'intake', 'headers2', 'sequential');
const v = upgradeSound(kaze);
assert.equal(v.box, shiftProfiles.sequential);
const tuned = colourEngine(base, v);
assert.equal(tuned.cam.rpm, 5400);
assert.ok(tuned.intake[0] > base.intake[0]);
assert.ok(tuned.free.intake[0] > base.free.intake[0]);
assert.equal(tuned.free.wild.harmonic(4), base.free.wild.harmonic(4));
assert.ok(tuned.free.wild.harmonic(8) > base.free.wild.harmonic(8));
assert.equal(base.free.wild.harmonic(8), 32);
assert.deepEqual(base.intake, [1, 2, 3]);
const sora = colourEngine(base, upgradeSound(build('Sora 2.0 Turbo', 'headers')));
assert.ok(sora.harmonic(3) < base.harmonic(3));
assert.equal(sora.harmonic(4), base.harmonic(4));

// The complete Kaze exhaust must reach the calibrated recording on both cams.
const fullKaze = build('Kaze 1.8 R', 'exhaust2', 'racecat2', 'headers2');
assert.equal(fullKaze.exhaust?.loud, 1);
assert.equal(colourEngine(base, upgradeSound(fullKaze)), base);
