/**
 * Cars to calibrate and test the competition class with (tools/classTable.ts, tests/carClass.test.ts): every car as sold
 * and with the parts there were when the class was worked out, made-up builds past them, and what the deeper parts that
 * came after (docs/garage/07.md) make of each road car.
 */

import { readFileSync } from 'node:fs';
import { classPoints } from '../src/career/carClass';
import { applyUpgrades, carWith, isWorks, tierOf, upgradesFor, type Levels, type Tier } from '../src/career/career';
import { CARS, type CarParams } from '../src/physics/params';

export interface TestBuild {
  car: string;
  build: string;
  base: Tier;
  params: CarParams;
  /** Made up here: no player can build it. */
  madeUp: boolean;
  /** The parts of a build made of docs/garage/07.md's. */
  levels?: Levels;
}

export const factory = (name: string): CarParams => CARS.find((m) => m.make().name === name)!.make();

/** Each fitted part on the setting that gives the most power, or its first. */
const FASTEST: Levels = { ecu: 3, wastegate: 3 };
/** Every part there is for the car as far as they go together: the highest step in each place. */
export const partsOf = (car: string, keep: (group: string, id: string) => boolean = () => true): Levels => {
  const ids = upgradesFor(car).filter((u) => keep(u.group, u.id)).map((u) => u.id);
  return Object.fromEntries(Object.values(carWith(car, ids).fitted).map((id) => [id, FASTEST[id] ?? 1]));
};

export const scaled = (p: CarParams, power: number, kg = 0): CarParams => {
  const k = (p.mass - kg) / p.mass;
  return { ...p, mass: p.mass - kg, inertia: p.inertia.map((i) => i * k) as CarParams['inertia'], engine: { ...p.engine, curveNm: p.engine.curveNm.map((nm) => nm * power) } };
};
export const turbocharged = (p: CarParams): CarParams => ({ ...p, engine: { ...p.engine, turbo: { spool: 0.5, boostRpm: 3500, offBoost: 0.55, antilag: 0, bar: 1.2 } } });
/** Four-wheel drive with the Sora's split and centre diff. */
const awd = (p: CarParams): CarParams => ({ ...p, frontShare: factory('Sora 2.0 Turbo').frontShare, centerDiff: factory('Sora 2.0 Turbo').centerDiff });

const GL = 'Kvarn 240 GL';
/** The parts each car had before docs/garage/07.md: what the first builds are made of, so their measured times still hold. */
const BEFORE = JSON.parse(readFileSync(new URL('../tools/garageBaseline.json', import.meta.url), 'utf8')) as Record<string, { partPrices: Record<string, number> }>;
const oldParts = (car: string, keep: (group: string, id: string) => boolean = () => true) => partsOf(car, (g, id) => id in BEFORE[car]!.partPrices && keep(g, id));
const full = (car: string) => applyUpgrades(factory(car), oldParts(car));

/** The 240 GL's real way up: the parts it had before the garage was rebuilt, and what then makes it an extreme build. */
export const CLUB = ['airfilter', 'exhaust', 'racecat', 'headers1', 'cams', 'pistons', 'gearbox', 'welded', 'bigdiscs', 'dampers', 'springs', 'arb', 'rallytyres', 'flywheel1', 'bigblock', 'quickrack', 'stripped', 'lightpanels'];
export const EXTREME = ['turbokit2', 'balanced', 'raceexhaust', 'seat-pro'];
const fittedWith = (car: string, ids: string[]): Levels => Object.fromEntries(Object.values(carWith(car, ids).fitted).map((id) => [id, FASTEST[id] ?? 1]));

/** The builds docs/garage/07.md compares: the cheapest part that makes the car faster, every part there is, and ways to set or vary that. */
function deepBuilds(car: string): Record<string, Levels> {
  const all = partsOf(car);
  const { final1: _a, final2: _b, ...normal } = all;
  const final = car === 'Hoshi 2.0 4WD' ? undefined : all.final1 ? 'final1' : 'final2';
  const without = (id: string, instead: Levels = {}) => {
    const { [id]: _, ...rest } = normal;
    return { ...rest, ...instead };
  };
  const quicker = upgradesFor(car).filter((u) => !u.requires && classPoints(applyUpgrades(factory(car), { [u.id]: 1 })) > classPoints(factory(car)));
  const cheapest = quicker.reduce((a, b) => (b.price < a.price ? b : a));
  return {
    'cheapest quicker part': { [cheapest.id]: 1 },
    'all parts': all,
    ...(final && { 'all parts, normal final': normal, 'all parts, long final': { ...normal, [final]: 3 } }),
    ...(all.welded && { 'all parts, limited-slip diff': without('welded', { lsd: 1 }) }),
    ...(all.coilovers1 && { 'all parts, soft coilovers': { ...normal, coilovers1: 2 } }),
    ...(all.coilovers && { 'all parts, soft coilovers': { ...normal, coilovers: 2 } }),
    ...(all.lateturbo && { 'all parts, factory turbo': without('lateturbo') }),
    ...(all.smallturbo && { 'all parts, factory turbo': without('smallturbo') }),
    ...(all.balanced && car === 'Ljung 1600 S' && { 'all parts, high compression': without('balanced', { highcomp1: 1 }) }),
    ...(car === 'Sora 2.0 Turbo' && { 'all parts, rough-road suspension': without('coilovers', { roughsuspension: 1 }) }),
    ...(all.reardiff2 && { 'all parts, soft rear diff': { ...normal, reardiff2: 2 } }),
    ...(all.turbokit2 && {
      'all parts, moderate boost': { ...normal, turbokit2: 2 },
      'all parts, naturally aspirated': partsOf(car, (_, id) => !/^(turbokit2?|final1)$/.test(id)),
      'turbo kit alone': { turbokit: 1 },
      'extreme kit, balanced': { turbokit2: 1, balanced: 1 },
      'club car': fittedWith(car, CLUB),
      'club car, extreme': fittedWith(car, [...CLUB, ...EXTREME]),
    }),
  };
}

export function testBuilds(): TestBuild[] {
  const out: TestBuild[] = [];
  const add = (car: string, build: string, params: CarParams, madeUp = false) => out.push({ car, build, base: tierOf(car), params, madeUp });
  for (const car of CARS.map((m) => m.make().name)) {
    add(car, 'as sold', applyUpgrades(factory(car), {}));
    if (isWorks(car)) continue;
    add(car, 'engine parts', applyUpgrades(factory(car), oldParts(car, (g) => g === 'Motor')));
    const tyres = (id: string) => id === 'rallytyres' || id === 'gravelslicks';
    add(car, 'tyres', applyUpgrades(factory(car), oldParts(car, (_, id) => tyres(id))));
    add(car, 'all but engine and tyres', applyUpgrades(factory(car), oldParts(car, (g, id) => g !== 'Motor' && !tyres(id))));
    add(car, 'every part', full(car));
    for (const [build, levels] of Object.entries(deepBuilds(car))) out.push({ car, build, base: tierOf(car), params: applyUpgrades(factory(car), levels), madeUp: false, levels });
  }
  // Past the parts of the time: what the extreme ones could bring.
  for (const power of [1.2, 1.4, 1.6, 1.8, 2]) add(GL, `every part, turbo, power x${power}, -100 kg`, scaled(turbocharged(full(GL)), power, 100), true);
  for (const car of ['Corbeau 5 1.6 GTi', 'Kvarn 240 Turbo', 'Bayern 3 Sport']) add(car, 'every part, power x1.4, -80 kg', scaled(full(car), 1.4, 80), true);
  // One property at a time, to tell what each is worth.
  for (const car of [GL, 'Kaze 1.8 R', 'Sora 2.0 Turbo']) {
    const p = factory(car);
    for (const power of [0.7, 1.3, 1.6, 2]) add(car, `power x${power}`, scaled(p, power), true);
    add(car, '-150 kg', scaled(p, 1, 150), true);
    add(car, 'grip +6%', { ...p, gripScale: p.gripScale * 1.06 }, true);
    add(car, 'shift time x0.4', { ...p, gearbox: { ...p.gearbox, shiftTime: p.gearbox.shiftTime * 0.4 } }, true);
    if (p.centerDiff) {
      add(car, 'rear-wheel drive', { ...p, frontShare: 0, centerDiff: undefined }, true);
      add(car, 'anti-lag', { ...p, engine: { ...p.engine, turbo: { ...p.engine.turbo!, antilag: 0.8 } } }, true);
      add(car, 'spool x0.4', { ...p, engine: { ...p.engine, turbo: { ...p.engine.turbo!, spool: p.engine.turbo!.spool * 0.4 } } }, true);
    } else for (const power of [1, 1.6, 2]) add(car, `four-wheel drive, power x${power}`, scaled(awd(p), power), true);
  }
  return out;
}
