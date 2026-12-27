/**
 * The competition class (src/career/carClass.ts): npm run test:garage. What the points are worth on a stage is not
 * tested here but measured by tools/classTable.ts.
 */

import type { CareerState } from '../src/account/protocol';
import { CAR_PAINTS } from '../src/career/paints';
import { canEnter, carClass, classChange, CLASS_LIMITS, classPoints, competitionTier, HP_LIMITS, previousClass, CLASS_RULES } from '../src/career/carClass';
import {
  adjustUpgrade, applyUpgrades, buyPaint, buyUpgrade, CAR_PRICES, carWith, fittedLevels, fitPart, isWorks, newCareer, offerPart, removePart, restoreStock, salePrice, tierOf, TIERS, UPGRADES, upgradesFor,
  type BuyResult, type Levels, type Tier, type Upgrade,
} from '../src/career/career';
import { carUnlocked, CHAMPIONSHIPS, championshipUnlocked, TIER_WINS, tierUnlocked, withWin } from '../src/career/championship';
import { buyCosmetic, fitBuild, freezeRace, isRaceSpec, saveBuild } from '../src/career/garage';
import { CLUB, EXTREME, factory, partsOf, scaled } from './classBuilds';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const ok = (r: BuyResult): CareerState => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const GL = 'Kvarn 240 GL';
const CARS = Object.keys(CAR_PRICES);
const classNow = (c: CareerState, car: string) => carClass(car, fittedLevels(c, car));
const richWith = (car: string): CareerState => ({ ...newCareer(), money: 1_000_000, garage: { [car]: { ...carWith(car, []), metres: 81_500 } } });

/** Runs `f` with parts for the 240 GL that are not in the catalogue. */
function withParts<T>(parts: Pick<Upgrade, 'id' | 'slot' | 'apply' | 'settings' | 'step' | 'requires'>[], f: () => T): T {
  UPGRADES.push(...parts.map((u) => ({ ...UPGRADES[0]!, price: 20_000, fits: (p: { name: string }) => p.name === GL, ...u })));
  try {
    return f();
  } finally {
    UPGRADES.splice(-parts.length);
  }
}

// 1. Cars as sold, and with everything there is for them today.
{
  const wrong = CARS.filter((car) => carClass(car, {}).tier !== tierOf(car) || (tierOf(car) < 4 && carClass(car, {}).points >= CLASS_LIMITS[(tierOf(car) + 1) as 2 | 3 | 4]));
  check('as sold: every car is in its own class', !wrong.length, wrong.join(', ') || `${CARS.length} cars`);
  const works = CARS.filter(isWorks).map((car) => carClass(car, {}).points);
  check('works cars: class 4 even below the points threshold', CARS.filter(isWorks).every(car => carClass(car, {}).tier === 4) && Math.min(...works) < CLASS_LIMITS[4], `${Math.min(...works)}–${Math.max(...works)} points`);
  const full: Record<string, Tier> = {
    'Kvarn 240 GL': 3, 'Ljung 1600 S': 3, 'Corbeau 5 1.6 GTi': 3, 'Nami 1.6 Roadster': 2, 'Kvarn 240 Turbo': 3, 'Kaze 1.8 R': 2, 'Bayern 3 Sport': 3,
    'Henry Mesa 2.0 Turbo 4x4': 3, 'Hoshi 2.0 4WD': 3, 'Sora 2.0 Turbo': 4, 'Arashi III 2.0 Turbo': 4,
  };
  const built = Object.keys(full).map((car) => ({ car, ...carClass(car, partsOf(car)) }));
  check('every part: the class each car reaches with today\'s catalogue', built.every((b) => b.tier === full[b.car]) && built.length === CARS.filter((c) => !isWorks(c)).length, built.map((b) => `${b.car} ${b.tier} (${b.points})`).join(', '));
}

// The rules' version goes with the results: a build that changes class without a new one would rewrite them.
{
  const all = CARS.map((car) => carClass(car, {}).points);
  const known = '114,125,123,140,121,153,143,162,242,217,210,161,253,246,239,235,236,236';
  check('version: points of the cars as sold under rules 3; if they change, raise CLASS_RULES', CLASS_RULES === 3 && all.join() === known, all.join());
}

// Calibrate the change, not the car: no build gains more than 16 points for +6% grip.
for (const car of CARS.filter(name => !isWorks(name))) {
  const tyre = upgradesFor(car).find(u => u.slot === 'tyres')!;
  const gains = [{}, partsOf(car)].map((parts: Levels) => {
    const { [tyre.id]: _, ...base } = parts;
    const before = carClass(car, base).points;
    const withTyres = { ...base, [tyre.id]: 1 };
    const after = carClass(car, withTyres).points;
    return before === previousClass(car, base).points && after <= previousClass(car, withTyres).points ? after - before : NaN;
  });
  check('tyre points: ' + car, gains.every(g => g > 0 && g <= 16), gains.join(', '));
}

// A player can build up a Sora through the championship before moving up.
{
  const car = 'Sora 2.0 Turbo';
  let c = richWith(car);
  const steps = [classNow(c, car)];
  for (const id of ['gravelslicks', 'stripped', 'intercooler', 'intake', 'boost']) {
    c = ok(buyUpgrade(c, car, id));
    steps.push(classNow(c, car));
  }
  check('Sora: four upgrades in class 3, then class 4 at 250', steps.map(s => s.tier).join() === '3,3,3,3,3,4' && steps[5]!.points === 250, steps.map(s => s.points).join(' → '));
  const engine = { intercooler: 1, intake: 1, boost: 1, stripped: 1 };
  check('Sora: frozen rule 2 entry without tyres retains its original class', previousClass(car, engine).tier === 4 && carClass(car, engine).tier === 3, String(carClass(car, engine).points));
}

// 2. The limits.
{
  const limits = Object.values(CLASS_LIMITS);
  check('limits: whole numbers, rising', limits.every((l, i) => Number.isInteger(l) && l > (limits[i - 1] ?? 0)), limits.join(', '));
  for (const tier of [2, 3, 4] as const) {
    const points = CLASS_LIMITS[tier];
    const hp = HP_LIMITS[tier];
    check('points: exactly the limit is the higher class', competitionTier(1, points, 0) === tier && competitionTier(1, points - 1, 0) === tier - 1, String(points));
    check('power: exactly the limit is the higher class', competitionTier(1, 0, hp) === tier && competitionTier(1, 0, hp - 1) === tier - 1, String(hp));
  }
  const mild = carClass(GL, { turbokit: 2 });
  check('mild boost still counts the strongest setting', mild.hp === 216 && mild.tier === 2 && mild.points < 160 && previousClass(GL, { turbokit: 2 }).tier === 1, JSON.stringify(mild));
}

// 3. What counts, and what doesn't.
{
  const c = ok(buyUpgrade(richWith(GL), GL, 'cams'));
  const base = classNow(c, GL);
  const same = (d: CareerState) => JSON.stringify(classNow(d, GL)) === JSON.stringify(base);
  const carbon = (id: string) => ok(buyCosmetic(c, GL, { id, slot: 'bonnet', name: 'Huv', price: 3000 }));
  const far = { ...c, garage: { [GL]: { ...c.garage[GL]!, metres: 900_000 } } };
  check('no points: distance, paint, painted or visible carbon fibre', same(far) && same(ok(buyPaint(c, GL, CAR_PAINTS[GL]!.own[1]!.color))) && same(carbon('carbon-bonnet')) && same(carbon('carbon-bonnet-painted')), `${base.points} points`);
  const off = ok(removePart(ok(buyUpgrade(c, GL, 'rallytyres')), GL, 'rallytyres'));
  check('no points: a part that is owned but off', same(off) && off.garage[GL]!.owned.includes('rallytyres'), `${base.points} points`);
  const none = ['pads', 'bov1', 'lightbar', 'strongrims', 'handbrake1'].filter((id) => carClass('Kvarn 240 Turbo', { [id]: 1 }).points !== carClass('Kvarn 240 Turbo', {}).points);
  check('no points: parts that make no car faster', !none.length, none.join(', ') || 'brake pads, blow-off valve, light bar, strong rims, handbrake');

  // A setting never changes the class: every combination of them counts as the best one.
  const odd: string[] = [];
  let builds = 0;
  for (const car of CARS) {
    const parts = upgradesFor(car).filter((u) => u.settings);
    const levels = isWorks(car) ? {} : partsOf(car);
    const points = parts.reduce<Levels[]>((all, u) => all.flatMap((l) => u.settings!.map((_, i) => ({ ...l, [u.id]: i + 1 }))), [levels]);
    const best = Math.max(...points.map((l) => classPoints(applyUpgrades(factory(car), l))));
    builds += points.length;
    if (points.filter((_, i) => i % 7 === 0).some((l) => carClass(car, l).points !== best)) odd.push(car);
  }
  check('settings: each combination counts as the fastest one', !odd.length, odd.join(', ') || `${builds} combinations`);
}

// 4. Why the class changed.
{
  const before: Levels = {};
  const after = { rallytyres: 1, airfilter: 1, stripped: 1, cams: 1, exhaust: 1, racecat: 1 };
  const change = classChange('Ljung 1600 S', before, after);
  check('causes: the parts behind a move up, the most important first', change.from.tier === 1 && change.to.tier === 2 && change.causes[0]!.on === 'rallytyres' && change.causes.every((x) => x.points && !x.off), change.causes.map((x) => `${x.on} ${x.points}`).join(', '));
  const down = classChange('Ljung 1600 S', after, before);
  check('causes: taken off, the same parts pull down', down.to.tier === 1 && down.causes.some((x) => x.off === 'rallytyres' && x.points < 0), down.causes.map((x) => `−${x.off} ${x.points}`).join(', '));
  const swap = withParts([{ id: 'test-tyres', slot: 'tyres', step: 2, apply: (p) => void (p.gripScale *= 1.1) }], () => classChange(GL, { rallytyres: 1 }, { 'test-tyres': 1 }));
  check('causes: a swap in one place is one change', swap.causes.length === 1 && swap.causes[0]!.on === 'test-tyres' && swap.causes[0]!.off === 'rallytyres' && swap.causes[0]!.points === swap.to.points - swap.from.points, `${swap.causes[0]!.points} points`);
  check('causes: none without a change', !classChange(GL, after, after).causes.length, '0');
}

// 5. A turbo conversion can cross two classes on power alone.
{
  let c = richWith(GL);
  const path = [classNow(c, GL)];
  // The light panels are no longer sold: from a car that has them.
  c.garage[GL]!.owned.push('lightpanels');
  for (const id of CLUB) c = ok(id === 'lightpanels' ? fitPart(c, GL, id) : buyUpgrade(c, GL, id));
  path.push(classNow(c, GL));
  c = ok(saveBuild(c, GL, 'Klubb'));
  const preview = carClass(GL, offerPart(c, GL, 'turbokit2')!.levels);
  for (const id of EXTREME) c = ok(buyUpgrade(c, GL, id));
  path.push(classNow(c, GL));
  check('240 GL: class 1 as sold, 1 with a club car\'s parts, 3 with an extreme build', path.map((p) => p.tier).join() === '1,1,3' && preview.points > path[1]!.points, path.map((p) => `${p.tier} (${p.points})`).join(' → '));
  const over = Object.keys(partsOf(GL)).filter((id) => { const { [id]: _, ...rest } = partsOf(GL); return carClass(GL, rest).tier > 3; });
  check('240 GL: no part taken off a full build lifts it to class 4', !over.length, over.join(', ') || 'also without the skid plate');
  const { lightpanels: _l, sumpguard: _s, ...bare } = partsOf(GL);
  const carbon = carClass(GL, { ...bare, 'carbon-bonnet': 1, 'carbon-lid': 1 });
  check('240 GL: carbon fibre panels don\'t lift a full build to class 4', carbon.tier === 3, `${carbon.points} points`);
  const stock = ok(restoreStock(c, GL));
  const { fitted: _a, ...kept } = stock.garage[GL]!;
  const { fitted: _b, ...had } = c.garage[GL]!;
  check('240 GL: back to class 1 with nothing lost', classNow(stock, GL).tier === 1 && stock.money === c.money && JSON.stringify(kept) === JSON.stringify(had) && salePrice(stock, GL) === salePrice(c, GL), `${kept.owned.length} parts owned, ${kept.metres} m`);
  check('240 GL: and to the club build again, or up a part at a time', classNow(ok(fitBuild(stock, GL, 'Klubb')), GL).tier === 1 && classNow(ok(fitPart(stock, GL, 'turbokit2')), GL).points > path[0]!.points, 'free');
  const soft = ok(adjustUpgrade(c, GL, 'dampers', 1));
  check('240 GL: the model\'s own class stays', tierOf(GL) === 1 && classNow(soft, GL).tier === 3, 'dealer, paint and service as before');
  const now = classNow(c, GL);
  const spec = freezeRace(c, GL, now.tier, now.rules)!;
  check('240 GL: enters a competition with its class and the rules\' version', isRaceSpec(spec) && spec.tier === 3 && spec.rules === CLASS_RULES, `class ${spec.tier}, rules ${spec.rules}`);
  // Grip still limits points, independently of the horsepower rule.
  const wild = classPoints(scaled(applyUpgrades(factory(GL), fittedLevels(c, GL)), 3));
  // The same car with its engine further back: more of the weight on the driven wheels, and more of the power used.
  const strong = applyUpgrades(factory(GL), fittedLevels(c, GL));
  const back = { ...strong, wheels: strong.wheels.map((w) => ({ ...w, mount: [w.mount[0], w.mount[1], w.mount[2] + 0.2] as typeof w.mount })) };
  check('240 GL: weight on the driven wheels counts, once there is power to spare', classPoints(back) > classPoints(strong), `${classPoints(strong)} → ${classPoints(back)} points`);
  check('240 GL: grip keeps the points below the class 4 threshold', wild < CLASS_LIMITS[4], `${wild} points with three times the power`);
}

// 6. Championships: a car built up can always enter, or go back to what it was.
{
  const stuck: string[] = [];
  for (const car of CARS.filter((x) => !isWorks(x))) {
    const c = richWith(car);
    for (const tier of TIERS.filter((k) => k >= tierOf(car))) if (!CHAMPIONSHIPS.some((def) => canEnter(c, def, tier))) stuck.push(`${car} in class ${tier}`);
    if (!CHAMPIONSHIPS.some((def) => championshipUnlocked(c, def, carClass(car, {}).tier))) stuck.push(`${car} as sold`);
  }
  check('entry: with no wins at all, each car has a championship in its class and in every one above', !stuck.length, stuck.join(', ') || 'every road car');
  const c = richWith(GL);
  const first = CHAMPIONSHIPS[0]!;
  check('entry: today\'s rule alone would lock a built car out', !championshipUnlocked(c, first, 2) && canEnter(c, first, 2), 'so 04b needs canEnter');
  check('entry: the dealer opens nothing for it', !tierUnlocked(c, 2) && CARS.every((car) => carUnlocked(c, car) === (tierOf(car) === 1)), 'class 1 cars only');
  const open = (k: CareerState, tier: Tier) => CHAMPIONSHIPS.filter((def) => canEnter(k, def, tier)).length;
  check('entry: the later championships still take wins in the class', open(c, 2) === 3 && open(withWin(c, first, 2), 2) === 4, `${open(c, 2)}, then ${open(withWin(c, first, 2), 2)} after a win`);
  const lost: string[] = [];
  let won = c;
  for (const def of CHAMPIONSHIPS.slice(0, TIER_WINS)) {
    won = withWin(won, def, 1);
    for (const d of CHAMPIONSHIPS) for (const k of TIERS) if (championshipUnlocked(won, d, k) && !canEnter(won, d, k)) lost.push(`${d.name} ${k}`);
  }
  check('entry: nothing open today closes', !lost.length && tierUnlocked(won, 2), lost.join(', ') || `through ${TIER_WINS} wins`);
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll class tests passed');
