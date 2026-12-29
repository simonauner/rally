import assert from 'node:assert/strict';
import { applyUpgrades, upgradesFor } from '../src/career/career';
import { ExhaustPops, popsPerCut } from '../src/exhaustPops';
import { CARS, type CarParams } from '../src/physics/params';

const cars = CARS.map((m) => m.make());
const build = (name: string, ...ids: string[]) => {
  for (const id of ids) assert.ok(upgradesFor(name).some((u) => u.id === id), `${name}: ${id}`);
  return applyUpgrades(cars.find((c) => c.name === name)!, Object.fromEntries(ids.map((id) => [id, 1])));
};
const SORA = 'Sora 2.0 Turbo';

/** Pops, bangs and flames per lift: 1 s on the throttle and 1 s off it, at 60 frames a second. The boost dies as in the physics. */
function perLift(car: CarParams, rpm = 5500, lifts = 4000) {
  const exhaust = new ExhaustPops();
  const n = { pop: 0, bang: 0, flame: 0 };
  let boost = 0;
  for (let i = 0; i < lifts * 120; i++) {
    const thr = i % 120 < 60 ? 1 : 0;
    boost = car.engine.turbo ? (thr ? 1 : Math.max(car.engine.turbo.antilag, boost * 0.9)) : 0;
    const burst = exhaust.update(car, rpm, thr, boost, false, i / 60);
    if (!burst) continue;
    n[burst.kind]++;
    if (burst.flame) n.flame++;
  }
  return { pop: n.pop / lifts, bang: n.bang / lifts, flame: n.flame / lifts };
}

// Factory exhausts are silent, and so is a free one at low revs.
for (const car of cars) if (!car.exhaust) assert.deepEqual(perLift(car, 5500, 50), { pop: 0, bang: 0, flame: 0 });
assert.equal(perLift(build(SORA, 'sportexhaust2'), 3000, 50).pop, 0);

// A sports system pops now and then without a flame, in both classes.
for (const car of [build('Ljung 1600 S', 'exhaust'), build('Kvarn 240 GL', 'exhaust'), build(SORA, 'sportexhaust2')]) assert.deepEqual(popsPerCut(car), { pops: 0.5, flame: 0 });

// Flames: rare without a turbo, more with one, more still with a venting valve on an engine that meters its air.
const na = perLift(build('Kaze 1.8 R', 'exhaust2', 'racecat2'));
const turbo = perLift(build(SORA, 'exhaust2', 'racecat2'));
const vented = perLift(build(SORA, 'exhaust2', 'racecat2', 'bov'));
const near = (value: number, want: number, off: number) => assert.ok(Math.abs(value - want) < off, `${value}, not ${want}`);
near(na.flame, 0.05, 0.02);
near(turbo.flame, 0.15, 0.03);
near(vented.flame, 0.25, 0.04);
near(turbo.pop, 1.5, 0.15);
assert.ok(vented.pop > turbo.pop + 0.6);
const hoshi = 'Hoshi 2.0 4WD';
assert.deepEqual(popsPerCut(build(hoshi, 'exhaust2', 'bov')), popsPerCut(build(hoshi, 'exhaust2')));
assert.ok(popsPerCut(build('Ljung 1600 S', 'raceexhaust')).pops > popsPerCut(build('Corbeau 5 1.6 GTi', 'raceexhaust')).pops);

// Every works car but the Brenner bangs and flames as with the anti-lag part, and keeps its boost as it was.
const part = perLift(build(SORA, 'antilag'));
assert.ok(part.bang > 3 && part.pop === 0);
const works = cars.filter((c) => c.exhaust);
// The works hatchback winds down on a long lift. The following shift
// must still have a full attack even if the driver stayed off the pedal.
const corbeau = works.find(c => c.name === 'Corbeau 6 2.0 Rally')!;
const lift = new ExhaustPops();
lift.update(corbeau, 5600, 1, 1, false, 0);
const reports = [];
for (let i = 1; i <= 120; i++) {
  const hit = lift.update(corbeau, 5500, 0, 0.8, false, i / 60);
  if (hit) reports.push(hit);
}
assert.ok(reports[0]!.size >= 0.32);
assert.ok(reports.filter(hit => hit.at > 1).every(hit => hit.size < 0.1));
lift.update(corbeau, 5000, 0, 0.8, true, 2.1);
assert.ok(lift.update(corbeau, 4900, 0, 0.8, false, 2.14)!.size >= 0.32);
assert.equal(works.length, 7);
for (const car of works) {
  assert.equal(car.engine.turbo!.antilag, 0);
  const n = perLift(car, 5500, 1500);
  if (car.name.startsWith('Brenner')) assert.ok(n.bang === 0 && n.pop > 0 && n.flame > 0);
  else assert.ok(n.pop === 0 && Math.abs(n.bang / part.bang - 1) < 0.25 && n.flame > 0.3, `${car.name}: ${JSON.stringify(n)}`);
  // Quiet when idling on the start line.
  assert.equal(perLift(car, 1000, 50).bang, 0);
}
