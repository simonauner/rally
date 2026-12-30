import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { buyPaint, fitRims, carWith, isWorks, levelsOf, newCareer, upgradesFor } from '../src/career/career';
import { afterLeg, type CarDamage, CHAMPIONSHIPS, championshipById, championshipUnlocked, regularChampionshipById, isProgress, legWeather, raceRivals } from '../src/career/championship';
import { CUP_DEFS, cupById, cupSpecs, smallRestriction, LJUNG } from '../src/career/cupDefs';
import { CUP_PRIZES } from '../src/career/cupPrizes';
import { cupBuilds, cupEntry, finishCup, factoryEntries, visibleCups } from '../src/career/cups';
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

console.log('Car (factory / modified) |', CUP_DEFS.map(d => d.id).join(' | '));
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
  console.log(car, '|', CUP_DEFS.map(d => [c, tuned].map(state =>
    cupBuilds(state, d, car)[0]!.reason ? '–' : 'Y').join('/')).join(' | '));
  assert.equal(!cupBuilds(c, cupById('works-cup')!, car)[0]!.reason, isWorks(car));
}

const turbo = cupById('turbo-cup')!;
const kvarn = 'Kvarn 240 GL';
const gl = { ...fresh, garage: { [kvarn]: carWith(kvarn, ['turbokit']) } };
const kit = cupBuilds(gl, turbo, kvarn)[0]!;
assert.equal(kit.reason, null);
assert.ok(cupSpecs(kit.spec).turbo && kit.spec.tier > 1);
assert.equal(cupBuilds(gl, turbo, kvarn).at(-1)?.reason, 'turbo');
const converted = cupEntry(gl, turbo, kit, 'easy', 1, 1)!;
assert.ok(isProgress(converted));
assert.equal(converted.spec?.tier, kit.spec.tier);
assert.equal(smallRestriction({ kg: 1000, hp: 130 }), null);
assert.equal(smallRestriction({ kg: 1001, hp: 130 }), 'mass');
assert.equal(smallRestriction({ kg: 1000, hp: 131 }), 'power');
assert.equal(visibleCups(fresh).length, 7);
assert.equal(Object.keys(CUP_PRIZES).length, CUP_DEFS.length);

for (const cup of CUP_DEFS) {
  const models = factoryEntries(cup);
  assert.ok(models.length > 0, cup.id);
  const car = models[0]!;
  const basic = { ...fresh, garage: { [car]: carWith(car, []) } };
  const midnight = cup.id === 'midnight-cup';
  const c: CareerState = midnight
    ? { ...basic, challenge: { id: 'midnight-cup', state: 'accepted', issued: 4, previous: [] } }
    : basic;
  const entry = cupBuilds(c, cup, car)[0]!;
  const enter = (seed: number) => {
    let p = cupEntry(c, cup, entry, 'easy', seed, 10)!;
    assert.ok(p.rivals!.every(r => models.includes(r.car!)));
    for (let i = 0; i < cup.legs.length - 1; i++) {
      assert.ok(isProgress(p));
      p = JSON.parse(JSON.stringify(afterLeg(raceRivals(p, 70), 70, whole, false)));
    }
    assert.ok(isProgress(p));
    return raceRivals(p, 75);
  };
  if (midnight) {
    for (const state of ['expired', 'declined'] as const) {
      const inactive = { ...c, challenge: { ...c.challenge!, state } };
      assert.equal(cupEntry(inactive, cup, entry, 'easy', 1, 1), null);
      assert.equal(finishCup(inactive, enter(1), 1, 100), inactive);
    }
    assert.equal(cupEntry(basic, cup, entry, 'easy', 1, 1), null);
    assert.ok(!visibleCups(c).includes(cup));
  }
  const podium = finishCup(c, enter(1), 2, 145);
  assert.equal(podium.money, c.money);
  assert.equal(podium.specialClaims, undefined);
  const win = finishCup(podium, enter(2), 1, 155);
  assert.ok(isCareerState(win));
  assert.deepEqual(win.cupResults?.[cup.id], { place: 1, best: 145, car });
  assert.equal(finishCup(win, enter(2), 1, 120), win);
  const repeat = finishCup(win, enter(3), 1, 140);
  assert.equal(repeat.cupResults?.[cup.id]?.best, 140);
  const item = CUP_PRIZES[cup.id];
  assert.equal(repeat.money, c.money + (item.kind === 'cash' ? item.cash : 0));
  assert.equal(visibleCups(repeat).includes(cup), true);
  if (midnight) assert.ok(cupEntry({ ...repeat, challenge: undefined }, cup, entry, 'easy', 9, 2));
  if (item.kind === 'paint' || item.kind === 'rims') {
    for (const next of drivers) {
      const repurchased = { ...basic, garage: { [next]: carWith(next, []) } };
      const apply: typeof buyPaint = item.kind === 'paint' ? buyPaint : fitRims;
      assert.equal(apply(repurchased, next, item.color), 'unknown');
      const result = apply({ ...repurchased, specialClaims: repeat.specialClaims }, next, item.color);
      if (item.kind === 'paint' && isWorks(next)) assert.equal(result, 'unknown');
      else {
        assert.ok(typeof result === 'object' && isCareerState(result));
        assert.equal(result.money, repurchased.money);
        assert.equal(result.garage[next]![item.kind], item.color);
      }
    }
  }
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
