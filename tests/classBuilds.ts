/**
 * Cars to calibrate and test the competition class with (tools/classTable.ts, tests/carClass.test.ts): every car as sold
 * and with today's parts, and made-up builds past the catalogue, since the extreme parts of the garage plan do not exist yet.
 */

import { applyUpgrades, isWorks, tierOf, upgradesFor, type Levels, type Tier } from '../src/career/career';
import { CARS, type CarParams } from '../src/physics/params';

export interface TestBuild {
  car: string;
  build: string;
  base: Tier;
  params: CarParams;
  /** Made up here: no player can build it with today's parts. */
  madeUp: boolean;
}

export const factory = (name: string): CarParams => CARS.find((m) => m.make().name === name)!.make();

/** Each fitted part on the setting that gives the most power, or its first. */
const FASTEST: Levels = { ecu: 3, wastegate: 3 };
export const partsOf = (car: string, keep: (group: string, id: string) => boolean = () => true): Levels => {
  const levels: Levels = {};
  const slots = new Map<string, string>();
  for (const u of upgradesFor(car)) {
    if (!keep(u.group, u.id)) continue;
    const before = slots.get(u.slot);
    if (before) delete levels[before];
    slots.set(u.slot, u.id);
    levels[u.id] = FASTEST[u.id] ?? 1;
  }
  return levels;
};

export const scaled = (p: CarParams, power: number, kg = 0): CarParams => {
  const k = (p.mass - kg) / p.mass;
  return { ...p, mass: p.mass - kg, inertia: p.inertia.map((i) => i * k) as CarParams['inertia'], engine: { ...p.engine, curveNm: p.engine.curveNm.map((nm) => nm * power) } };
};
export const turbocharged = (p: CarParams): CarParams => ({ ...p, engine: { ...p.engine, turbo: { spool: 0.5, boostRpm: 3500, offBoost: 0.55, antilag: 0, bar: 1.2 } } });
/** Four-wheel drive with the Sora's split and centre diff. */
const awd = (p: CarParams): CarParams => ({ ...p, frontShare: factory('Sora 2.0 Turbo').frontShare, centerDiff: factory('Sora 2.0 Turbo').centerDiff });

const GL = 'Kvarn 240 GL';
const full = (car: string) => applyUpgrades(factory(car), partsOf(car));

export function testBuilds(): TestBuild[] {
  const out: TestBuild[] = [];
  const add = (car: string, build: string, params: CarParams, madeUp = false) => out.push({ car, build, base: tierOf(car), params, madeUp });
  for (const car of CARS.map((m) => m.make().name)) {
    add(car, 'as sold', applyUpgrades(factory(car), {}));
    if (isWorks(car)) continue;
    add(car, 'engine parts', applyUpgrades(factory(car), partsOf(car, (g) => g === 'Motor')));
    const tyres = (id: string) => id === 'rallytyres' || id === 'gravelslicks';
    add(car, 'tyres', applyUpgrades(factory(car), partsOf(car, (_, id) => tyres(id))));
    add(car, 'all but engine and tyres', applyUpgrades(factory(car), partsOf(car, (g, id) => g !== 'Motor' && !tyres(id))));
    add(car, 'every part', full(car));
  }
  // Past the catalogue: what the extreme parts may bring.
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
