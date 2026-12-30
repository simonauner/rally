import assert from 'node:assert/strict';
import { isCareerState } from '../src/account/protocol';
import { carWith, isWorks, levelsOf, newCareer, upgradesFor } from '../src/career/career';
import { afterLeg, type CarDamage, CHAMPIONSHIPS, championshipById, championshipUnlocked, regularChampionshipById, isProgress, legWeather, raceRivals } from '../src/career/championship';
import { CUP_DEFS, cupById, LJUNG } from '../src/career/cupDefs';
import { cupBuilds, cupEntry, finishCup, STOCK_PRIZE } from '../src/career/cups';
import { saveBuild } from '../src/career/garage';
import { heritageLivery, toggleHeritage } from '../src/career/heritage';
import { CARS } from '../src/physics/params';
import { stageByName } from '../src/physics/stage';

const stock = cupById('stock-cup')!;
const ljung = cupById('ljung-cup')!;
const fresh = newCareer();
const whole: CarDamage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 };
const drivers = CARS.map(m => m.make().name);
assert.ok(drivers.includes(LJUNG));
assert.ok(drivers.some(isWorks));
for (const cup of CUP_DEFS) {
  assert.equal(championshipById(cup.id), cup);
  assert.ok(!CHAMPIONSHIPS.includes(cup));
  assert.equal(regularChampionshipById(cup.id), null);
  assert.ok(!championshipUnlocked(fresh, cup, 1));
  for (const stage of cup.legs) assert.ok(stageByName(stage), stage);
  assert.deepEqual(cupBuilds(fresh, cup, LJUNG), []);
}

console.log('Car | stock (factory / modified) | Ljung (factory / modified)');
for (const car of drivers) {
  const factory = carWith(car, []);
  const modified = isWorks(car) ? { ...factory, settings: { centerdiff: 0 } } : carWith(car, [upgradesFor(car).find(u => !u.retired)!.id]);
  const c = { ...fresh, garage: { [car]: factory } };
  const saved = saveBuild(c, car, 'Original');
  assert.ok(saved !== 'unknown');
  const tuned = { ...saved, garage: { [car]: { ...modified, builds: saved.garage[car]!.builds } } };
  const stockStart = cupBuilds(c, stock, car)[0]!;
  assert.equal(stockStart.reason, null, car);
  if (isWorks(car)) assert.equal(stockStart.spec.parts.centerdiff, 3);
  const before = structuredClone(tuned);
  const stockOptions = cupBuilds(tuned, stock, car);
  assert.deepEqual(stockOptions.map(b => b.reason), ['parts', null, null], car);
  assert.equal(cupEntry(tuned, stock, stockOptions[0]!, 'easy', 1, 2), null);
  assert.equal(cupEntry(tuned, stock, stockStart, 'easy', 1, 2), null);
  for (const b of stockOptions.slice(1)) {
    assert.equal(cupEntry(fresh, stock, b, 'easy', 1, 2), null);
    const p = cupEntry(tuned, stock, b, 'easy', 1, 2);
    assert.ok(p && isProgress(p), car);
    assert.deepEqual(p.spec!.parts, levelsOf(car, factory));
    assert.ok(!isProgress({ ...p, spec: stockOptions[0]!.spec }));
    assert.ok(!isProgress({ ...p, spec: undefined }));
    const second = afterLeg(raceRivals(p, 90), 90, whole, false);
    const restored = JSON.parse(JSON.stringify(second));
    assert.ok(isProgress(restored));
    assert.deepEqual(restored.spec, p.spec);
    assert.equal(legWeather(restored), legWeather(second));
    assert.ok(raceRivals(restored, 95).rivals!.every(r => r.times.every(Number.isFinite)));
  }
  for (const state of [c, tuned]) {
    const b = cupBuilds(state, ljung, car)[0]!;
    assert.equal(b.reason, car === LJUNG ? null : 'model');
    const p = cupEntry(state, ljung, b, 'easy', 1, 2);
    assert.equal(!!p, car === LJUNG);
    if (p) assert.ok(isProgress(p) && p.rivals!.every(r => r.car === LJUNG));
  }
  assert.deepEqual(tuned, before);
  console.log(car, '| yes / no |', car === LJUNG ? 'yes / yes' : 'no / no');
}

const c = { ...fresh, garage: { [LJUNG]: carWith(LJUNG, []) } };
for (const cup of CUP_DEFS) {
  const enter = (seed: number) => {
    const p = cupEntry(c, cup, cupBuilds(c, cup, LJUNG)[0]!, 'easy', seed, 10)!;
    return raceRivals(afterLeg(raceRivals(p, 70), 70, whole, false), 75);
  };
  const podium = finishCup(c, enter(1), 2, 145);
  assert.equal(podium.money, c.money);
  assert.equal(podium.specialClaims, undefined);
  const win = finishCup(podium, enter(2), 1, 155);
  assert.ok(isCareerState(win));
  assert.deepEqual(win.cupResults?.[cup.id], { place: 1, best: 145, car: LJUNG });
  assert.equal(finishCup(win, enter(2), 1, 120), win);
  const repeat = finishCup(win, enter(3), 1, 140);
  assert.equal(repeat.cupResults?.[cup.id]?.best, 140);
  assert.equal(repeat.money, c.money + (cup === stock ? STOCK_PRIZE : 0));
  assert.deepEqual(repeat.specialClaims, [cup.id]);
  assert.deepEqual(repeat.wonOn, c.wonOn);
  assert.deepEqual(repeat.history, c.history);
  assert.ok(!isCareerState({ ...repeat, cupResults: { [cup.id]: { place: 0, best: 1, car: LJUNG } } }));
  if (cup === ljung) {
    for (const state of [repeat, { ...repeat, garage: c.garage }]) {
      const decorated = toggleHeritage(state, LJUNG);
      assert.ok(decorated !== 'unknown' && isCareerState(decorated));
      assert.ok(heritageLivery(decorated, LJUNG));
      const plain = toggleHeritage(decorated, LJUNG);
      assert.ok(plain !== 'unknown' && !heritageLivery(plain, LJUNG));
    }
  }
}
console.log('OK: cup eligibility, frozen builds, reload, results, replay and heritage livery');
