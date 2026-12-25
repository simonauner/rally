/**
 * The mechanical steps of docs/garage/07.md, before and after: npm run test:parts. Every part the garage has gained since
 * tools/garageBaseline.json needs an entry in EFFECTS, and is tried on every car it fits: against the step before it, or
 * against the car as sold. tools/partsTable.ts prints the same measurements.
 */

import { readFileSync } from 'node:fs';
import { isCareerState, type CareerState } from '../src/account/protocol';
import {
  applyUpgrades, buyUpgrade, CAR_PRICES, carWith, fitPart, fittedLevels, isWorks, newCareer, offerPart, removePart, restoreStock, salePrice, UPGRADES, upgradesFor, type BuyResult, type Levels, type Upgrade,
} from '../src/career/career';
import { carClass } from '../src/career/carClass';
import { fitBuild, freezeRace, isRaceSpec, saveBuild } from '../src/career/garage';
import { EN_NAMES } from '../src/i18n';
import type { CarParams } from '../src/physics/params';
import { carSpecs } from '../src/physics/specs';
import { factory, partsOf } from './classBuilds';
import { corner, hp, rough, run, torqueAt } from './partMeasures';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const ok = (r: BuyResult): CareerState => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const part = (id: string) => UPGRADES.find((u) => u.id === id)!;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
const cars = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
const build = (car: string, levels: Levels) => applyUpgrades(factory(car), levels);

/** The step before `u` in its place, or nothing. */
const stepBefore = (u: Upgrade): Levels => Object.fromEntries((u.requires ?? []).filter((id) => part(id).slot === u.slot).map((id) => [id, 1]));

/** `with` is on the car both before and after; `ok` gets both, on the part's first setting, and the part on each of its settings. */
interface Effect {
  with?: Levels;
  ok: (before: CarParams, after: CarParams, settings: CarParams[]) => boolean;
}
// Medium should steady the body compared with the setup it replaces. The best
// setting for slow body motion is the worst for tracking short corrugations.
const coiloverRide: Effect['ok'] = (before, medium, [, soft, hard]) => {
  const dips = rough(medium, 'dips').shake;
  const air = rough(medium, 'washboard').airborne;
  return corner(medium).roll < corner(before).roll &&
    dips < rough(before, 'dips').shake &&
    rough(hard!, 'dips').shake < dips && dips < rough(soft!, 'dips').shake &&
    rough(soft!, 'washboard').airborne < air && air < rough(hard!, 'washboard').airborne &&
    rough(medium).airborne > rough(before).airborne;
};

const quicker = (a: CarParams, b: CarParams) => run(b).to100 < run(a).to100;
const stronger = (a: CarParams, b: CarParams) => hp(b) > hp(a) && run(b).from60to120 < run(a).from60to120;
/** Raises the limiter, which pays with the cams that need the revs. */
const revs = (a: CarParams, b: CarParams) => b.engine.limiterRpm > a.engine.limiterRpm && b.gearbox.upshiftRpm < b.engine.limiterRpm && b.gauges.rpmMax >= b.engine.limiterRpm && run(b).from60to120 < run(a).from60to120;
const lighter = (kg: number, less: number): Effect => ({ ok: (a, b) => b.mass < a.mass && a.mass - b.mass <= less + 0.5 && b.mass > a.mass - kg && quicker(a, b) });
/** A smaller step between first and top. */
const closer = (a: CarParams, b: CarParams) => b.gearbox.ratios[0]! / b.gearbox.ratios.at(-1)! < a.gearbox.ratios[0]! / a.gearbox.ratios.at(-1)!;
const finals: Effect['ok'] = (a, b, [short, normal, long]) =>
  near(short!.gearbox.final, a.gearbox.final * 1.08) && normal!.gearbox.final === a.gearbox.final && near(long!.gearbox.final, a.gearbox.final * 0.92) && b.gearbox.final === short!.gearbox.final;
const brakes: Effect['ok'] = (a, b) => carSpecs(b).hardStops > carSpecs(a).hardStops;

/** A lighter panel `ahead` of the centre of mass or behind it, which moves the other way and down. Not always quicker: a bonnet also takes weight off a front-wheel-drive car's driven wheels. */
const panel = (kg: number, ahead: boolean): Effect => ({
  ok: (a, b) => a.mass - b.mass > kg * 0.6 && a.mass - b.mass <= kg && b.cgHeight < a.cgHeight && carSpecs(b).frontWeight < carSpecs(a).frontWeight === ahead && near(b.wheels[0]!.mount[2] - b.wheels[2]!.mount[2], a.wheelbase),
});

const EFFECTS: Record<string, Effect> = {
  airbox: { ok: stronger },
  raceintake: { ok: stronger },
  sportexhaust2: { ok: (a, b) => stronger(a, b) && b.exhaust?.tip === 'sport' && near(torqueAt(b, 1500), torqueAt(a, 1500)) && (!a.engine.turbo || near(b.engine.turbo!.spool, a.engine.turbo.spool * 0.95)) },
  steelexhaust2: { ok: (a, b) => stronger(a, b) && a.exhaust?.tip === 'sport' && b.exhaust?.tip === 'steel' && b.exhaust.loud > a.exhaust.loud && (!a.engine.turbo || near(b.engine.turbo!.spool, a.engine.turbo.spool * 0.90 / 0.95)) },
  steelexhaust: { ok: (a, b) => stronger(a, b) && b.mass === a.mass - 4 && b.exhaust!.loud > a.exhaust!.loud && a.exhaust?.tip === 'sport' && b.exhaust?.tip === 'steel' },
  raceexhaust: { ok: (a, b) => stronger(a, b) && torqueAt(b, 1500) < torqueAt(a, 1500) && b.exhaust!.tip === 'race' },
  rallycams: { ok: (a, b) => stronger(a, b) && torqueAt(b, 1500) < torqueAt(a, 1500) },
  racecams1: { ok: (a, b) => stronger(a, b) && torqueAt(b, 2500) < torqueAt(a, 2500) && b.gearbox.upshiftRpm >= a.gearbox.upshiftRpm },
  rods: { with: { racecams1: 1 }, ok: revs },
  balanced: { with: { racecams1: 1 }, ok: (a, b) => revs(a, b) && b.engine.inertia < a.engine.inertia },
  raceflywheel: { ok: (a, b) => b.engine.inertia < a.engine.inertia && quicker(a, b) },
  dogbox1: { ok: (a, b) => b.gearbox.shiftTime < a.gearbox.shiftTime && b.gearbox.final === a.gearbox.final && quicker(a, b) },
  sequential1: { ok: (a, b) => b.gearbox.shiftTime < a.gearbox.shiftTime && b.gearbox.final === a.gearbox.final && quicker(a, b) },
  final1: { ok: finals },
  calipers1: { ok: brakes },
  coilovers: { ok: coiloverRide },
  coilovers1: {
    with: { dampers: 1, springs: 1 },
    ok: coiloverRide,
  },
  'seat-sport': lighter(16, 15),
  'seat-pro': lighter(11, 10.5),
  'carbon-bonnet': panel(8, true),
  'carbon-roof': panel(5, false),
  'carbon-lid': panel(4, false),
  turbokit: {
    ok: (a, b, [, low, high]) => stronger(a, b) && torqueAt(b, 1500) < torqueAt(a, 1500) && near(b.mass, a.mass + 20) && hp(low!) < hp(b) && hp(b) < hp(high!) && low!.engine.turbo!.spool < high!.engine.turbo!.spool,
  },
  turbokit2: { with: { rods: 1 }, ok: (a, b, [, soft]) => stronger(a, b) && stronger(a, soft!) && hp(soft!) < hp(b) && b.engine.turbo!.bar > 1.1 },
  lateturbo: { ok: (a, b) => stronger(a, b) && torqueAt(b, 3000) < torqueAt(a, 3000) && b.engine.turbo!.boostRpm > a.engine.turbo!.boostRpm },
  turboratios: { ok: (a, b) => closer(a, b) && b.gearbox.ratios.at(-1) === a.gearbox.ratios.at(-1) && run(b).from60to120 < run(a).from60to120 },
  highcomp1: { ok: (a, b) => stronger(a, b) && torqueAt(b, 2000) > torqueAt(a, 2000) && torqueAt(b, 2000) > torqueAt(build('Ljung 1600 S', { pistons: 1 }), 2000) && b.engine.limiterRpm < build('Ljung 1600 S', { pistons: 1 }).engine.limiterRpm },
  rallyratios: { ok: (a, b) => closer(a, b) && b.gearbox.ratios[0] === a.gearbox.ratios[0] && quicker(a, b) && carSpecs(b).topSpeedKmh < carSpecs(a).topSpeedKmh },
  throttles1: { ok: stronger },
  rearaxle: { ok: (a, _b, [willing, calm]) => corner(willing!, 'gravel', 0).slide > corner(a, 'gravel', 0).slide && corner(calm!, 'gravel', 0).slide < corner(a, 'gravel', 0).slide && corner(willing!, 'gravel', 0).radius < corner(calm!, 'gravel', 0).radius },
  bracing: { ok: (a, b) => near(b.mass, a.mass + 12) && corner(b).roll < corner(a).roll && rough(b).shake < rough(a).shake },
  sequential2: { ok: (a, b) => b.gearbox.shiftTime < a.gearbox.shiftTime && b.gearbox.final === a.gearbox.final && quicker(a, b) },
  final2: { ok: finals },
  pads2: { ok: brakes },
  brakeducts: { ok: brakes },
  bigdiscs2: { ok: brakes },
  camchange: { ok: (a, b, [early, late]) => torqueAt(early!, 5000) > torqueAt(a, 5000) * 1.1 && torqueAt(late!, 5500) < torqueAt(a, 5500) * 0.9 && torqueAt(early!, 4500) < torqueAt(a, 4500) && hp(b) === hp(a) && run(early!).from60to120 <= run(a).from60to120 && run(a).from60to120 < run(late!).from60to120 },
  highcomp2: { ok: (a, b) => stronger(a, b) && torqueAt(b, 2000) > torqueAt(a, 2000) },
  tunedintake: { with: { racecams: 1 }, ok: (a, b) => stronger(a, b) && torqueAt(b, 2500) < torqueAt(a, 2500) },
  highrevheaders: { with: { racecams: 1 }, ok: (a, b) => stronger(a, b) && torqueAt(b, 2500) < torqueAt(a, 2500) },
  coolpack: { ok: (a, b) => stronger(a, b) && torqueAt(b, 6500) > torqueAt(a, 6500) * 1.05 && near(b.mass, a.mass + 8) },
  quickrack2: { ok: (a, b) => carSpecs(b).turnIn < carSpecs(a).turnIn && corner(b).radius < corner(a).radius },
  smallturbo: { ok: (a, b) => quicker(a, b) && hp(b) < hp(a) && b.engine.turbo!.boostRpm < a.engine.turbo!.boostRpm && carSpecs(b).topSpeedKmh < carSpecs(a).topSpeedKmh },
  bootbattery: { ok: (a, b) => near(b.mass, a.mass - 12) && quicker(a, b) && corner(b).roll < corner(a).roll && carSpecs(b).frontWeight < carSpecs(a).frontWeight && near(b.wheels[0]!.mount[2] - b.wheels[2]!.mount[2], a.wheelbase) },
  scoopduct: { ok: (a, b) => stronger(a, b) && b.aero.cdA > a.aero.cdA },
  roughsuspension: {
    ok: (a, b) => {
      const air = rough(b).airborne;
      return air < rough(a).airborne * 0.8 && corner(b).roll > corner(a).roll &&
        air < rough(build('Sora 2.0 Turbo', { coilovers: 2 })).airborne &&
        rough(b, 'washboard').airborne < rough(a, 'washboard').airborne;
    },
  },
  // On the throttle: hard holds a tighter line than the car as sold, soft a wider one with less slide. The gain is small.
  reardiff2: {
    ok: (a, _b, [hard, soft]) => {
      const [stock, h, s] = [a, hard!, soft!].map((p) => corner(p, 'gravel', 1)) as [ReturnType<typeof corner>, ReturnType<typeof corner>, ReturnType<typeof corner>];
      return h.radius < stock.radius && stock.radius < s.radius && s.slide < stock.slide && stock.slide < h.slide && JSON.stringify(hard!.diff) === JSON.stringify(a.diff);
    },
  },
  wingangle: { ok: (a, _b, [steep, flat]) => corner(steep!, 'gravel', 1).slide < corner(a, 'gravel', 1).slide && corner(flat!, 'gravel', 1).slide > corner(a, 'gravel', 1).slide && carSpecs(steep!).topSpeedKmh < carSpecs(a).topSpeedKmh && carSpecs(flat!).topSpeedKmh > carSpecs(a).topSpeedKmh },
};

// 1. Before and after, for every part and every car it fits.
{
  const baseline = JSON.parse(readFileSync(new URL('../tools/garageBaseline.json', import.meta.url), 'utf8')) as Record<string, { partPrices: Record<string, number> }>;
  const known = new Set(Object.values(baseline).flatMap((c) => Object.keys(c.partPrices)));
  // Also exercise the original class 2 coilovers alongside the new class 1 set.
  const tested = UPGRADES.filter((u) => !known.has(u.id) || u.id === 'coilovers');
  const missing = tested.filter((u) => !EFFECTS[u.id]).map((u) => u.id);
  const dead = Object.keys(EFFECTS).filter((id) => !tested.some((u) => u.id === id));
  check('every new part has a test of what it does', !missing.length && !dead.length, [...missing, ...dead].join(', ') || `${tested.length} parts`);
  for (const u of tested) {
    const effect = EFFECTS[u.id];
    if (!effect) continue;
    const on = cars.filter((car) => upgradesFor(car).includes(u));
    const before = (car: string) => build(car, { ...effect.with, ...stepBefore(u) });
    const after = (car: string, level: number) => build(car, { ...effect.with, [u.id]: level });
    const wrong = on.filter((car) => !effect.ok(before(car), after(car, 1), (u.settings ?? [null]).map((_, i) => after(car, i + 1))));
    const [a, b] = [before(on[0]!), after(on[0]!, 1)];
    const [ra, rb] = [run(a), run(b)];
    check(`${u.id}: does what it says`, on.length > 0 && !wrong.length, wrong.join(', ') || `${on[0]}: ${hp(a).toFixed(0)} → ${hp(b).toFixed(0)} hp, 0–100 ${ra.to100.toFixed(2)} → ${rb.to100.toFixed(2)} s${on.length > 1 ? `, and ${on.length - 1} more` : ''}`);
    if (!EN_NAMES[u.name] || !u.effect || u.settings?.some((s) => !s.name || !s.effect)) check(`${u.id}: named and described`, false, u.name);
  }
}

// 2. The automatic gearbox with every engine there is, on loose and hard ground.
{
  const hunts: string[] = [];
  let driven = 0;
  for (const car of cars) {
    const all = partsOf(car);
    const engines: Levels[] = [all, ...upgradesFor(car).filter((u) => u.group === 'Motor' || u.slot === 'gearbox' || u.slot === 'final' || u.slot === 'ratios').flatMap((u) => (u.settings ?? [null]).map((_, i) => ({ [u.id]: i + 1 })))];
    for (const levels of engines)
      for (const surface of ['gravel', 'asphalt'] as const) {
        const r = run(build(car, levels), surface, 25);
        driven++;
        if (r.down || r.gear < 4 || !(r.to100 > 0)) hunts.push(`${car} ${Object.keys(levels).join('+')} on ${surface}: ${r.down} down, gear ${r.gear}`);
      }
  }
  check('automatic: never shifts down at full throttle, and gets to the high gears', !hunts.length, hunts.slice(0, 5).join('; ') || `${driven} runs`);
}

// 3. The 240 GL's turbo kit.
{
  const GL = 'Kvarn 240 GL';
  const start: CareerState = { ...newCareer(), money: 1_000_000, garage: { [GL]: { ...carWith(GL, []), metres: 81_500 } } };
  const now = (c: CareerState) => build(GL, fittedLevels(c, GL));
  const club = ['headers1', 'twincarbs', 'racecams1', 'exhaust', 'pistons'].reduce((c, id) => ok(buyUpgrade(c, GL, id)), start);
  const offer = offerPart(club, GL, 'turbokit')!;
  check('turbo kit: the offer says what comes off, and changes nothing', offer.replaces.map((u) => u.id).sort().join() === 'headers1,racecams1,twincarbs' && !club.garage[GL]!.fitted.turbokit && offer.price === 30_000, offer.replaces.map((u) => u.id).join(', '));
  const blown = ok(saveBuild(ok(saveBuild(ok(buyUpgrade(club, GL, 'turbokit')), GL, 'Turbo')), GL, 'Turbo'));
  const { fitted, owned } = blown.garage[GL]!;
  check('turbo kit: they come off but stay owned', !fitted.headers && !fitted.induction && !fitted.cams && ['headers1', 'twincarbs', 'cams', 'rallycams', 'racecams1'].every((id) => owned.includes(id)) && fitted.exhaust === 'exhaust', Object.values(fitted).join(', '));
  check('turbo kit: the other parts see a turbo engine', now(blown).engine.turbo!.spool < build(GL, { turbokit: 1 }).engine.turbo!.spool, 'the exhaust makes it spool faster');
  const back = ok(fitPart(blown, GL, 'racecams1'));
  check('turbo kit: the hottest cams back on takes the turbo off, for free', !back.garage[GL]!.fitted.turbokit && !now(back).engine.turbo && back.money === blown.money && back.garage[GL]!.owned.includes('turbokit'), 'no boost left');
  const off = ok(removePart(blown, GL, 'turbokit'));
  const stock = ok(restoreStock(blown, GL));
  check('turbo kit: off or back to original leaves no boost', !now(off).engine.turbo && JSON.stringify(now(stock)) === JSON.stringify(factory(GL)) && stock.garage[GL]!.metres === 81_500 && salePrice(stock, GL) === salePrice(blown, GL), 'the same car as new');
  check('turbo kit: a saved build puts it back', JSON.stringify(now(ok(fitBuild(stock, GL, 'Turbo')))) === JSON.stringify(now(blown)), 'free');
  const weak = build(GL, { turbokit2: 1 });
  const strong = [build(GL, { turbokit2: 1, rods: 1 }), build(GL, { turbokit2: 1, balanced: 1 })];
  check('extreme kit: high boost only with a strong bottom end', near(weak.engine.turbo!.bar, 0.8) && build(GL, { turbokit2: 1, pistons: 1 }).engine.turbo!.bar === weak.engine.turbo!.bar && strong.every((p) => p.engine.turbo!.bar > 1.2 && hp(p) > hp(weak) * 1.15), `${hp(weak).toFixed(0)}, with rods ${hp(strong[0]!).toFixed(0)}, balanced ${hp(strong[1]!).toFixed(0)} hp`);
  const direct = offerPart(start, GL, 'turbokit2')!;
  check('extreme kit: bought at once it brings the first step, all or nothing', direct.buy.map((b) => b.part.id).join() === 'turbokit,turbokit2' && direct.price === 48_000 && buyUpgrade({ ...start, money: 47_999 }, GL, 'turbokit2') === 'poor', `${direct.price} kr`);
  check('turbo kit: only for the 240 GL', cars.every((car) => upgradesFor(car).some((u) => u.id === 'turbokit') === (car === GL)), GL);
  // An altered save with both a turbo and what it rules out: one build for the preview, the physics and the class.
  const both = { ...blown, garage: { [GL]: { ...blown.garage[GL]!, fitted: { ...fitted, headers: 'headers1' } } } };
  check('turbo kit: an altered save drives without what it rules out, and can\'t race with it', isCareerState(both) && !fittedLevels(both, GL).headers1 && !build(GL, { turbokit: 1, headers1: 1 }).fitted!.includes('headers1') && isRaceSpec(freezeRace(blown, GL)) && !isRaceSpec({ ...freezeRace(blown, GL)!, parts: { turbokit: 1, headers1: 1 } }), 'one rule everywhere');
}

// 4. What replaces what, besides the places.
{
  const start: CareerState = { ...newCareer(), money: 1_000_000, garage: { 'Ljung 1600 S': carWith('Ljung 1600 S', ['springs', 'dampers']) } };
  const L = 'Ljung 1600 S';
  const legs = ok(buyUpgrade(start, L, 'coilovers1'));
  const springs = ok(fitPart(legs, L, 'springs'));
  check('coilovers: take the place of springs and dampers, and give it back', offerPart(start, L, 'coilovers1')!.replaces.map((u) => u.id).join() === 'dampers,springs' && Object.values(legs.garage[L]!.fitted).join() === 'coilovers1' && Object.values(springs.garage[L]!.fitted).join() === 'springs', 'never both');
  const box = build(L, { gearbox: 1, dogbox1: 1, sequential1: 1 }).gearbox;
  check('gearbox: the steps don\'t add up', near(box.shiftTime, factory(L).gearbox.shiftTime * 0.4), `${(box.shiftTime * 1000).toFixed(0)} ms`);
}

// 5. Every car's fastest build stays a car of its kind: heavier than its bare self, on the driven wheels it had.
{
  const odd = cars.filter((car) => {
    const [a, b] = [factory(car), build(car, partsOf(car))];
    return b.mass < a.mass * 0.88 || (b.frontShare === 0) !== (a.frontShare === 0) || !!a.centerDiff !== !!b.centerDiff || carClass(car, partsOf(car)).points <= carClass(car, {}).points;
  });
  check('fully built: at most 12 % lighter, and the same drivetrain', !odd.length, odd.join(', ') || cars.map((car) => `${car} ${build(car, partsOf(car)).mass.toFixed(0)} kg`).join(', '));
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll part tests passed');
