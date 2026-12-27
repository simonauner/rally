/**
 * What a car's level earns (docs/garage/11.md): the limits to the metre, old and sold cars, several levels at once, and
 * that neither earning nor wearing any of it touches the money, the class, the build or a car frozen in a championship.
 */
import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { ACHIEVEMENTS, catchUp, levelPrize, unlockAll } from '../src/career/achievements';
import { carClass, raceSpec } from '../src/career/carClass';
import { easyFitted, goalOf } from '../src/career/classChoice';
import { applyUpgrades, buyCar, buyPaint, CAR_PRICES, carWith, fitRims, fittedLevels, isWorks, newCareer, salePrice, sellCar, tierOf, upgradesFor } from '../src/career/career';
import { DECOR, wornDecor } from '../src/career/decor';
import { fitBuild, restoreLook, saveBuild, setLook, wearEarned } from '../src/career/garage';
import { LOOKS, partPlaces, preview, priceOf } from '../src/career/garageChoices';
import { carLevel, LEVEL_DECOR, LEVEL_KM, LEVEL_PAINTS, LEVEL_RIMS, levelProgress, levelRewards, MAX_LEVEL, NO_STATS, WORKS_MAX_LEVEL } from '../src/career/levels';
import { CAR_PAINTS } from '../src/career/paints';
import { EN_NAMES } from '../src/i18n';
import { CARS } from '../src/physics/params';

const LJUNG = 'Ljung 1600 S';
const ARASHI = 'Arashi III 2.0 Turbo';
const WORKS = Object.keys(CAR_PRICES).filter(isWorks);
const ok = (r: CareerState | string | null | undefined): CareerState => {
  if (typeof r !== 'object' || !r) throw new Error(String(r));
  assert.ok(isCareerState(r));
  return r;
};
const start = (car: string, m: number, parts: string[] = []): CareerState => ({ ...newCareer(), money: 2_000_000, garage: { [car]: carWith(car, parts) }, cars: { [car]: { ...NO_STATS, m } }, counts: {} });
const at = (c: CareerState, car: string, m: number): CareerState => ({ ...c, cars: { ...c.cars, [car]: { ...NO_STATS, m } } });
/** The names of what the car can wear for its level, as the garage offers it. */
const open = (c: CareerState, car: string) => LOOKS.filter((l) => l.works || !isWorks(car)).flatMap((l) => l.place(car).choices(c)).filter((x) => [...Object.values(CAR_PAINTS[car]?.earned ?? {}), ...LEVEL_PAINTS, ...LEVEL_RIMS, ...LEVEL_DECOR].some((r) => r.name === x.name) && !x.locked).map((x) => x.name).sort();
const upTo = (level: number) => Array.from({ length: level }, (_, i) => levelRewards(LJUNG, i + 1)).flat().sort();
const factory = (car: string) => CARS.find((m) => m.make().name === car)!.make();

// 1. A metre short of each limit, on it, and a metre past it.
assert.deepEqual(LEVEL_KM, [0, 20, 60, 120, 200, 300, 500, 1000]);
LEVEL_KM.slice(1).forEach((km, i) => {
  const level = i + 2;
  for (const [m, is] of [[km * 1000 - 1, level - 1], [km * 1000, level], [km * 1000 + 1, level]] as const) {
    const c = start(LJUNG, m);
    assert.equal(carLevel(c.cars![LJUNG]), is, `${m} m`);
    assert.deepEqual(open(c, LJUNG), upTo(is), `${m} m`);
    for (const item of LEVEL_DECOR) assert.equal(typeof wearEarned(c, LJUNG, item.id) === 'object', item.level <= is, `${item.id} at ${m} m`);
    for (const p of LEVEL_PAINTS) assert.equal(typeof buyPaint(c, LJUNG, p.color) === 'object', p.level <= is, `${p.name} at ${m} m`);
    for (const r of LEVEL_RIMS) assert.equal(typeof fitRims(c, LJUNG, r.color) === 'object', r.level <= is, `${r.name} at ${m} m`);
  }
  assert.ok(levelRewards(LJUNG, level).length, `level ${level} earns something`);
  const before = start(LJUNG, km * 1000 - 1);
  const { career, awards } = unlockAll(before, at(before, LJUNG, km * 1000));
  assert.deepEqual(awards.filter((a) => a.kind === 'level'), [{ kind: 'level', car: LJUNG, from: level - 1, level, prize: levelPrize(LJUNG, level) }]);
  assert.deepEqual(career.garage, before.garage, 'nothing is put on by itself');
  assert.deepEqual(unlockAll(career, at(career, LJUNG, km * 1000 + 1)).awards.filter((a) => a.kind === 'level'), [], 'paid once');
});
console.log(`OK   ${LEVEL_KM.slice(1).join(', ')} km: a metre short, on it and past it`);

// 2. An old save past 1,000 km: all of it to choose from at once, and no money for what was reached before.
{
  const settled = catchUp(start(LJUNG, 1_234_567)).career; // its achievements paid
  const again = catchUp(settled);
  assert.deepEqual([again.awards, again.career.money], [[], settled.money]);
  assert.ok(!settled.history?.some((h) => h.name.startsWith('Nivå')), 'no level is paid');
  assert.deepEqual(open(settled, LJUNG), upTo(MAX_LEVEL));
  assert.equal(levelProgress(settled.cars![LJUNG]), null);
  assert.deepEqual(wornDecor(settled, LJUNG), {});
  // The goal of the achievement Veteran has not moved with the new levels.
  const veteran = ACHIEVEMENTS.find((a) => a.id === 'car-max')!;
  assert.deepEqual([299_999, 300_000].map((m) => veteran.done(start(LJUNG, m))), [false, true]);
  console.log('OK   an old save over 1,000 km: everything open, nothing paid again');
}

// 3. Sold and bought back: the level stays, what was worn is gone with the car and free to put on again, and is worth nothing.
{
  const c = start(LJUNG, 1_000_000);
  const worn = LEVEL_DECOR.reduce((x, item) => ok(wearEarned(x, LJUNG, item.id)), c);
  assert.deepEqual([worn.money, salePrice(worn, LJUNG), worn.history], [c.money, salePrice(c, LJUNG), c.history]);
  const back = ok(buyCar(ok(sellCar(worn, LJUNG)), LJUNG));
  assert.deepEqual([wornDecor(back, LJUNG), carLevel(back.cars![LJUNG]), open(back, LJUNG)], [{}, MAX_LEVEL, upTo(MAX_LEVEL)]);
  assert.deepEqual(unlockAll(worn, back).awards.filter((a) => a.kind === 'level'), []);
  assert.equal(wornDecor(ok(wearEarned(back, LJUNG, 'plate-model')), LJUNG).plate?.text, LJUNG);
  console.log('OK   sold and bought back: the level and its rewards are kept, unpaid');
}

// 4. Two levels in one run: paid for both, and told from where, so that both levels' rewards are named.
{
  const before = start(LJUNG, 19_999);
  const { career, awards } = unlockAll(before, at(before, LJUNG, 60_000));
  assert.deepEqual(awards.filter((a) => a.kind === 'level'), [{ kind: 'level', car: LJUNG, from: 1, level: 3, prize: levelPrize(LJUNG, 2) + levelPrize(LJUNG, 3) }]);
  assert.deepEqual(open(career, LJUNG), upTo(3));
  // And two cars that each climb.
  const two = { ...before, cars: { ...before.cars, [ARASHI]: { ...NO_STATS, m: 119_999 } } };
  assert.equal(unlockAll(two, at(at(two, LJUNG, 20_000), ARASHI, 120_000)).awards.filter((a) => a.kind === 'level').length, 2);
  console.log('OK   two levels in the same run');
}

// 5. Bought early is never wasted: an earned one stands beside what is sold, and each can take the other's place for free.
{
  let c = start(LJUNG, 200_000); // where the last of it opens
  for (const { p } of LOOKS.map((l) => ({ p: l.place(LJUNG) }))) for (const x of p.choices(c)) if (x.id && Object.values(DECOR).flat().some((d) => d.id === x.id)) c = ok(x.take(c));
  const bought = c.garage[LJUNG]!.cosmetics!;
  assert.ok(!LEVEL_DECOR.some((x) => bought.includes(x.id)));
  c = at(c, LJUNG, 1_000_000);
  for (const l of LOOKS) for (const x of l.place(LJUNG).choices(c)) assert.equal(!!x.id && LEVEL_DECOR.some((d) => d.id === x.id) ? priceOf(x) : 0, 0);
  const earned = LEVEL_DECOR.reduce((x, item) => ok(wearEarned(x, LJUNG, item.id)), c);
  const back = ok(setLook(earned, LJUNG, { items: { stripes: 'stripes-double', mudflaps: 'mudflaps', windscreen: 'windscreen-strip' } }));
  assert.deepEqual([wornDecor(back, LJUNG).stripes?.kind, wornDecor(back, LJUNG).mudflaps, back.money], ['double', wornDecor(c, LJUNG).mudflaps, c.money]);
  // Colours are chosen for what takes them only.
  const colours = (id: string, place: string) => LOOKS.map((l) => l.place(LJUNG)).find((p) => p.name === place)!.choices(ok(wearEarned(c, LJUNG, id))).length;
  assert.deepEqual([colours('stripes-classic', 'Randfärg'), colours('stripes-historic', 'Randfärg'), colours('mudflaps-turquoise', 'Stänklapparnas färg'), colours('windscreen-jubilee', 'Vindrutedekalens färg')], [8, 0, 0, 0]);
  // Tried on before it is earned: seen, not taken.
  const locked = LOOKS.flatMap((l) => l.place(LJUNG).choices(start(LJUNG, 0))).filter((x) => LEVEL_DECOR.some((d) => d.id === x.id));
  assert.ok(locked.length === LEVEL_DECOR.length && locked.every((x) => x.locked && !preview(start(LJUNG, 0), x) && Object.keys(x.look!.decor!()).length));
  // Bronze rims shine, white ones don't, and a main sponsor's livery goes over them.
  const bronze = ok(fitRims(c, LJUNG, LEVEL_RIMS.find((r) => r.metal)!.color));
  assert.deepEqual([wornDecor(bronze, LJUNG).rimMetal, wornDecor(bronze, LJUNG, true).rimMetal, wornDecor(ok(fitRims(c, LJUNG, LEVEL_RIMS[0]!.color)), LJUNG).rimMetal], [true, undefined, undefined]);
  assert.deepEqual(wornDecor(ok(restoreLook(ok(wearEarned(bronze, LJUNG, 'plate-model')), LJUNG)), LJUNG), {});
  console.log('OK   earned beside bought, tried on before, and off again');
}

// 6. A Ljung that is to stay in class 1, and an Arashi in the build Lättkörd: money, class, build and a frozen car are untouched.
{
  const easy = (() => {
    const c = start(ARASHI, 0, upgradesFor(ARASHI).filter((u) => !u.retired).map((u) => u.id));
    const fitted = easyFitted(c, ARASHI, tierOf(ARASHI))!;
    return ok(saveBuild({ ...c, garage: { [ARASHI]: { ...c.garage[ARASHI]!, fitted } } }, ARASHI, 'Lättkörd'));
  })();
  const calm = start(LJUNG, 0, ['airfilter']);
  calm.garage[LJUNG]!.stayIn = 1;
  for (const [car, c] of [[LJUNG, calm], [ARASHI, easy]] as const) {
    const of = (x: CareerState) => ({ class: carClass(car, fittedLevels(x, car)), goal: goalOf(x, car), stay: x.garage[car]!.stayIn, spec: raceSpec(car, fittedLevels(x, car)), parts: applyUpgrades(factory(car), fittedLevels(x, car)), builds: x.garage[car]!.builds, fitted: x.garage[car]!.fitted, sale: salePrice(x, car) });
    const was = of(c);
    assert.equal(was.class.tier, tierOf(car));
    const { career: there } = unlockAll(c, at(c, car, 1_000_000));
    assert.deepEqual(of(there), was, `${car}: unlocked`);
    let worn = there;
    for (const l of LOOKS) for (const id of l.place(car).choices(worn).filter((x) => [...Object.values(CAR_PAINTS[car]?.earned ?? {}), ...LEVEL_PAINTS, ...LEVEL_RIMS, ...LEVEL_DECOR].some((r) => r.name === x.name) && !x.worn).map((x) => x.id)) worn = ok(l.place(car).choices(worn).find((x) => x.id === id)!.take(worn));
    assert.deepEqual([of(worn), worn.money], [was, there.money], `${car}: worn`);
    if (car === ARASHI) assert.deepEqual(wornDecor(ok(fitBuild(worn, car, 'Lättkörd')), car), wornDecor(worn, car), 'a build leaves the looks');
    // The crew's names stay in the look: nothing about the race has them.
    const named = ok(setLook(worn, car, { texts: { driver: 'Åsa Öström', codriver: 'José Núñez' } }));
    assert.ok(!/Öström|Núñez/.test(JSON.stringify([raceSpec(car, fittedLevels(named, car)), named.history])));
    console.log(`OK   ${car}: class ${was.class.tier}, ${was.class.points} points before and after`);
  }
}

// 7. The whole shop on both: each part and each cosmetic bought once, off and on again for free, and 25 % of the parts back.
for (const car of [LJUNG, ARASHI]) {
  let c = start(car, 1_000_000);
  const bare = c;
  const groups = [...new Set(upgradesFor(car).map((u) => u.group))];
  for (const place of [...groups.flatMap((g) => partPlaces(car, g)), ...LOOKS.map((l) => l.place(car))])
    for (const id of place.choices(c).map((x) => x.id)) {
      const x = place.choices(c).find((y) => y.id === id);
      if (!x || x.worn || x.locked) continue;
      const after = ok(x.take(c));
      assert.equal(c.money - after.money, priceOf(x), `${car} ${place.name} ${x.name}`);
      c = after;
    }
  const { owned } = c.garage[car]!;
  assert.equal(new Set(owned).size, owned.length);
  const parts = upgradesFor(car).filter((u) => owned.includes(u.id)).reduce((sum, u) => sum + u.price, 0);
  assert.equal(salePrice(c, car), Math.round(0.65 * CAR_PRICES[car]! + 0.25 * parts));
  for (const place of [...groups.flatMap((g) => partPlaces(car, g)), ...LOOKS.map((l) => l.place(car))]) for (const x of place.choices(c)) assert.equal(priceOf(x), 0, `${car} ${x.name} is owned`);
  assert.deepEqual([c.cars, c.garage[car]!.metres], [bare.cars, bare.garage[car]!.metres]);
  console.log(`OK   ${car}: the whole shop, ${owned.length} parts and ${c.garage[car]!.cosmetics!.length} cosmetics`);
}

// 8. The works cars: six levels, the same two rim colours, and nothing else.
for (const car of WORKS) {
  const c = start(car, 1_500_000);
  assert.deepEqual([carLevel(c.cars![car], true), levelProgress(c.cars![car], true), open(c, car)], [WORKS_MAX_LEVEL, null, ['Svarta fälgar', 'Vita fälgar']], car);
  for (const { id } of LEVEL_DECOR) assert.equal(wearEarned(c, car, id), 'unknown');
  for (const r of LEVEL_RIMS) assert.equal(fitRims(c, car, r.color) === 'unknown', !!r.metal);
  assert.deepEqual(unlockAll(at(c, car, 499_999), at(c, car, 1_000_000)).awards.filter((a) => a.kind === 'level'), [], 'no level past the sixth');
  assert.deepEqual(wornDecor({ ...c, garage: { [car]: { ...c.garage[car]!, rims: LEVEL_RIMS.find((r) => r.metal)!.color } } }, car), {});
}
console.log(`OK   ${WORKS.length} works cars: ${WORKS_MAX_LEVEL} levels and their two rim colours, as before`);

// 9. Every reward has an English name of its own.
{
  const names = upTo(MAX_LEVEL);
  assert.deepEqual([names.filter((n) => !(n in EN_NAMES)), new Set(names).size], [[], names.length]);
  assert.ok(!LEVEL_DECOR.some((x) => Object.values(DECOR).flat().some((d) => d.id === x.id)), 'none is for sale');
  console.log('OK   names in both languages');
}
