/**
 * `npx tsx tools/partsTable.ts`: the tables in docs/garage/07.md. Each part of it before and after (as tests/parts.test.ts
 * tries them), the final drives, and every road car's cheapest, dearest and fastest tested build. The builds' stage times
 * are those tools/classTable.ts --measure has saved.
 */

import { readFileSync } from 'node:fs';
import { applyUpgrades, UPGRADES, upgradesFor, type Levels, type Upgrade } from '../src/career/career';
import { carClass } from '../src/career/carClass';
import { EN_NAMES } from '../src/i18n';
import type { CarParams } from '../src/physics/params';
import { carSpecs } from '../src/physics/specs';
import { factory, testBuilds } from '../tests/classBuilds';
import { corner, hp, rough, run } from '../tests/partMeasures';

const json = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as never;
const known = new Set(Object.values(json('./garageBaseline.json') as Record<string, { partPrices: object }>).flatMap((c) => Object.keys(c.partPrices)));
const times = json('./classTimes.json') as Record<string, { times: Record<string, number | null> }>;
const part = (id: string) => UPGRADES.find((u) => u.id === id)!;
const kr = (n: number) => n.toLocaleString('en-US');
const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const cars = [...new Set(testBuilds().filter((b) => b.levels).map((b) => b.car))];

/** What the parts cost with every step they need. */
function price(levels: Levels): number {
  const ids = new Set<string>();
  const add = (id: string) => {
    ids.add(id);
    part(id).requires?.forEach(add);
  };
  Object.keys(levels).forEach(add);
  return [...ids].reduce((sum, id) => sum + part(id).price, 0);
}

/** Only what the part changes, before → after. */
function effect(a: CarParams, b: CarParams, group: string): string {
  const out: string[] = [];
  const show = (name: string, f: (p: CarParams) => number, digits: number, unit = '') => {
    const [x, y] = [f(a).toFixed(digits), f(b).toFixed(digits)];
    if (x !== y) out.push(`${name} ${x} → ${y}${unit}`);
  };
  const [ca, cb] = [corner(a, 'gravel', 1), corner(b, 'gravel', 1)];
  const [ra, rb] = [rough(a), rough(b)];
  const [sa, sb] = [carSpecs(a), carSpecs(b)];
  const of = <T>(x: T, y: T, f: (t: T) => number) => (p: CarParams) => f(p === a ? x : y);
  show('power', hp, 0, ' hp');
  show('weight', (p) => p.mass, 0, ' kg');
  show('0–100', (p) => run(p).to100, 2, ' s');
  show('60–120', (p) => run(p).from60to120, 2, ' s');
  show('top speed', of(sa, sb, (s) => s.topSpeedKmh), 0, ' km/h');
  show('hard stops', of(sa, sb, (s) => s.hardStops), 0);
  if (/Fjädring|Kaross|Drivlina/.test(group)) {
    show('lean', (p) => corner(p).roll, 2, '°');
    show('radius on the throttle', of(ca, cb, (c) => c.radius), 1, ' m');
    show('slide on the throttle', of(ca, cb, (c) => c.slide), 0, '°');
    show('wheels off a rough road', of(ra, rb, (r) => r.airborne), 1, ' %');
  }
  return out.join(', ');
}

const rows = UPGRADES.filter((u) => !known.has(u.id)).flatMap((u: Upgrade) => {
  const on = cars.filter((car) => upgradesFor(car).includes(u));
  const car = on[0]!;
  const steps = (u.requires ?? []).filter((id) => part(id).slot === u.slot);
  const extra: Levels = u.id === 'turbokit2' ? { rods: 1 } : u.id === 'coilovers1' ? { dampers: 1, springs: 1 } : /^(rods|balanced)$/.test(u.id) ? { racecams1: 1 } : /^(tunedintake|highrevheaders)$/.test(u.id) ? { racecams: 1 } : {};
  const before = applyUpgrades(factory(car), { ...extra, ...Object.fromEntries(steps.map((id) => [id, 1])) });
  return (u.settings ?? [null]).map((_, i) => [
    i ? '' : `\`${u.id}\` ${EN_NAMES[u.name]}`, i ? '' : `\`${u.slot}\`${u.step ? ` ${u.step}` : ''}`, i ? '' : kr(u.price), i ? '' : on.length === cars.length ? 'all' : on.map((c) => c.split(' ')[0] + (/240 (GL|Turbo)/.exec(c)?.[0].slice(3) ?? '')).join(', '),
    u.settings ? i + 1 : '–', effect(before, applyUpgrades(factory(car), { ...extra, [u.id]: i + 1 }), u.group) || 'nothing of these',
  ]);
});
console.log('### Before and after\n');
console.log(table(['Part', 'Place, step', 'Price (kr)', 'Cars', 'Setting', 'On the first of them, against the step before'], rows));

console.log('\n### Final drives\n');
console.log(
  table(
    ['Car', 'As sold', 'Short', 'Long'],
    cars.map((car) => {
      const id = ['final1', 'final2', 'shortfinal'].find((x) => upgradesFor(car).some((u) => u.id === x))!;
      const cell = (levels: Levels) => {
        const p = applyUpgrades(factory(car), levels);
        return `${p.gearbox.final.toFixed(2)}, ${carSpecs(p).topSpeedKmh.toFixed(0)} km/h`;
      };
      return [car, cell({}), cell({ [id]: 1 }), id === 'shortfinal' ? '–' : cell({ [id]: 3 })];
    }),
  ),
);

console.log('\n### Builds\n');
const builds = testBuilds().filter((b) => !b.madeUp && (b.levels || b.build === 'as sold')).map((b) => ({ ...b, levels: b.levels ?? {}, t: times[`${b.car} | ${b.build}`]?.times ?? {} }));
/** Those of docs/garage/04a.md; the file has more, that only check the class. */
const STAGES = ['Vikmanstorp', 'Nya Larsbo', 'Näs', 'Vinsätter', 'Klickesta', 'Rickleån', 'Hemlinge', 'Valsfäboda'];
/** Per cent quicker (negative) than the car as sold, on average over the stages; NaN if it left the road on one. */
const pace = (b: (typeof builds)[number]) => {
  const ref = builds.find((x) => x.car === b.car && x.build === 'as sold')!;
  return (STAGES.reduce((sum, s) => sum + Math.log((b.t[s] ?? NaN) / ref.t[s]!), 0) / STAGES.length) * 100;
};
const cell = (b: (typeof builds)[number]) => {
  const { tier, points } = carClass(b.car, b.levels);
  const p = b.params;
  return `${b.build}${b.build === 'cheapest quicker part' ? ` (\`${Object.keys(b.levels)[0]}\`)` : ''}: ${kr(price(b.levels))} kr, ${hp(p).toFixed(0)} hp, ${p.mass.toFixed(0)} kg, class ${tier} (${points}), ${pace(b).toFixed(1)} %`;
};
console.log(
  table(
    ['Car', 'As sold', 'Cheapest', 'Dearest', 'Fastest'],
    cars.map((car) => {
      const own = builds.filter((b) => b.car === car);
      const sold = own.find((b) => b.build === 'as sold')!;
      const paid = own.filter((b) => b !== sold);
      const [cheap, dear] = [paid.reduce((a, b) => (price(b.levels) < price(a.levels) ? b : a)), paid.reduce((a, b) => (price(b.levels) > price(a.levels) ? b : a))];
      const fast = paid.filter((b) => !Number.isNaN(pace(b))).reduce((a, b) => (pace(b) < pace(a) ? b : a));
      return [car, `${hp(sold.params).toFixed(0)} hp, ${sold.params.mass.toFixed(0)} kg, class ${carClass(car, {}).tier} (${carClass(car, {}).points})`, cell(cheap), cell(dear), cell(fast)];
    }),
  ),
);
console.log('\n### Every tested build\n');
console.log(table(['Car', 'Build', 'Price (kr)', 'Power (hp)', 'Weight (kg)', 'Class', 'Points', 'Stage time (%)'], builds.map((b) => [b.car, b.build, kr(price(b.levels)), hp(b.params).toFixed(0), b.params.mass.toFixed(0), carClass(b.car, b.levels).tier, carClass(b.car, b.levels).points, pace(b).toFixed(1)])));
