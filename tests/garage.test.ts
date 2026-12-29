import { CAREER_KEY, isCareerState, isOldCareerState, MAX_BUILDS, MAX_CAREER_LENGTH, sanitize, type CareerState, type OldCareerState } from '../src/account/protocol';
import { CAR_PAINTS } from '../src/career/paints';
import { adjustUpgrade, applyUpgrades, buyPaint, buyUpgrade, CAR_PRICES, carWith, fitPart, fittedLevels, HANDBRAKE_NOTICE, isWorks, levelOf, migrateCareer, newCareer, offerPart, ownsPart, PAINTS, paintOffers, removePart, restoreStock, salePrice, tierOf, UPGRADES, upgradesFor, type Upgrade } from '../src/career/career';
import { isProgress } from '../src/career/championship';
import { buyCosmetic, cosmeticQuote, fitBuild, freezeRace, isRaceSpec, removeBuild, restoreLook, saveBuild, setLook } from '../src/career/garage';
import { CARS } from '../src/physics/params';
import { FLAPS, fullBuild, GL, ongoing, SAVES, SORA, WORKS } from './garageSaves';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ok = (c: CareerState | string | null): CareerState => {
  if (typeof c !== 'object' || !c) throw new Error(String(c));
  return c;
};
const factory = (car: string) => CARS.find((m) => m.make().name === car)!.make();
const built = (c: CareerState, car: string) => applyUpgrades(factory(car), fittedLevels(c, car));

// 1. The catalogue.
{
  const invalid = UPGRADES.filter((u) => ![u.id, u.slot].every((x) => /^[a-z0-9-]{1,30}$/.test(x)) || (u.settings?.length ?? 0) > 10);
  check('catalogue: ids and places can be saved', !invalid.length && new Set(UPGRADES.map((u) => u.id)).size === UPGRADES.length, `${UPGRADES.length} parts, longest id ${Math.max(...UPGRADES.map((u) => u.id.length))}`);
  // Parts that could be combined before must still be: only the steps of a chain take each other's place, and these.
  const shared = new Set<string>();
  for (const car of Object.keys(CAR_PRICES)) {
    const at: Record<string, string[]> = {};
    for (const u of upgradesFor(car)) (at[u.slot] ??= []).push(u.id);
    const chain = (ids: string[]) => ids.every((id, i) => !i || UPGRADES.find((u) => u.id === id)!.requires?.[0] === ids[i - 1]);
    for (const ids of Object.values(at)) if (ids.length > 1 && !chain(ids)) shared.add(ids.join('+'));
  }
  check('catalogue: every step that needs another is above it, in reach of the same cars', UPGRADES.every((u) => (u.requires ?? []).every((id) => {
    const before = UPGRADES.find((v) => v.id === id);
    return before && (before.slot !== u.slot || (before.step ?? 1) < (u.step ?? 1)) && Object.keys(CAR_PRICES).every((car) => !upgradesFor(car).includes(u) || upgradesFor(car).includes(before));
  })), 'requires');
  check('catalogue: besides those, only the diffs, the handbrakes, the Ljung\'s high-compression engine and the Sora\'s rough-road suspension exclude others in a place', [...shared].sort().join() === 'coilovers+roughsuspension,handbrake1+hydrohandbrake1,lsd+welded,pistons+rods+balanced+highcomp1', [...shared].join(', '));
}

// Class 2 competition exhausts were sold on their own before Sport and Stainless existed.
{
  const car = 'Kaze 1.8 R';
  const start = { ...newCareer(), money: 10500, garage: { [car]: carWith(car, []) } };
  const full = ok(buyUpgrade(start, car, 'exhaust2'));
  const ids = ['sportexhaust2', 'steelexhaust2', 'exhaust2'];
  check('class 2 exhaust: all three steps bought once', full.money === 0 && ids.every((id) => ownsPart(full, car, id)) && built(full, car).exhaust?.tip === 'race', '10,500 kr');
  const old = { ...start, money: 0, garage: { [car]: carWith(car, ['exhaust2']) } };
  const refitted = ok(fitPart(ok(removePart(old, car, 'exhaust2')), car, 'exhaust2'));
  check('class 2 exhaust: old owners can refit for free', same(refitted.garage, old.garage) && refitted.money === 0, 'competition only');
}

// 2. Migration of each kind of old save.
{
  for (const [name, old] of Object.entries<OldCareerState>(SAVES)) {
    const before = JSON.stringify(old);
    const [a, b] = [migrateCareer(old), migrateCareer(old)];
    check(`migration, ${name}: same result twice, money kept`, isOldCareerState(old) && same(a, b) && migrateCareer(a) === a && same(migrateCareer(JSON.parse(JSON.stringify(a)) as CareerState), a) && JSON.stringify(old) === before && a.money === old.money && isCareerState(a), `${a.money} kr`);
    for (const [car, { upgrades }] of Object.entries(old.garage)) {
      const lost = isWorks(car) ? [] : Object.keys(upgrades).filter((id) => !ownsPart(a, car, id));
      const changed = Object.entries(upgrades).filter(([id, level]) => levelOf(a, car, id) && levelOf(a, car, id) !== level);
      check(`migration, ${name}: every part owned, every setting kept`, !lost.length && !changed.length, Object.entries(fittedLevels(a, car)).map(([id, l]) => `${id} ${l}`).join(', '));
    }
  }
  const diffs = migrateCareer(SAVES.bothDiffs);
  const car = diffs.garage[GL]!;
  // As the old physics had it: every part applied, the welded diff last.
  check('migration: the welded diff is the one fitted', car.fitted.reardiff === 'welded' && same(built(diffs, GL).diff, applyUpgrades(factory(GL), SAVES.bothDiffs.garage[GL].upgrades).diff), 'and the car drives as before');
  check('migration: distance, paint and rims', car.metres === 81_500 && car.paint === PAINTS[3]!.color && car.rims === 0xf2f2ee && paintOffers(diffs, GL).find((p) => p.color === PAINTS[3]!.color)!.owned, 'the paint is owned');

  const brakes = migrateCareer(SAVES.bothHandbrakes);
  const force = built(brakes, GL).brake.handbrake / factory(GL).brake.handbrake;
  check('migration: the strongest handbrake, told once', Math.abs(force - 1.4) < 1e-9 && same(brakes.notices, [HANDBRAKE_NOTICE]) && !diffs.notices && !migrateCareer({ ...SAVES.bothHandbrakes, garage: { [GL]: { upgrades: { handbrake1: 1 } } } }).notices, `×${force.toFixed(2)}, was ×1.68`);

  const valve = migrateCareer(SAVES.antilagAndValve);
  const both = built(valve, SORA).engine.turbo!;
  const quiet = ok(removePart(valve, SORA, 'antilag'));
  const without = built(quiet, SORA).engine.turbo!;
  const neither = ok(removePart(quiet, SORA, 'bov'));
  check('anti-lag and valve: both fitted, the valve back without anti-lag, both can come off', both.vents === true && both.antilag > 0 && without.vents === true && without.antilag === 0 && !built(neither, SORA).engine.turbo!.vents && neither.garage[SORA]!.owned.length === 3, 'all still owned');

  const works = migrateCareer(SAVES.works);
  const w = works.garage[WORKS]!;
  check('works car: its own parts are not purchases', !w.owned.length && same(w.fitted, {}) && w.sponsorLivery === true && w.metres === 4000 && salePrice(works, WORKS) === Math.round(0.65 * CAR_PRICES[WORKS]!), `sells for ${salePrice(works, WORKS)} kr`);
  check('works car: drives as before', same(built(works, WORKS), applyUpgrades(factory(WORKS), SAVES.works.garage[WORKS].upgrades)), 'same parameters');
  check('works car: nothing comes off or is bought', removePart(works, WORKS, 'dogbox') === 'unknown' && restoreStock(works, WORKS) === 'unknown' && buyUpgrade(works, WORKS, 'dogbox') === 'maxed' && fitPart(works, WORKS, 'dogbox') === 'maxed' && setLook(works, WORKS, { items: { finish: null } }) === 'unknown', 'only its settings');

  const p = ongoing();
  check('championship in progress: goes on in the migrated car', isProgress(JSON.parse(JSON.stringify(p))) && !!diffs.garage[p.car] && isRaceSpec(freezeRace(diffs, p.car)), `leg ${p.leg + 1}, ${p.car}`);

  // Every car with every part there is for it, as an old save could hold it: only the handbrakes drive differently now.
  const drives = Object.keys(CAR_PRICES).filter((name) => {
    const upgrades = Object.fromEntries(upgradesFor(name).filter((u) => u.id !== 'handbrake1').map((u) => [u.id, u.settings ? 2 : 1]));
    const c = migrateCareer({ money: 0, garage: { [name]: { upgrades } } });
    const { fitted: _a, ...now } = built(c, name);
    const { fitted: _b, ...then } = applyUpgrades(factory(name), upgrades);
    return !same(now, then) || c.money;
  });
  check('migration: every fully built car drives as before', !drives.length, drives.join(', ') || `${Object.keys(CAR_PRICES).length} cars`);
  const junk = migrateCareer({ money: 5, garage: { [GL]: { upgrades: { 'Okänd <b>': 1, pads: 0, exhaust: 1 } } } });
  check('migration: unknown and zero levels are not purchases', isCareerState(junk) && junk.garage[GL]!.owned.join() === 'exhaust', junk.garage[GL]!.owned.join());
  // Two old cars that are now one.
  const one = migrateCareer({ money: 0, garage: { 'Strand 2.0 GT': { upgrades: { platelsd: 2 } }, 'Henry 1800 RS': { upgrades: { intake: 1 } } } }).garage['Bayern 3 Sport']!;
  check('migration: two cars become one with the parts of both', one.owned.join() === 'intake,platelsd' && one.settings!.platelsd === 1, one.owned.join());
  const B = 'Bayern 3 Sport';
  const two = migrateCareer({ money: 100, garage: { 'Henry 1800 RS': { metres: 90_000, upgrades: { intake: 1, ecu: 3 } }, 'Strand 2.0 GT': { metres: 5000, upgrades: { intake: 1, ecu: 1, exhaust2: 1 } } } });
  check('migration: two cars become one with the distance of both, and a part bought twice is paid back once', two.garage[B]!.metres === 95_000 && two.money === 100 + 4000 + 6000 && salePrice(two, B) === 156_000 + 3750 && migrateCareer(two) === two && isCareerState(two), `${two.garage[B]!.metres} m, ${two.money} kr`);
  check('migration: a setting is not a number of purchases', salePrice(migrateCareer({ money: 0, garage: { [GL]: { upgrades: { dampers: 3 } } } }), GL) === 19_500 + 625, 'dampers on their third setting count once');
}

// 3. Buying, fitting and taking off.
{
  const c: CareerState = { ...newCareer(), money: 10_000, garage: { [GL]: { metres: 500, ...carWith(GL, []), factoryPaints: true } } };
  const lsd = ok(buyUpgrade(c, GL, 'lsd'));
  const offer = offerPart(lsd, GL, 'welded')!;
  check('offer: price, what it replaces and the car with it, nothing changed', offer.price === 1000 && offer.replaces.map((u) => u.id).join() === 'lsd' && offer.levels.welded === 1 && !offer.levels.lsd && lsd.garage[GL]!.fitted.reardiff === 'lsd', '1 000 kr, replaces lsd');
  const welded = ok(buyUpgrade(lsd, GL, 'welded'));
  check('buy: the part before stays owned', welded.garage[GL]!.owned.join() === 'lsd,welded' && !levelOf(welded, GL, 'lsd') && welded.money === 5000, `${welded.money} kr`);
  check('buy: a second click never pays', buyUpgrade(welded, GL, 'welded') === 'maxed' && buyUpgrade(welded, GL, 'lsd') === 'maxed', 'maxed');
  let swapped = welded;
  for (let i = 0; i < 20; i++) swapped = ok(fitPart(swapped, GL, i % 2 ? 'welded' : 'lsd'));
  check('fit: twenty changes back and forth cost nothing and change nothing', same(swapped, welded) && same(built(swapped, GL), built(welded, GL)), 'same car');
  check('fit: only what is owned', fitPart(c, GL, 'lsd') === 'unknown' && fitPart(welded, GL, 'welded') === 'maxed' && removePart(welded, GL, 'lsd') === 'maxed' && removePart(c, GL, 'pads') === 'unknown', 'refused');
  const order = ok(buyUpgrade(ok(buyUpgrade(c, GL, 'welded')), GL, 'lsd'));
  check('sale: every part bought once, on the car or not', salePrice(welded, GL) === 19_500 + 1250 && salePrice(order, GL) === salePrice(welded, GL) && salePrice(ok(restoreStock(welded, GL)), GL) === salePrice(welded, GL), `${salePrice(welded, GL)} kr`);
  const soft = ok(adjustUpgrade(ok(buyUpgrade(welded, GL, 'dampers')), GL, 'dampers', 1));
  const stock = ok(restoreStock(soft, GL));
  check('original: free, the same car as new, and everything owned', same(built(stock, GL), factory(GL)) && stock.money === soft.money && stock.garage[GL]!.owned.length === 3 && stock.garage[GL]!.metres === 500 && restoreStock(stock, GL) === 'maxed', 'factory parameters');
  check('original: a part goes back on with its setting', levelOf(ok(fitPart(stock, GL, 'dampers')), GL, 'dampers') === 2, 'soft dampers');

  // A chain, as later parts will have: the second step needs the first, and the last also a part from another place.
  const chain: Upgrade[] = [
    { ...UPGRADES[0]!, id: 'test-1', slot: 'test', price: 1000 },
    { ...UPGRADES[0]!, id: 'test-2', slot: 'test', step: 2, requires: ['test-1'], price: 2000 },
    { ...UPGRADES[0]!, id: 'test-3', slot: 'test', step: 3, requires: ['test-2', 'pads'], price: 3000 },
    { ...UPGRADES[0]!, id: 'test-4', slot: 'test', requires: ['dogbox'], price: 1 },
  ];
  UPGRADES.push(...chain);
  const deal: CareerState = { ...c, sponsors: { deals: [{ name: 'STOPPA', since: 0 }] } };
  const first = ok(buyUpgrade(deal, GL, 'test-1'));
  const rest = offerPart(first, GL, 'test-3')!;
  // 2 000 + pads at 40 % off + 3 000.
  check('chain: only the missing steps, each at its own discount', rest.buy.map((b) => b.part.id).join() === 'test-2,pads,test-3' && rest.list === 6000 && rest.price === 5600, `${rest.price} kr of ${rest.list}`);
  const all = ok(buyUpgrade(first, GL, 'test-3'));
  check('chain: bought and fitted together, one row each', all.money === first.money - 5600 && all.garage[GL]!.fitted.test === 'test-3' && all.garage[GL]!.fitted.pads === 'pads' && all.history!.length === first.history!.length + 3 && isCareerState(all), `${all.money} kr`);
  const short = { ...first, money: 5599 };
  check('chain: one krona short buys nothing', buyUpgrade(short, GL, 'test-3') === 'poor' && short.garage[GL]!.owned.join() === 'test-1', 'refused whole');
  check('chain: a step the car can\'t have', offerPart(deal, GL, 'test-4') === null && buyUpgrade(deal, GL, 'test-4') === 'unknown', 'refused');
  UPGRADES.splice(-chain.length);
  check('a part this game doesn\'t know is kept and left out', all.garage[GL]!.owned.includes('test-3') && !('test-3' in fittedLevels(all, GL)) && migrateCareer(all) === all, 'from a newer game');
}

// 3b. Every road car: the order of purchase and what was on before don't matter, and nothing bought is lost.
{
  const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wrong: string[] = [];
  const cars = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
  for (const car of cars) {
    const stock = factory(car);
    const parts = upgradesFor(car).filter((u) => !u.retired);
    const start: CareerState = { ...newCareer(), money: 1e6, garage: { [car]: { metres: 500, ...carWith(car, []) } } };
    // A step bought with a later one is owned already.
    const buyAll = (us: Upgrade[]) => us.reduce((c, u) => (ownsPart(c, car, u.id) ? c : ok(buyUpgrade(c, car, u.id))), start);
    /** The highest step in every place. */
    const top = carWith(car, parts.map((u) => u.id));
    const next = random(7);
    const orders = [parts, [...parts].reverse(), ...[1, 2, 3].map(() => parts.map((u) => ({ u, at: next() })).sort((a, b) => a.at - b.at).map((x) => x.u))];
    const expected = built({ ...start, garage: { [car]: top } }, car);
    for (const order of orders) {
      const bought = buyAll(order);
      const c = Object.values(top.fitted).reduce((x, id) => (levelOf(x, car, id) ? x : ok(fitPart(x, car, id))), bought);
      if (!same(built(c, car), expected) || !same([...c.garage[car]!.owned].sort(), [...top.owned].sort()) || c.money !== buyAll(parts).money || salePrice(c, car) !== salePrice(buyAll(parts), car)) wrong.push(`${car}: order`);
    }
    // In every place: each part and the original, back and forth.
    const all = buyAll(parts);
    for (const slot of new Set(parts.map((u) => u.slot))) {
      const choices = parts.filter((u) => u.slot === slot);
      let c = ok(restoreStock(all, car));
      for (let i = 0; i < 20; i++) {
        const u = choices[Math.floor(i / 2) % choices.length]!;
        c = ok(i % 2 ? removePart(c, car, u.id) : fitPart(c, car, u.id));
        if (!same(built(c, car), i % 2 ? stock : applyUpgrades(stock, { [u.id]: 1 }))) wrong.push(`${car}: ${u.id}`);
      }
      if (!same(c.garage[car]!.owned, all.garage[car]!.owned) || c.money !== all.money || c.garage[car]!.metres !== 500) wrong.push(`${car}: ${slot} lost something`);
    }
    // One list for the preview, the physics (and the sound and model, which read `fitted`).
    for (const u of parts) {
      const offer = offerPart(start, car, u.id)!;
      const c = ok(buyUpgrade(start, car, u.id));
      if (!same(offer.levels, fittedLevels(c, car)) || built(c, car).fitted!.join() !== u.id) wrong.push(`${car}: preview of ${u.id}`);
    }
    if (built(all, car).fitted!.length !== Object.values(fittedLevels(all, car)).filter(Boolean).length || !same(stock, factory(car))) wrong.push(`${car}: fitted list or factory parameters`);
  }
  check('every road car: any order, twenty changes in every place, one list', !wrong.length, wrong.slice(0, 5).join(', ') || `${cars.length} cars`);

  const welds = cars.filter((car) => upgradesFor(car).some((u) => u.id === 'welded'));
  check('welded diff: only with rear-wheel drive', welds.length > 0 && welds.every((car) => factory(car).frontShare === 0) && offerPart({ ...newCareer(), garage: { 'Ljung 1600 S': carWith('Ljung 1600 S', []) } }, 'Ljung 1600 S', 'welded') === null, welds.join(', '));
  const hydraulic = cars.map((car) => {
    const c: CareerState = { ...newCareer(), money: 1e6, garage: { [car]: carWith(car, []) }, sponsors: { deals: [{ name: 'STOPPA', since: 0 }] } };
    const id = upgradesFor(car).find((u) => u.slot === 'handbrake' && u.step === 2)!.id;
    const offer = offerPart(c, car, id)!;
    const after = ok(buyUpgrade(c, car, id));
    return offer.buy.length === 1 && offer.price < offer.list && c.money - after.money === offer.price && Math.abs(built(after, car).brake.handbrake / factory(car).brake.handbrake - 1.4) < 1e-9;
  });
  check('hydraulic handbrake: bought directly in every road car, at the price shown', hydraulic.every(Boolean), `${hydraulic.length} cars, with a sponsor's discount`);
  const force = (levels: Record<string, number>) => applyUpgrades(factory(GL), levels).brake.handbrake / factory(GL).brake.handbrake;
  check('one part per place also in the physics', Math.abs(force({ handbrake1: 1, hydrohandbrake1: 1 }) - 1.4) < 1e-9 && Math.abs(force({ handbrake1: 1 }) - 1.2) < 1e-9 && applyUpgrades(factory(GL), { welded: 1, lsd: 1 }).fitted!.join() === 'welded', '×1.40, never ×1.68');
}

// 4. Look, saved builds and the frozen spec.
{
  const c: CareerState = { ...newCareer(), money: 10_000, garage: { [GL]: carWith(GL, ['lsd', 'welded', 'dampers']) } };
  const [, white, blue] = CAR_PAINTS[GL]!.own;
  const twice = ok(buyPaint(ok(buyPaint(c, GL, white!.color)), GL, blue!.color));
  const back = ok(buyPaint(twice, GL, white!.color));
  check('paint: a bought colour is free the next time', back.money === twice.money && back.garage[GL]!.paint === white!.color && twice.money === c.money - 2000 && back.history!.length === twice.history!.length, `${back.money} kr`);

  const flaps = ok(buyCosmetic(c, GL, FLAPS));
  check('cosmetics: bought once, worn, worth nothing in a sale', flaps.money === 9300 && flaps.garage[GL]!.look!.items!.mudflaps === 'mudflaps' && buyCosmetic(flaps, GL, FLAPS) === 'maxed' && buyCosmetic({ ...c, money: 699 }, GL, FLAPS) === 'poor' && cosmeticQuote(flaps, GL, FLAPS).price === 0 && salePrice(flaps, GL) === salePrice(c, GL), '700 kr');
  const painted: CareerState = { ...c, sponsors: { deals: [{ name: 'Kulörverket', since: 0 }] } };
  check('cosmetics: a sponsor\'s discount where there is one', cosmeticQuote(painted, GL, { ...FLAPS, expense: { paint: true } }).price === 350 && cosmeticQuote(painted, GL, FLAPS).price === 700, 'half price as paint');
  const look = ok(setLook(flaps, GL, { items: { mudflaps: null }, colors: { stripe: 0xff0000 }, texts: { driver: 'Åsa Öberg', number: '007' } }));
  check('look: changed for free, the cosmetic still owned', same(look.garage[GL]!.look, { colors: { stripe: 0xff0000 }, texts: { driver: 'Åsa Öberg', number: '007' } }) && look.garage[GL]!.cosmetics!.join() === 'mudflaps' && same(built(look, GL), built(c, GL)), 'and the car drives the same');
  const refused = [setLook(c, GL, { items: { mudflaps: 'mudflaps' } }), setLook(c, GL, { texts: { driver: '<b>' } }), setLook(c, GL, { texts: { driver: 'x'.repeat(25) } }), setLook(c, GL, { colors: { stripe: 0x1000000 } }), setLook(c, GL, { colors: { 'A B': 1 } }), buyCosmetic(c, GL, { ...FLAPS, id: 'Å' })];
  check('look: what isn\'t owned or can\'t be saved is refused', refused.every((r) => r === 'unknown'), `${refused.length} refused`);
  check('look: back to the factory\'s', same(ok(restoreLook(ok(buyPaint(look, GL, white!.color)), GL)).garage[GL]!.look, undefined) && !('paint' in ok(restoreLook(twice, GL)).garage[GL]!) && ok(restoreLook(twice, GL)).garage[GL]!.cosmetics!.length === 2, 'colours still owned');

  const snow = ok(saveBuild(c, GL, 'Snö'));
  const gravel = ok(saveBuild(ok(adjustUpgrade(ok(fitPart(snow, GL, 'lsd')), GL, 'dampers', 2)), GL, 'Grus'));
  const again = ok(fitBuild(gravel, GL, 'Snö'));
  check('builds: back to a saved one with its settings', same(fittedLevels(again, GL), fittedLevels(c, GL)) && again.money === c.money && same(fittedLevels(ok(fitBuild(again, GL, 'Grus')), GL), fittedLevels(gravel, GL)), 'free');
  let full = c;
  for (let i = 0; i < MAX_BUILDS; i++) full = ok(saveBuild(full, GL, `Bygge ${i}`));
  check('builds: a limit, unique names', saveBuild(full, GL, 'Ett till') === 'unknown' && ok(saveBuild(full, GL, 'Bygge 0')).garage[GL]!.builds!.length === MAX_BUILDS && saveBuild(c, GL, '<b>') === 'unknown' && fitBuild(c, GL, 'Finns ej') === 'unknown' && !ok(removeBuild(snow, GL, 'Snö')).garage[GL]!.builds!.length, `${MAX_BUILDS} per car`);

  const spec = freezeRace(gravel, GL)!;
  const frozen = JSON.stringify(spec);
  ok(restoreStock(gravel, GL));
  check('frozen spec: the car as it entered', JSON.stringify(spec) === frozen && spec.tier === tierOf(GL) && same(applyUpgrades(factory(GL), spec.parts), built(gravel, GL)) && Object.keys(CAR_PRICES).every((car) => isRaceSpec(freezeRace({ ...c, garage: { [car]: carWith(car, isWorks(car) ? [] : upgradesFor(car).map((u) => u.id)) } }, car))), 'every car');
  const bad = [
    { ...spec, car: 'constructor' }, { ...spec, tier: 0 }, { ...spec, car: SORA, parts: {}, tier: 1 }, { ...spec, parts: { lsd: 1, welded: 1 } }, { ...spec, parts: { dampers: 4 } },
    { ...spec, parts: { dogbox: 1 } }, { ...spec, parts: [] }, { ...spec, rules: -1 }, { rules: 0, car: WORKS, tier: 4, parts: {} }, null,
  ];
  check('frozen spec: impossible cars are refused', bad.every((s) => !isRaceSpec(s)), `${bad.length} refused`);
}

// 5. Validation of the format.
{
  const c = fullBuild();
  const car = c.garage[GL]!;
  const text = JSON.stringify(c);
  const through = sanitize({ [CAREER_KEY]: [text, 1] })[CAREER_KEY]?.[0];
  check('format: a whole build passes unchanged', through === text && migrateCareer(c) === c && car.builds!.length === 2 && car.owned.length === 4, `${text.length} characters`);
  const many = (n: number) => Array.from({ length: n }, (_, i) => `x-${i}`);
  const broken: Record<string, unknown>[] = [
    { ...car, owned: 'lsd' }, { ...car, owned: [...car.owned, 'lsd'] }, { ...car, owned: [...car.owned, 'x'.repeat(31)] }, { ...car, owned: [...car.owned, '<b>'] }, { ...car, owned: [...car.owned, ...many(200)] },
    { ...car, fitted: undefined }, { ...car, fitted: { reardiff: 'platelsd' } }, { ...car, fitted: { a: 'lsd', b: 'lsd' } }, { ...car, fitted: { 'A B': 'lsd' } }, { ...car, fitted: ['lsd'] },
    { ...car, settings: { dampers: -1 } }, { ...car, settings: { dampers: 1.5 } }, { ...car, settings: { dampers: 10 } }, { ...car, settings: null },
    { ...car, cosmetics: ['Å'] }, { ...car, cosmetics: [] }, { ...car, look: null }, { ...car, look: { texts: { driver: '<img>' } } }, { ...car, look: { colors: { a: -1 } } },
    { ...car, builds: many(MAX_BUILDS + 1).map((name) => ({ name, fitted: {} })) }, { ...car, builds: [{ name: 'Grus', fitted: { reardiff: 'platelsd' } }] }, { ...car, builds: [{ name: '', fitted: {} }] }, { ...car, builds: [car.builds![0], car.builds![0]] }, { ...car, builds: [null] },
    { upgrades: {} },
  ];
  const passed = broken.flatMap((b, i) => (isCareerState({ ...c, garage: { [GL]: b } }) ? [i] : []));
  check('format: broken cars are refused', !passed.length, passed.length ? `passed: ${passed.join(', ')}` : `${broken.length} refused`);
  const { version: _, ...unversioned } = c;
  check('format: only its own version', !isCareerState(unversioned) && !isCareerState({ ...c, version: 6 }) && !isCareerState({ ...c, notices: ['<b>'] }) && !isCareerState(SAVES.bothDiffs) && !isOldCareerState(c), '5');

  // The largest career there can be now must still sync: one too long is dropped without a word.
  let most: CareerState = { ...newCareer(), history: Array.from({ length: 200 }, (_, i) => ({ kind: 'championship' as const, at: 1.7e12 + i, name: 'Västerbottensrallyt', car: 'Henry Mesa 2.0 Turbo 4x4', place: 1, of: 8, time: 4000.123456789, difficulty: 'medium' as const, amount: 100_000 })) };
  for (const name of Object.keys(CAR_PRICES)) {
    most = { ...most, garage: { ...most.garage, [name]: carWith(name, isWorks(name) ? [] : upgradesFor(name).map((u) => u.id)) } };
    for (let i = 0; i < MAX_BUILDS; i++) most = ok(saveBuild(most, name, `Bygge nummer ${i}`));
  }
  const length = JSON.stringify(most).length;
  check('format: room for every car fully built with all its builds', !!sanitize({ [CAREER_KEY]: [JSON.stringify(most), 1] })[CAREER_KEY] && length < MAX_CAREER_LENGTH / 2, `${length} of ${MAX_CAREER_LENGTH} characters`);
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll garage tests passed');
