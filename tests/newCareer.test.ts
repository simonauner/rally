/**
 * The first weeks of a career in numbers: how many silver stages each part takes to afford after service, what a road
 * car earns in the classes it can be built up to, and what becomes of an old, fully built car: npm run test:career.
 * docs/garage/12.md. Single stages only, without the level money, achievements and daily bonus that come on top.
 */

import { deepStrictEqual } from 'node:assert/strict';
import { dealerDrive, equipment, factoryLoan, loanModel, type DealerReturn } from '../src/career/testDrive';
import { CARS } from '../src/physics/params';
import type { CareerState } from '../src/account/protocol';
import { canEnter, carClass, CLASS_LIMITS, HP_LIMITS, CLASS_RULES } from '../src/career/carClass';
import { applyUpgrades, buyCar, buyUpgrade, CAR_PRICES, carWith, fittedLevels, isWorks, migrateCareer, newCareer, prizeFor, quote, restoreStock, salePrice, serviceBill, settleService, stageTargets, tierOf, UPGRADES, upgradesFor, type Levels, type Tier } from '../src/career/career';
import { carUnlocked, championshipPrize, CHAMPIONSHIPS, TIER_WINS, withWin } from '../src/career/championship';
import { classOf, maxPoints, classMove, settled, suggestFitted, takeFitted } from '../src/career/classChoice';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { factory } from './classBuilds';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const done = (r: CareerState | string): CareerState => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const GL = 'Kvarn 240 GL';
const LJUNG = 'Ljung 1600 S';

/** The stages open to a new player: those of the first three championships. */
const OPEN = CHAMPIONSHIPS.slice(0, 3).flatMap((c) => c.legs);

/** A silver time on the next stage in turn, in the class the car is built to, with service paid. */
function silver(career: CareerState, car: string, n: number, tier: Tier = classOf(career, car).tier) {
  const stage = OPEN[n % OPEN.length]!;
  const { prize } = prizeFor(stage, stageTargets(stage, tier)![1], tier);
  const bill = serviceBill(career, car, STAGE_LENGTHS[stage]!, prize);
  return { career: settleService({ ...career, money: career.money + prize }, car, bill), net: prize - bill.cost };
}

// 1. Two ways up for each start car, with and without the sponsor that saves the most on it.
{
  const PATHS: Record<string, Record<string, string[]>> = {
    [GL]: {
      'pace first': ['airfilter', 'rallytyres', 'welded', 'exhaust', 'cams', 'headers1', 'pistons'],
      'control first': ['pads', 'welded', 'dampers', 'springs', 'arb', 'rallytyres', 'bigdiscs'],
    },
    [LJUNG]: {
      'pace first': ['airfilter', 'rallytyres', 'exhaust', 'cams', 'headers1', 'pistons', 'gearbox'],
      'control first': ['pads', 'dampers', 'springs', 'arb', 'lsd', 'rallytyres', 'bigdiscs'],
    },
  };
  const SPONSORS = ['', 'NORDGREPP', 'STOPPA', 'VäxelVerket', 'Kolvex'];
  for (const [car, paths] of Object.entries(PATHS))
    for (const [path, ids] of Object.entries(paths)) {
      const runs = SPONSORS.map((sponsor) => {
        let career = done(buyCar(newCareer(), car));
        if (sponsor) career = { ...career, sponsors: { deals: [{ name: sponsor, since: 0 }] } };
        const at: string[] = [];
        let n = 0;
        for (const id of ids) {
          for (let next; (next = buyUpgrade(career, car, id)) === 'poor' || typeof next !== 'object'; n++) {
            if (next !== 'poor') throw new Error(`${id}: ${next}`);
            career = silver(career, car, n).career;
          }
          career = done(buyUpgrade(career, car, id));
          at.push(`${id} ${n}`);
        }
        return { sponsor, n, at, points: carClass(car, fittedLevels(career, car)) };
      });
      const [without, ...others] = runs as [(typeof runs)[number], ...typeof runs];
      const best = others.reduce((a, b) => (b.n < a.n ? b : a));
      // The Ljung pace build now stays in class 1 for the whole path, earning class 1 prizes.
      const budget = car === LJUNG && path === 'pace first' ? 26 : 25;
      check(`new career, ${car}, ${path}`, without.at[0]!.endsWith(' 0') && without.n <= budget && best.n <= without.n, `silver stages driven when each part is bought: ${without.at.join(', ')}; ${best.n} with ${best.sponsor}; then ${without.points.points} points, class ${without.points.tier}`);
    }
}

// 2. What a silver stage leaves after service: a car built up a class against the ones sold in it.
{
  const mean = (car: string, tier: Tier, ids: string[] = []) => {
    let career: CareerState = { ...newCareer(), money: 0, garage: { [car]: carWith(car, ids) } };
    const N = OPEN.length * 30;
    for (let n = 0; n < N; n++) career = silver(career, car, n, tier).career;
    return Math.round(career.money / N);
  };
  const lifted = ['airfilter', 'rallytyres', 'cams', 'exhaust', 'racecat', 'stripped'];
  const rows = {
    'Ljung in class 1': mean(LJUNG, 1),
    'Ljung built to class 2': mean(LJUNG, classOf({ ...newCareer(), garage: { [LJUNG]: carWith(LJUNG, lifted) } }, LJUNG).tier, lifted),
    'Kaze in class 2': mean('Kaze 1.8 R', 2),
    'Ljung built to class 3': mean(LJUNG, 3),
    'Arashi in class 3': mean('Arashi III 2.0 Turbo', 3),
    'Arashi built to class 4': mean('Arashi III 2.0 Turbo', 4),
    'Hoshi Rally in class 4': mean('Hoshi 2.0 4WD Rally', 4),
  };
  // Its workshop is cheaper (its own class's), but the bill is capped by the prize, so that may only be worth a little.
  const pairs = [[rows['Ljung built to class 2'], rows['Kaze in class 2']], [rows['Ljung built to class 3'], rows['Arashi in class 3']], [rows['Arashi built to class 4'], rows['Hoshi Rally in class 4']]] as const;
  check('class change: earns as the cars sold in the class', pairs.every(([built, sold]) => built <= 1.05 * sold), Object.entries(rows).map(([k, v]) => `${k} ${v} kr`).join(', '));
  // It may enter the class's first championships, as an owner of a car sold there may, but the dealer waits for the wins.
  const career: CareerState = { ...newCareer(), garage: { [LJUNG]: carWith(LJUNG, lifted) } };
  const open = CHAMPIONSHIPS.filter((c) => canEnter(career, c, 2));
  check('class change: opens the first championships, no car', classOf(career, LJUNG).tier === 2 && open.length === 3 && !carUnlocked(career, 'Kaze 1.8 R'), `${open.map((c) => c.id).join(', ')} open with no wins; a first win pays ${championshipPrize(open[0]!, 2, 1, 'easy').prize} kr, ${championshipPrize(open[0]!, 1, 1, 'easy').prize} in class 1`);
}

// 3. A full build from before the garage was rebuilt, in every road car: it loses nothing and is told of its class once.
{
  const rows: string[] = [];
  const wrong: string[] = [];
  const retired = UPGRADES.filter((u) => u.retired).map((u) => u.id);
  for (const car of Object.keys(CAR_PRICES).filter((c) => !isWorks(c))) {
    // The parts there were in format 4: those without a step under them, on level 1.
    const upgrades: Levels = Object.fromEntries(upgradesFor(car).filter((u) => !u.requires && !u.slot.startsWith('look')).map((u) => [u.id, 1]));
    const old = { money: 1234, garage: { [car]: { upgrades, metres: 81_500 } } };
    const career = migrateCareer(old);
    const to = classOf(career, car);
    const told = classMove(career, car);
    const after = settled(career, car);
    if (career.money !== 1234 || career.garage[car]!.metres !== 81_500 || !Object.keys(upgrades).every((id) => career.garage[car]!.owned.includes(id))) wrong.push(`${car} lost something`);
    if ((to.tier > tierOf(car)) !== !!told || classMove(after, car)) wrong.push(`${car} told ${JSON.stringify(told)}`);
    const stock = done(restoreStock(career, car));
    if (stock.money !== 1234 || salePrice(stock, car) !== salePrice(career, car) || classOf(stock, car).tier !== tierOf(car) || JSON.stringify(applyUpgrades(factory(car), fittedLevels(stock, car))) !== JSON.stringify(factory(car))) wrong.push(`${car} not original again`);
    if (told) {
      const way = suggestFitted(career, car, told.from);
      const back = way && done(takeFitted(career, car, way));
      if (!back || classOf(back, car).points > maxPoints(told.from)! || back.money !== 1234) wrong.push(`${car} no free way back to class ${told.from}`);
    }
    rows.push(`${car} ${carClass(car, {}).points}→${to.points} (${tierOf(car)}→${to.tier})`);
  }
  check('old full builds: kept, told once, free ways back', !wrong.length && retired.length > 0, wrong.join(', ') || rows.join(', '));
}

// 4. The best build under each limit is in the class, and one point more is not, whatever the settings.
{
  const wrong: string[] = [];
  let edges = 0;
  for (const car of Object.keys(CAR_PRICES).filter((c) => !isWorks(c))) {
    const all = fittedLevels({ ...newCareer(), garage: { [car]: carWith(car, upgradesFor(car).filter((u) => !u.retired).map((u) => u.id)) } }, car);
    for (const id of Object.keys(all)) {
      const { [id]: _, ...levels } = all;
      const { tier, points, hp } = carClass(car, levels);
      const limits = Object.entries(CLASS_LIMITS).filter(([k, limit]) => (points >= limit || hp >= HP_LIMITS[Number(k) as 2 | 3 | 4]) && Number(k) > tierOf(car)).map(([k]) => Number(k));
      if (tier !== Math.max(tierOf(car), ...limits)) wrong.push(`${car} without ${id}: ${points} is class ${tier}`);
      // Every setting of what is left gives the same class.
      for (const u of upgradesFor(car).filter((x) => levels[x.id] && x.settings))
        u.settings!.forEach((_, i) => {
          edges++;
          const changed = carClass(car, { ...levels, [u.id]: i + 1 });
          if (changed.points !== points || changed.hp !== hp || changed.tier !== tier) wrong.push(`${car}: ${u.id} on setting ${i + 1}`);
        });
    }
  }
  check('class: by the limits, and the same on every setting', !wrong.length && CLASS_RULES === 3, wrong.slice(0, 5).join(', ') || `${edges} settings tried`);
}

// 5. A sponsor's price is the one shown before the purchase.
{
  const career: CareerState = { ...done(buyCar(newCareer(), GL)), sponsors: { deals: [{ name: 'NORDGREPP', since: 0 }] } };
  const tyres = UPGRADES.find((u) => u.id === 'rallytyres')!;
  const shown = quote(career, GL, { part: tyres }, tyres.price);
  const bought = done(buyUpgrade(career, GL, 'rallytyres'));
  check('sponsor: the price shown is the price paid', shown.price < tyres.price && career.money - bought.money === shown.price && salePrice(bought, GL) === Math.round(0.65 * CAR_PRICES[GL]! + 0.25 * tyres.price), `${tyres.price} → ${shown.price} kr, resale on the list price`);
}

// 6. A driver may borrow even an unaffordable car, with exactly the equipment delivered on purchase.
{
  const empty = { ...newCareer(), money: 0 };
  const owns = done(buyCar(newCareer(), GL));
  check('dealer: access follows class and ownership', !!loanModel(empty, LJUNG) && !loanModel(empty, 'Kaze 1.8 R') && !loanModel(empty, 'unknown') && !loanModel(owns, GL), 'unaffordable, locked, absent, already owned');
  let unlocked = empty;
  for (const tier of [1, 2, 3] as const) {
    for (const event of CHAMPIONSHIPS.slice(0, TIER_WINS)) unlocked = withWin(unlocked, event, tier);
  }
  const before = structuredClone(unlocked);
  for (const factory of CARS) {
    const name = factory.make().name;
    const bought = done(buyCar({ ...unlocked, money: CAR_PRICES[name]! }, name));
    const loan = loanModel(unlocked, name)!;
    deepStrictEqual(factoryLoan(factory).parts, fittedLevels(bought, name), name);
    deepStrictEqual(equipment(unlocked, name), equipment(bought, name), name);
    deepStrictEqual(loan.make(), applyUpgrades(factory.make(), fittedLevels(bought, name)), name);
    loan.make().mass = 0;
    deepStrictEqual(loan.make(), applyUpgrades(factory.make(), fittedLevels(bought, name)), name);
  }
  deepStrictEqual(unlocked, before);
  console.log(`OK   dealer: isolated factory loans match all ${CARS.length} purchases`);
}

// 7. A reference can be a second candidate or an actual build. A change of ownership invalidates the choice.
{
  const fresh = newCareer();
  const view: DealerReturn = {
    car: LJUNG, compare: GL, driveReference: true, compareOwned: false,
    origin: { page: 'dealer' }, details: false, top: 0, cardTop: 0,
  };
  const factory = dealerDrive(fresh, view)!;
  check('dealer comparison: same track for two candidates', !factory.garage && factory.model.make().name === GL && dealerDrive(fresh, { ...view, driveReference: false })?.model.make().name === LJUNG, 'selected model and reference');
  const owner = done(buyUpgrade(done(buyCar(fresh, GL)), GL, 'airfilter'));
  const saved = structuredClone(owner);
  const ownView = { ...view, compareOwned: true };
  const build = dealerDrive(owner, ownView)!;
  check('dealer comparison: garage equipment', build.garage && build.model.make().name === GL && !!build.parts?.airfilter && equipment(owner, GL).length === 1, 'fitted air filter');
  if (build.garage) deepStrictEqual(build.parts, fittedLevels(owner, GL));
  check('dealer comparison: reject stale or ineligible models', !dealerDrive(fresh, ownView) && !dealerDrive(owner, view)
    && !dealerDrive(fresh, { ...view, compare: 'Kaze 1.8 R' }) && !dealerDrive(fresh, { ...view, car: 'Kaze 1.8 R' })
    && !dealerDrive(fresh, { ...view, compare: LJUNG }) && !dealerDrive(fresh, { ...view, compare: undefined }),
    'sold, bought, locked, self, missing');
  deepStrictEqual(owner, saved);
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll new career tests passed');
