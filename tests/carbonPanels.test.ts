/**
 * Carbon fibre panels (docs/garage/09b.md): what is sold is what each car's model can show, every combination of panels
 * goes on and off, paint changes nothing but the look, and the old light panels stay with those who have them.
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { carClass } from '../src/career/carClass';
import {
  applyUpgrades, buyPaint, buyUpgrade, CAR_PRICES, carWith, fitPart, fittedLevels, isWorks, newCareer, offeredParts, offerPart, removePart, restoreStock, salePrice, UPGRADES, upgradesFor, type Levels,
} from '../src/career/career';
import { sponsorOffers } from '../src/career/deals';
import { fitBuild, restoreLook, saveBuild } from '../src/career/garage';
import { hasChoice, LOOKS, partPlaces, preview, priceOf, type Choice } from '../src/career/garageChoices';
import { CAR_PAINTS } from '../src/career/paints';
import { CARBON_PANELS, hasCarbon, PANEL_PAINTS, visibleCarbon } from '../src/career/panels';
import { EN_NAMES } from '../src/i18n';
import { CARS, type CarbonPanel } from '../src/physics/params';
import { carSpecs } from '../src/physics/specs';
import { carbonPart, weave } from '../src/render/carbonPanels';
import { partGeometry, type ModelData } from '../src/render/models/model';

const GL = 'Kvarn 240 GL';
const KAZE = 'Kaze 1.8 R';
const ok = (r: CareerState | string | null): CareerState => {
  if (typeof r !== 'object' || !r) throw new Error(String(r));
  assert.ok(isCareerState(r));
  return r;
};
const model = (car: string) => CARS.find((m) => m.make().name === car)!;
const factory = (car: string) => model(car).make();
const start = (car: string, parts: string[] = []): CareerState => ({ ...newCareer(), money: 1_000_000, garage: { [car]: { ...carWith(car, parts), metres: 81_500 } } });
const built = (c: CareerState, car: string) => applyUpgrades(factory(car), fittedLevels(c, car));
const id = (panel: CarbonPanel) => `carbon-${panel}`;

// 1. The models: which panels can be carbon fibre, and that only paint is covered.
const dir = new URL('../src/render/models/', import.meta.url);
const canHave: Record<string, CarbonPanel[]> = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !['model.ts', 'bale.ts', 'cabin.ts'].includes(f))) {
  const body = file.slice(0, -3);
  const data = ((await import(new URL(file, dir).href)) as Record<string, ModelData>)[body]!;
  canHave[body] = [];
  const row = CARBON_PANELS.map((panel) => {
    const part = carbonPart(data, panel);
    if (!part) return `no ${panel}`;
    canHave[body]!.push(panel);
    const { name } = part;
    const g = partGeometry(part);
    const before = [...g.getAttribute('mat').array];
    weave(data, g);
    const after = g.getAttribute('mat').array;
    const covered = new Set(before.filter((m, i) => after[i] !== m).map((m) => data.materials[m]));
    assert.deepEqual([...covered], ['paint'], `${body} ${name}`);
    // Still paint to the material (is() in carMesh.ts), which is what gives it its clear coat and dirt.
    assert.ok(before.every((m, i) => Math.abs(after[i]! - m) < 0.5), `${body} ${name}: another material`);
    // The edge between paint and glass is sharp only while no triangle spans two materials.
    const index = g.getIndex()!.array;
    for (let i = 0; i < index.length; i += 3) assert.ok(new Set([0, 1, 2].map((k) => after[index[i + k]!]! % 1)).size === 1, `${body} ${name}: a triangle half in carbon`);
    const spared = [...new Set(before.map((m) => data.materials[m]))].filter((m) => m !== 'paint');
    return `${name} (spares ${spared.join(', ') || 'nothing'})`;
  });
  console.log(`OK   ${body}: ${row.join(' · ')}`);
}

// 2. The garage sells just those, and nothing for a works car, whose model may be a road car's.
for (const m of CARS) {
  const car = m.make().name;
  const sold = CARBON_PANELS.filter((panel) => upgradesFor(car).some((u) => u.id === id(panel)));
  assert.deepEqual(sold, isWorks(car) ? [] : canHave[m.body === 'kvarn240Turbo' ? 'kvarn240' : m.body], car);
  if (isWorks(car)) assert.ok(CARBON_PANELS.every((panel) => buyUpgrade({ ...newCareer(), money: 1e6, garage: { [car]: { owned: [], fitted: {} } } }, car, id(panel)) === 'unknown'), car);
}
assert.deepEqual(CARS.filter((m) => upgradesFor(m.make().name).some((u) => u.id === 'carbon-roof')).map((m) => m.make().name), [KAZE]);
console.log('OK   the garage sells what the models can show, and nothing for a works car');

// 3. All eight combinations on the car with three panels, bought in any order, painted and bare.
{
  const bare = factory(KAZE);
  const kg: Record<CarbonPanel, number> = { bonnet: 7, roof: 4, lid: 3 };
  const all = CARBON_PANELS.reduce((c, panel) => ok(buyUpgrade(c, KAZE, id(panel))), start(KAZE));
  assert.equal(all.money, 1_000_000 - 6500 - 9000 - 5000);
  for (let mask = 0; mask < 8; mask++) {
    const on = CARBON_PANELS.filter((_, i) => mask & (1 << i));
    // From everything down, and from nothing up the other way round.
    const down = CARBON_PANELS.filter((p) => !on.includes(p)).reduce((c, p) => ok(removePart(c, KAZE, id(p))), all);
    const up = [...on].reverse().reduce((c, p) => ok(fitPart(c, KAZE, id(p))), ok(restoreStock(all, KAZE)));
    const p = built(down, KAZE);
    assert.deepEqual(built(up, KAZE), p, `${on}: the order`);
    assert.equal(p.mass, bare.mass - on.reduce((sum, x) => sum + kg[x], 0), `${on}: weight`);
    // The bonnet's weight is ahead of the centre of mass and the others' behind it.
    assert.equal(Math.sign(Math.round((p.wheels[0]!.mount[2] - bare.wheels[0]!.mount[2]) * 1e6)), Math.sign(on.reduce((sum, x) => sum + kg[x] * { bonnet: 1.15, roof: -0.65, lid: -2.11 }[x], 0)), `${on}: balance`);
    assert.ok(on.length ? p.cgHeight < bare.cgHeight : p.cgHeight === bare.cgHeight, `${on}: height`);
    assert.ok(Math.abs(p.wheels[0]!.mount[2] - p.wheels[2]!.mount[2] - (bare.wheels[0]!.mount[2] - bare.wheels[2]!.mount[2])) < 1e-9, `${on}: wheelbase`);
    assert.deepEqual(visibleCarbon(down, KAZE), on);
    // Painted, the same car: physics, test drive, class and competition parts.
    const surfaces = LOOKS.map((l) => l.place(KAZE)).filter((x) => /yta$/.test(x.name));
    const painted = surfaces.reduce((c, place) => { const x = place.choices(c)[1]; return x ? ok(x.take(c)) : c; }, down);
    assert.deepEqual(visibleCarbon(painted, KAZE), []);
    assert.deepEqual(built(painted, KAZE), p);
    assert.deepEqual(carSpecs(built(painted, KAZE)), carSpecs(p));
    assert.deepEqual(carClass(KAZE, fittedLevels(painted, KAZE)), carClass(KAZE, fittedLevels(down, KAZE)));
    console.log(`OK   ${on.join(' + ') || 'none'}: ${p.mass} kg, ${(carSpecs(p).frontWeight * 100).toFixed(2)} % front, class ${carClass(KAZE, fittedLevels(down, KAZE)).tier} (${carClass(KAZE, fittedLevels(down, KAZE)).points}), painted the same`);
  }
}

// 4. The other parts on the car don't change what a panel weighs, in either catalogue.
for (const car of Object.keys(CAR_PRICES).filter((x) => !isWorks(x)))
  for (const u of upgradesFor(car).filter((x) => x.id.startsWith('carbon-'))) {
    const less = (levels: Levels) => applyUpgrades(factory(car), levels).mass - applyUpgrades(factory(car), { ...levels, [u.id]: 1 }).mass;
    assert.ok(Math.abs(less({}) - less({ stripped: 1, 'seat-pro': 1, lightweight: 1 })) < 1e-9, `${car} ${u.id}`);
  }

// 5. The paint: bought once, free to switch, follows the car's colour, gives nothing back, and stays when the panel is off.
{
  const bought = ok(buyUpgrade(start(GL), GL, 'carbon-bonnet'));
  const place = LOOKS.map((l) => l.place(GL)).find((p) => p.name === 'Motorhuvens yta')!;
  const choice = (c: CareerState, i: 0 | 1) => place.choices(c)[i]!;
  assert.equal(place.choices(start(GL)).length, 0, 'hidden without the panel');
  assert.equal(choice(bought, 1).take({ ...bought, money: 1199 }), 'poor');
  assert.deepEqual(visibleCarbon(ok(preview(bought, choice(bought, 1))), GL), [], 'tried');
  const painted = ok(choice(bought, 1).take(bought));
  assert.equal(painted.money, bought.money - 1200);
  assert.equal(salePrice(painted, GL), salePrice(bought, GL));
  assert.equal(salePrice(bought, GL), salePrice(start(GL), GL) + 6500 / 4);
  const bare = ok(choice(painted, 0).take(painted));
  assert.deepEqual([bare.money, visibleCarbon(bare, GL)], [painted.money, ['bonnet']]);
  const again = choice(bare, 1);
  assert.equal(priceOf(again), 0);
  assert.equal(ok(again.take(bare)).money, painted.money);
  // The panel has no colour of its own saved, so it is drawn in the car's.
  const red = ok(buyPaint(painted, GL, CAR_PAINTS[GL]!.own[2]!.color));
  assert.deepEqual([red.garage[GL]!.look, visibleCarbon(red, GL)], [{ items: { bonnet: PANEL_PAINTS.bonnet.id } }, []]);
  const off = ok(removePart(red, GL, 'carbon-bonnet'));
  assert.deepEqual([place.choices(off).length, visibleCarbon(off, GL)], [0, []]);
  const back = ok(fitPart(off, GL, 'carbon-bonnet'));
  assert.deepEqual([back.money, visibleCarbon(back, GL), back.garage[GL]!.metres], [red.money, [], 81_500], 'painted still');
  assert.deepEqual(visibleCarbon(ok(restoreLook(back, GL)), GL), ['bonnet']);
  assert.ok(ok(restoreLook(back, GL)).garage[GL]!.cosmetics!.includes(PANEL_PAINTS.bonnet.id));
  // A paint sponsor and a body sponsor give their discounts.
  const deal = (name: string): CareerState => ({ ...start(GL), sponsors: { deals: [{ name, since: 0 }] } });
  assert.equal(offerPart(deal('Plåtslagarn'), GL, 'carbon-bonnet')!.price, 5525);
  assert.equal(priceOf(choice(ok(buyUpgrade(deal('Kulörverket'), GL, 'carbon-bonnet')), 1)), 600);
  // Another car's panels are its own.
  const two = { ...painted, garage: { ...painted.garage, [KAZE]: start(KAZE, ['carbon-bonnet']).garage[KAZE]! } };
  assert.deepEqual([visibleCarbon(two, GL), visibleCarbon(two, KAZE)], [[], ['bonnet']]);
  console.log('OK   paint: bought once, free to switch, follows the colour, no resale, sponsors\' discounts, one car at a time');
}

// 6. The old light panels: not sold, but kept, and never on together with carbon fibre.
{
  const old = UPGRADES.find((u) => u.id === 'lightpanels')!;
  for (const car of Object.keys(CAR_PRICES).filter((x) => upgradesFor(x).includes(old))) {
    const fresh = start(car);
    assert.equal(buyUpgrade(fresh, car, 'lightpanels'), 'unknown', car);
    assert.ok(!offeredParts(fresh, car).includes(old));
    const place = (c: CareerState) => hasChoice(c, partPlaces(car, 'Kaross').find((p) => p.slot === 'panels')!);
    assert.ok(!place(fresh) && place(start(car, ['lightpanels'])), car);
    const has = start(car, ['lightpanels', 'stripped', 'seat-sport']);
    const p = built(has, car);
    assert.ok(Math.abs(factory(car).cgHeight - 0.01 - p.cgHeight) < 1e-9);
    const without = applyUpgrades(factory(car), { 'seat-sport': 1 });
    assert.ok(without.mass - p.mass > 28 && without.mass - p.mass <= 30, `${car}: the cabin still comes out with it`);
    // One carbon panel takes it off, says so with the net weight, and it goes back on for free.
    const offer = offerPart(has, car, 'carbon-bonnet')!;
    assert.deepEqual(offer.replaces.map((u) => u.id), ['lightpanels']);
    assert.ok(applyUpgrades(factory(car), offer.levels).mass > p.mass, `${car}: heavier, all told`);
    const saved = ok(saveBuild(has, car, 'Gammalt'));
    const carbon = ['carbon-bonnet', 'carbon-lid'].reduce((c, x) => ok(buyUpgrade(c, car, x)), saved);
    assert.ok(!hasCarbon(has, car, 'bonnet') && carbon.garage[car]!.owned.includes('lightpanels') && !fittedLevels(carbon, car).lightpanels);
    const back = ok(fitPart(carbon, car, 'lightpanels'));
    assert.ok(back.money === carbon.money && !fittedLevels(back, car)['carbon-bonnet'] && !fittedLevels(back, car)['carbon-lid']);
    assert.deepEqual(built(back, car), p);
    assert.deepEqual(built(ok(fitBuild(carbon, car, 'Gammalt')), car), p, 'a saved build brings it back');
    assert.equal(salePrice(back, car), salePrice(has, car) + Math.round((6500 + 5000) / 4));
    // A tampered save with both drives with one of them.
    const both = applyUpgrades(factory(car), { lightpanels: 1, 'carbon-bonnet': 1, 'carbon-lid': 1 });
    assert.equal(both.mass, factory(car).mass - 30);
  }
  assert.deepEqual(sponsorOffers(start(GL)), []);
  console.log('OK   the old light panels: not sold, kept, saved builds hold them, never on with carbon fibre');
}

// 7. Every name has an English one.
{
  const names = CARBON_PANELS.flatMap((p) => [PANEL_PAINTS[p].name, ...LOOKS.flatMap((l) => { const x = l.place(KAZE); const c: Choice[] = x.choices(start(KAZE, CARBON_PANELS.map(id))); return /yta$/.test(x.name) ? [x.name, ...c.map((y) => y.name)] : []; })]);
  assert.ok(names.length > 9 && names.every((n) => n in EN_NAMES), names.filter((n) => !(n in EN_NAMES)).join());
  console.log('OK   names in both languages');
}
