/**
 * `npx tsx tests/garageBaseline.test.ts`: parts bought before the garage was rebuilt give the same engine as then. The
 * expected values are saved in tools/garageBaseline.json, printed by tools/garageTable.ts. Parts added since are fine.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyUpgrades, fittedLevels, migrateCareer, upgradesFor } from '../src/career/career';
import { EN_NAMES } from '../src/i18n';
import { CARS, type CarParams } from '../src/physics/params';

interface Saved {
  intercooler: string | null;
  builds: { upgrades: Record<string, number>; engine: CarParams['engine'] }[];
}
const baseline: Record<string, Saved> = JSON.parse(readFileSync(new URL('../tools/garageBaseline.json', import.meta.url), 'utf8'));
const cars = new Map(CARS.map((m) => [m.make().name, m.make()]));
/** To a millionth, so that parts applied in another order still give the same number. */
const rounded = (x: unknown) => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)));

let builds = 0;
for (const [car, saved] of Object.entries(baseline)) {
  const stock = cars.get(car);
  assert.ok(stock, `${car} is gone`);
  assert.ok(saved.builds.length, car);
  for (const { upgrades, engine } of saved.builds) {
    // As the game loads a save from then: migrated first.
    const career = migrateCareer({ money: 1000, garage: { [car]: { upgrades } } });
    const label = `${car} ${JSON.stringify(upgrades)}`;
    assert.equal(career.money, 1000, `${label}: nothing refunded`);
    assert.deepEqual(rounded(applyUpgrades(stock, fittedLevels(career, car)).engine), rounded(engine), label);
    builds++;
  }
}
console.log(`OK   old purchases: the same engine in ${builds} builds of ${Object.keys(baseline).length} cars`);

// The 240 Turbo is fitted with its first intercooler; every other road car that has one gets a bigger one.
for (const [car, { intercooler }] of Object.entries(baseline)) {
  const sold = upgradesFor(car).filter((u) => u.id.startsWith('intercooler')).map((u) => [u.id, u.name, u.price]);
  const works = !!CARS.find((m) => m.make().name === car)!.livery;
  const expected = !intercooler || works ? [] : intercooler.startsWith('no') ? [['intercooler1', 'Laddluftkylare', 2500]] : [['intercooler', 'Större laddluftkylare', 5000]];
  assert.deepEqual(sold, expected, car);
}
assert.equal(EN_NAMES['Laddluftkylare'], 'Intercooler');
assert.equal(EN_NAMES['Större laddluftkylare'], 'Bigger intercooler');
console.log('OK   intercoolers: a first one for the Kvarn 240 Turbo, a bigger one for the other turbo road cars');
