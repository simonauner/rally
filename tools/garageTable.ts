/**
 * `npx tsx tools/garageTable.ts`: prints what the garage offers each car today, as the Markdown tables in
 * docs/garage/01.md. With `--baseline` it prints tools/garageBaseline.json instead: the cars' values before the garage
 * is rebuilt, which tests/garageBaseline.test.ts holds old purchases to. Never regenerate that file to make the test pass.
 */
import { applyUpgrades, CAR_PRICES, fittedLevels, isWorks, migrateCareer, tierOf, upgradesFor, UPGRADES, type Levels, type Upgrade } from '../src/career/career';
import { JOINED } from '../src/career/weekly';
import { CARS, type CarParams } from '../src/physics/params';
import { carSpecs } from '../src/physics/specs';

/**
 * Whether each turbo car has an intercooler from the factory, and what that rests on: CarParams has no such field.
 * `form` is the homologation form of the original in that version, read; docs/garage/01.md has the numbers and what is open.
 */
const INTERCOOLER: Record<string, string> = {
  'Kvarn 240 Turbo': 'no (form)',
  'Henry Mesa 2.0 Turbo 4x4': 'yes, air to air (form)',
  'Hoshi 2.0 4WD': 'yes, water-cooled (form)',
  'Sora 2.0 Turbo': 'yes, air to air (form, the coupé by inference)',
  'Arashi III 2.0 Turbo': 'yes, air to air (form)',
  'Henry Mesa 2.0 4x4 Rally': 'yes, air to air (form)',
  'Hoshi 2.0 4WD Rally': 'yes, water-cooled (form, maker)',
  'Volpe 2.0 Turbo 16V Rally': 'yes, air to air (form)',
  'Brenner 5T Coupé Rally': 'yes, air to air (press of the time)',
  'Sora II 2.0 Rally': 'yes, type not confirmed (enthusiasts)',
  'Henry Lens 2.0 Rally': 'yes, air to air (published data sheet)',
  'Corbeau 6 2.0 Rally': 'yes, air to air (form)',
};

const levels = (u: Upgrade) => Array.from({ length: u.settings?.length ?? 1 }, (_, i) => i + 1);
/** What the build drives, sounds and looks like, without the list of parts (which also decides the decals). */
const outcome = (p: CarParams, build: Levels) => JSON.stringify({ ...applyUpgrades(p, build), fitted: undefined });
const product = (xs: number[]) => xs.reduce((a, b) => a * b, 1);

function survey(p: CarParams) {
  const works = isWorks(p.name);
  const parts = upgradesFor(p.name);
  /** What the car drives with if its save says these parts, all put on. */
  const saved = (ids: string[]) => fittedLevels(migrateCareer({ money: 0, garage: { [p.name]: { upgrades: Object.fromEntries(ids.map((id) => [id, 1])) } } }), p.name);
  /** The parts it comes with, at the levels they start on. */
  const factory = saved([]);
  // Parts for the same place take each other's: at most one of them is on the car.
  const places = [...new Set(parts.map((u) => u.slot))].map((slot) => parts.filter((u) => u.slot === slot));
  // A works car's parts can be set but not taken off.
  const states = (us: Upgrade[]): Levels[] => [...(works ? [] : [{}]), ...us.flatMap((u) => levels(u).map((level) => ({ [u.id]: level })))];

  const full = works ? factory : saved(parts.map((u) => u.id));
  // The same parts with the engine's settings at most power.
  const strongest = parts.filter((u) => u.group === 'Motor' && u.settings && full[u.id]).reduce((build, u) => {
    const kw = (level: number) => peakKw(applyUpgrades(p, { ...build, [u.id]: level }));
    return { ...build, [u.id]: levels(u).reduce((best, level) => (kw(level) > kw(best) ? level : best)) };
  }, full);
  return {
    works, parts, factory, full, strongest,
    shared: places.filter((us) => us.length > 1),
    // More than there are where a part rules out one in another place.
    atMost: parts.some((u) => u.excludes),
    combinations: product(places.map((us) => states(us).length)),
    unique: product(places.map((us) => new Set(states(us).map((x) => outcome(p, { ...factory, ...x }))).size)),
  };
}

const specs = new Map<string, ReturnType<typeof carSpecs>>();
const specsOf = (p: CarParams) => {
  const key = JSON.stringify(p);
  if (!specs.has(key)) specs.set(key, carSpecs(p));
  return specs.get(key)!;
};
const peakKw = (p: CarParams) => specsOf(p).powerKw;

const cars = CARS.map((m) => m.make());
const shared = new Map(UPGRADES.map((u) => [u.id, cars.filter((p) => upgradesFor(p.name).includes(u)).length]));
const kr = (n: number) => n.toLocaleString('en-US');
const hp = (kw: number) => Math.round(kw * 1.36);
const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

function markdown() {
  const out = [`Catalogue: ${UPGRADES.filter((u) => u.set === 1).length} parts in set 1 and ${UPGRADES.filter((u) => u.set === 2).length} in set 2.`];
  for (const released of [true, false]) {
    const own = cars.filter((p) => (JOINED[p.name] !== Infinity) === released).map((p) => ({ p, s: survey(p) }));
    out.push(
      `### ${released ? 'Released' : 'Not released'}`,
      table(
        ['Car', 'Class', 'Price (kr)', 'Parts', 'With settings', 'All parts (kr)', 'Weight (kg)', 'Power (hp)', 'Torque (Nm)', 'Combinations', 'Different cars'],
        own.map(({ p, s }) => {
          const [a, b, c] = [p, applyUpgrades(p, s.full), applyUpgrades(p, s.strongest)];
          return [
            p.name, tierOf(p.name), kr(CAR_PRICES[p.name]!), s.works ? `${s.parts.length} built in` : s.parts.length, s.parts.filter((u) => u.settings).length,
            s.works ? '–' : kr(s.parts.reduce((sum, u) => sum + u.price, 0)), `${a.mass} → ${b.mass.toFixed(0)}`,
            `${hp(peakKw(a))} → ${hp(peakKw(b))}${peakKw(c) > peakKw(b) ? ` (${hp(peakKw(c))})` : ''}`,
            `${Math.round(specsOf(a).torqueNm)} → ${Math.round(specsOf(b).torqueNm)}`, `${s.atMost ? '≤ ' : ''}${kr(s.combinations)}`, `${s.atMost ? '≤ ' : ''}${kr(s.unique)}`,
          ];
        }),
      ),
      table(
        ['Car', 'Parts no other car takes', 'Parts for the same place', 'Boost (bar)', 'Intercooler from the factory', 'Built-in parts (setting)'],
        own.map(({ p, s }) => {
          if (!!p.engine.turbo !== p.name in INTERCOOLER) throw new Error(`${p.name}: INTERCOOLER does not match its engine`);
          return [
            p.name, s.parts.filter((u) => shared.get(u.id) === 1).map((u) => `\`${u.id}\``).join(', ') || '–',
            s.shared.map((us) => us.map((u) => `\`${u.id}\``).join(' / ')).join(', ') || '–', p.engine.turbo?.bar ?? '–', INTERCOOLER[p.name] ?? '–',
            Object.entries(s.factory).map(([id, level]) => `\`${id}\`${s.parts.find((u) => u.id === id)!.settings ? ` (${level})` : ''}`).join(', ') || '–',
          ];
        }),
      ),
      table(['Car', 'Parts it takes (number of settings)'], own.map(({ p, s }) => [p.name, s.parts.map((u) => `\`${u.id}\`${u.settings ? ` (${u.settings.length})` : ''}`).join(', ')])),
    );
  }
  return out.join('\n\n');
}

function baseline() {
  const entry = (p: CarParams, upgrades: Levels) => ({ upgrades, engine: applyUpgrades(p, upgrades).engine });
  return Object.fromEntries(
    cars.map((p) => {
      const s = survey(p);
      const engineParts = parts(p).flatMap((u) => levels(u).map((level) => ({ [u.id]: level })));
      return [
        p.name,
        {
          price: CAR_PRICES[p.name], class: tierOf(p.name), released: JOINED[p.name] !== Infinity, intercooler: INTERCOOLER[p.name] ?? null,
          partPrices: s.works ? {} : Object.fromEntries(s.parts.map((u) => [u.id, u.price])),
          stock: { massKg: p.mass, specs: specsOf(applyUpgrades(p, {})) },
          full: { massKg: applyUpgrades(p, s.full).mass, specs: specsOf(applyUpgrades(p, s.full)) },
          builds: [{}, ...engineParts, s.full, s.strongest].map((b) => entry(p, b)),
        },
      ];
    }),
  );
}
/** The parts whose engine must stay as it is: every one in the engine group, and any other that touches the engine. */
const parts = (p: CarParams) => (isWorks(p.name) ? [] : upgradesFor(p.name).filter((u) => u.group === 'Motor' || JSON.stringify(applyUpgrades(p, { [u.id]: 1 }).engine) !== JSON.stringify(p.engine)));

if (process.argv.includes('--baseline')) {
  // One build a line, so a diff shows which one changed.
  const rows = Object.entries(baseline()).map(([car, { builds, ...rest }]) => `${JSON.stringify(car)}: {\n${Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('')}  "builds": [\n${builds.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]\n}`);
  console.log(`{\n${rows.join(',\n')}\n}`);
} else console.log(markdown());
