// Rims from other cars (src/career/rims.ts, docs/garage/08b.md): buying and wearing them changes nothing but the look, and those offered are clear of the car's brakes.
import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { applyUpgrades, buyUpgrade, CAR_PRICES, fittedLevels, isWorks, migrateCareer, newCareer, removePart, salePrice } from '../src/career/career';
import { freezeRace, restoreLook } from '../src/career/garage';
import { NO_STATS } from '../src/career/levels';
import { rimOffers, takeRim, wornRim } from '../src/career/rims';
import { tn } from '../src/i18n';
import { CARS, type CarModel } from '../src/physics/params';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { RIM_OUT } from '../src/render/carMesh';
import { worn } from '../src/render/variants';

const ok = (c: CareerState | string): CareerState => (typeof c === 'object' ? c : assert.fail(c));
const owning = (car: string, money = 100_000): CareerState => ({ ...newCareer(), money, garage: { [car]: { metres: 1234, owned: [], fitted: {} } }, cars: { [car]: { ...NO_STATS, m: 300_000 } } });
const reload = (c: CareerState) => {
  const read: unknown = JSON.parse(JSON.stringify(c));
  assert.ok(isCareerState(read));
  return migrateCareer(read);
};
const roads = Object.keys(CAR_PRICES).filter((car) => !isWorks(car) && CARS.some((m) => m.make().name === car));

// 1. Buying, wearing and putting back, on every car.
for (const car of roads) {
  const light = buyUpgrade(owning(car), car, 'lightrims');
  const start = typeof light === 'object' ? light : owning(car); // not every car can have them
  const offers = rimOffers(start, car);
  assert.ok(offers.length > 1 && offers[0]!.id === null && offers[0]!.worn && offers[0]!.quote.price === 0, `${car}: its own rims first, free`);
  assert.equal(new Set(offers.map((o) => o.id)).size, offers.length);
  for (const o of offers.slice(1)) {
    assert.ok(o.quote.price >= 800 && o.quote.price <= 5000 && o.donor !== car && !o.owned && !o.worn, `${car}: ${o.donor}`);
    const c = reload(ok(takeRim(start, car, o.id)));
    assert.equal(c.money, start.money - o.quote.price);
    assert.equal(wornRim(c, car), o.rim, 'worn after a reload');
    const factory = CARS.find((m) => m.make().name === car)!.make();
    assert.deepEqual(applyUpgrades(factory, fittedLevels(c, car)), applyUpgrades(factory, fittedLevels(start, car)), 'the physics');
    assert.deepEqual(freezeRace(c, car), freezeRace(start, car), 'the class and the parts in a competition');
    assert.equal(salePrice(c, car), salePrice(start, car), 'nothing back for them in a sale');
    assert.equal(c.garage[car]!.metres, 1234);
    assert.equal(takeRim(c, car, o.id), 'maxed');
    const own = ok(takeRim(c, car, null));
    assert.ok(own.money === c.money && wornRim(own, car) === undefined && rimOffers(own, car).find((x) => x.id === o.id)!.owned, 'its own back for free');
    const again = ok(takeRim(own, car, o.id));
    assert.ok(again.money === c.money && wornRim(again, car) === o.rim, 'and on again for free');
    assert.equal(wornRim(ok(restoreLook(c, car)), car), undefined);
    if (start === light) assert.ok(wornRim(ok(removePart(c, car, 'lightrims')), car) === o.rim, 'apart from the light rims');
  }
}
console.log(`✓ ${roads.length} cars: bought once, back for free, kept after a reload, physics, class and sale unchanged`);

// 2. What it refuses, the sponsor's price and the history.
{
  const [car, offer] = ['Kvarn 240 GL', rimOffers(owning('Kvarn 240 GL'), 'Kvarn 240 GL')[1]!];
  assert.equal(takeRim(owning(car, offer.quote.price - 1), car, offer.id), 'poor');
  assert.equal(takeRim(owning(car), car, 'rim-unheard-of'), 'unknown');
  assert.equal(takeRim({ ...newCareer(), money: 1e6 }, car, offer.id), 'unknown');
  // The rally cars' rims wait for level 6, unless they were bought before that rule.
  const fresh = { ...owning(car), cars: { [car]: { ...NO_STATS, m: 299_999 } } };
  const shut = rimOffers(fresh, car).filter((o) => o.locked);
  assert.deepEqual(shut.map((o) => isWorks(o.donor)), [true, true, true, true, true]);
  assert.ok(rimOffers(fresh, car).every((o) => o.id === null || !!o.locked === isWorks(o.donor)));
  for (const o of shut) {
    assert.equal(takeRim(fresh, car, o.id), 'unknown');
    const kept = { ...fresh, garage: { [car]: { ...fresh.garage[car]!, cosmetics: [o.id!] } } };
    assert.equal(wornRim(ok(takeRim(kept, car, o.id)), car), o.rim);
  }
  const colored = owning(car);
  colored.garage[car]!.rims = 0xf2f2ee;
  assert.equal(ok(takeRim(colored, car, offer.id)).garage[car]!.rims, 0xf2f2ee, 'the colour is chosen apart from the design');
  const deal: CareerState = { ...owning(car), sponsors: { deals: [{ name: 'NORDGREPP', since: 1 }] } };
  const cut = rimOffers(deal, car)[1]!;
  assert.ok(cut.quote.list === offer.quote.price && cut.quote.price === Math.round(cut.quote.list * 0.8) && cut.quote.by?.sponsor.name === 'NORDGREPP');
  const bought = ok(takeRim(deal, car, cut.id));
  assert.equal(bought.money, deal.money - cut.quote.price);
  const entry = bought.history!.find((h) => h.name === `Fälgar: ${cut.donor}`)!;
  assert.ok(entry.amount === -cut.quote.price && entry.name.length <= 40);
  assert.ok([`Rims: ${cut.donor}`, entry.name].includes(tn(entry.name)));
  for (const works of CARS.map((m) => m.make().name).filter(isWorks)) {
    const c = owning(works);
    assert.ok(!rimOffers(c, works).length && takeRim(c, works, offer.id) === 'unknown');
    // A works car that shares its model with a road car, in a save that says it wears another's rims.
    c.garage[works] = { ...c.garage[works]!, cosmetics: [offer.id!], look: { items: { rim: offer.id! } } };
    assert.equal(wornRim(c, works), undefined);
  }
  console.log('✓ refuses the poor, the unknown and works cars; the wheels sponsor cuts the price');
}

// 3. The rims offered against what is in the car's wheel, with any brake part fitted: swept round the axle, they share no point (1 mm).
const load = async (file: string, name: string) => ((await import(`../src/render/models/${file}.ts`)) as Record<string, ModelData>)[name]!;
/** The part swept round the axle: [radius, how far out] in m of points on it at most 1.5 mm apart, without its materials in `skip`. */
function swept(data: ModelData, part: ModelData['parts'][number], skip: string[] = []): [number, number][] {
  const g = partGeometry(part);
  const [p, mat, index] = [g.getAttribute('position').array, g.getAttribute('mat').array, g.getIndex()!.array];
  const out = new Map<number, [number, number]>();
  for (let i = 0; i < index.length; i += 3) {
    if (skip.includes(data.materials[mat[index[i]!]!]!)) continue;
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => p[index[i + k]! * 3 + axis]!)) as [number[], number[], number[]];
    const side = (u: number[], v: number[]) => Math.hypot(...u.map((x, k) => x - v[k]!));
    const n = Math.max(1, Math.ceil(Math.max(side(a, b), side(b, c), side(c, a)) / 0.0015));
    for (let j = 0; j <= n; j++)
      for (let k = 0; k <= n - j; k++) {
        const [x, y, z] = [0, 1, 2].map((axis) => (a[axis]! * (n - j - k) + b[axis]! * j + c[axis]! * k) / n) as [number, number, number];
        const r = Math.hypot(y, z);
        out.set(Math.round(r * 2000) * 2000 + Math.round(x * 2000), [r, x]);
      }
  }
  return [...out.values()];
}
const cell = (r: number, x: number) => Math.round(r * 1000) * 1000 + Math.round(x * 1000);
const rimShapes = new Map<string, { points: [number, number][]; lip: [number, number] }>();
const rimShape = async (rim: CarModel['body']) => {
  if (!rimShapes.has(rim)) {
    const data = await load(`rims/${rim}`, rim);
    // Its dark faces lie behind the spokes, where nothing is seen of them; the Arashi's and the Hoshi's meet their own brakes too.
    rimShapes.set(rim, { points: swept(data, data.parts[0]!, ['dark', 'black']), lip: data.parts[0]!.lip! });
  }
  return rimShapes.get(rim)!;
};
let pairs = 0;
for (const car of roads) {
  const { body } = CARS.find((m) => m.make().name === car)!;
  const turbo = body === 'kvarn240Turbo'; // It shares the GL's model, with parts of its own ('@turbo').
  const data = await load(turbo ? 'kvarn240' : body, turbo ? 'kvarn240' : body);
  const parts = data.parts.filter((p) => (turbo ? p.name.endsWith('@turbo') || !data.parts.some((q) => q.name === `${p.name}@turbo`) : !p.name.includes('@')));
  const named = (name: string) => parts.find((p) => p.name.split('@')[0] === name)!;
  const [lip, edge] = named('tyre').lip!;
  const names = parts.map((p) => p.name.split('@')[0]!);
  const brakes = new Set([[], ['calipers'], ['bigdiscs'], ['drilled'], ['bigdiscs', 'drilled']].flatMap((fitted) => [...worn(names, fitted)]).filter((name) => /^(disc|caliper)/.test(name)));
  const taken = new Set([...brakes].flatMap((name) => swept(data, named(name)).map(([r, x]) => cell(r, x))));
  // What is built into the wheel, but not the tyre's own black cuts at the lip nor the wall that closes it behind.
  for (const [r, x] of swept(data, named('tyre'), ['rubber'])) if (r < lip - 0.02 && x > -0.09) taken.add(cell(r, x));
  for (const { rim, donor, id } of rimOffers(owning(car), car)) {
    if (id === null) continue;
    const { points, lip: from } = await rimShape(rim);
    const meets = points.filter(([r, x]) => taken.has(cell((r * lip) / from[0], x + edge - from[1] + (RIM_OUT[rim] ?? 0))));
    assert.equal(meets.length, 0, `${donor}'s rims meet the brakes on ${car}`);
    pairs++;
  }
}
console.log(`✓ ${pairs} pairs of car and rims clear of the brakes, bought ones too`);
