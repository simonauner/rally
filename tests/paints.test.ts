/**
 * What the road cars can be painted (docs/garage/13.md): the factory's paints from the start, one of them free, the rest by
 * the car's level, and nobody loses a colour they had before there were factory paints.
 */
import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { buyCar, buyPaint, CAR_PRICES, carWith, FACTORY_PAINT_PRICE, isWorks, migrateCareer, newCareer, paintOffers, PAINTS, TIER_PRIZE, tierOf } from '../src/career/career';
import { DECOR } from '../src/career/decor';
import { buyCosmetic, setLook } from '../src/career/garage';
import { LOOKS, preview, priceOf } from '../src/career/garageChoices';
import { LEVEL_KM, LEVEL_PAINTS, levelRewards, LEVEL_SALES, levelSales, MAX_LEVEL, NO_STATS, OLD_LEVEL_PAINTS } from '../src/career/levels';
import { CAR_PAINTS, isMetallic } from '../src/career/paints';
import { EN_NAMES } from '../src/i18n';
import { CARS } from '../src/physics/params';

const LJUNG = 'Ljung 1600 S';
const KAZE = 'Kaze 1.8 R';
const ARASHI = 'Arashi III 2.0 Turbo';
const YELLOW = 0xd9b22e;
const ROAD = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
const model = (car: string) => CARS.find((m) => m.make().name === car)!;
const ok = (r: CareerState | string): CareerState => {
  if (typeof r !== 'object') throw new Error(r);
  assert.ok(isCareerState(r));
  return r;
};
const at = (car: string, level: number, owned = {}): CareerState => ({ ...newCareer(), money: 1_000_000, garage: { [car]: { ...carWith(car, []), factoryPaints: true, ...owned } }, cars: { [car]: { ...NO_STATS, m: LEVEL_KM[level - 1]! * 1000 } } });
const offer = (c: CareerState, car: string, name: string) => paintOffers(c, car).find((p) => p.name === name);

// 1. The palettes: every road car has one, led by its original, with no colour or name twice and English for each.
assert.deepEqual(Object.keys(CAR_PAINTS).sort(), [...ROAD].sort());
for (const car of ROAD) {
  const { own, earned } = CAR_PAINTS[car]!;
  assert.deepEqual([model(car).paint, !!model(car).metallic], [own[0].color, !!own[0].metallic], `${car}: the original`);
  assert.ok(own.length >= 3 && own.length <= 6, car);
  const all = [...own, ...Object.values(earned), ...LEVEL_PAINTS, ...PAINTS.filter((p) => !p.retired)];
  assert.equal(new Set(all.map((p) => p.color)).size, all.length, `${car}: a colour twice`);
  assert.equal(new Set(all.map((p) => p.name)).size, all.length, `${car}: a name twice`);
  assert.deepEqual(all.filter((p) => !(p.name in EN_NAMES)).map((p) => p.name), []);
  assert.deepEqual(Object.keys(earned).map(Number), [KAZE, ARASHI].includes(car) ? [2, 3] : [2, 3, 4, 7], car);
}
assert.ok(LEVEL_SALES.every((s) => s.name in EN_NAMES));
console.log(`OK   ${ROAD.length} palettes`);

// 2. Level by level on every car: what opens is what the notice names, and what is made up comes after the factory's.
for (const car of ROAD) {
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const c = at(car, level);
    const { own, earned } = CAR_PAINTS[car]!;
    const reached = Object.entries(earned).filter(([l]) => Number(l) <= level).map(([, p]) => p.name);
    const open = paintOffers(c, car).filter((p) => !p.locked).map((p) => p.name);
    const made = [...(level >= 5 ? PAINTS.filter((p) => !p.retired) : []), ...LEVEL_PAINTS.filter((p) => p.level <= level)].map((p) => p.name);
    assert.deepEqual([...open].sort(), [...own.slice(1).map((p) => p.name), ...reached, ...made].sort(), `${car} at level ${level}`);
    if (level < 5) assert.deepEqual(made, []);
    for (const p of paintOffers(c, car)) {
      const painted = buyPaint(c, car, p.color);
      assert.equal(painted === 'unknown', !!p.locked, `${car} ${p.name} at level ${level}`);
      if (typeof painted === 'object') assert.equal(c.money - ok(painted).money, p.quote.price);
    }
    if (level > 1) assert.ok(levelRewards(car, level).length, `${car}: level ${level} earns something`);
    assert.equal(levelRewards(car, level).includes(earned[level]?.name ?? '-'), !!earned[level]);
  }
}
assert.deepEqual([3, 4, 5, 6].map((l) => levelSales(l).length), [1, 1, 3, 1]);
console.log('OK   every paint opens at its level, on every car');

// 3. Money: one factory paint free, the next at the class's price, back and forth free; earned ones cost nothing.
for (const car of ROAD) {
  const [original, first, second] = CAR_PAINTS[car]!.own;
  const c = { ...at(car, 1), history: [] };
  const free = ok(buyPaint(c, car, first!.color));
  assert.deepEqual([free.money, free.history!.length], [c.money, 0], 'free, and no expense in the history');
  const paid = ok(buyPaint(free, car, second!.color));
  assert.deepEqual([free.money - paid.money, paid.history!.at(-1)!.name], [FACTORY_PAINT_PRICE * TIER_PRIZE[tierOf(car)], `Lack: ${second!.name}`]);
  const back = ok(buyPaint(ok(buyPaint(paid, car, null)), car, first!.color));
  assert.deepEqual([back.money, buyPaint(back, car, first!.color)], [paid.money, 'maxed']);
  assert.equal(buyPaint(c, car, original.color), 'unknown', 'the original is chosen as null');
}
{
  const c = at(LJUNG, 4);
  assert.equal(ok(buyPaint(c, LJUNG, YELLOW)).money, c.money);
  assert.ok(!offer(ok(buyPaint(c, LJUNG, YELLOW)), LJUNG, 'Vit')!.quote.price, 'an earned one leaves the free one');
  assert.equal(buyPaint({ ...at('Henry Mesa 2.0 4x4 Rally', 1) }, 'Henry Mesa 2.0 4x4 Rally', 0xeeefea), 'unknown');
  console.log('OK   the first free, the next paid once, the earned free');
}

// 4. Metallic follows the colour: bought, tried on and the original, under a finish of the player's own.
{
  const now = (c: CareerState, car: string) => isMetallic(car, c.garage[car]?.paint);
  const c = at(LJUNG, 1);
  assert.deepEqual([now(c, LJUNG), now(ok(buyPaint(c, LJUNG, 0xa7aaaf)), LJUNG), isMetallic('Sora 2.0 Turbo'), isMetallic('Henry Mesa 2.0 4x4 Rally')], [false, true, true, false]);
  const place = LOOKS[0]!.place(LJUNG);
  assert.deepEqual(place.choices(c).filter((x) => x.look?.metallic).map((x) => x.name), ['Blå', 'Silver', 'Jadegrön', 'Mörkviolett']);
  assert.ok(place.choices(c).filter((x) => x.locked).every((x) => !preview(c, x) && x.look!.paint === x.color));
  // The metallic finish is not sold for a paint that is one already, but one bought before stays.
  const finish = LOOKS[1]!.place(LJUNG);
  const five = at(LJUNG, 5);
  const silver = ok(buyPaint(five, LJUNG, 0xa7aaaf));
  assert.deepEqual([five, silver].map((x) => finish.choices(x).length), [3, 2]);
  assert.equal(finish.choices(ok(buyPaint(ok(buyCosmetic(five, LJUNG, DECOR.finish[1]!)), LJUNG, 0xa7aaaf))).length, 3);
  console.log('OK   metallic with the colour');
}

// 5. What a level opens for sale: refused before, shown on the car, and kept by those who had it already.
for (const item of [...DECOR.finish, ...DECOR.stripes]) {
  const level = LEVEL_SALES.find((s) => s.ids.includes(item.id))?.level ?? 1;
  if (level === 1) continue;
  const early = at(LJUNG, level - 1);
  assert.equal(buyCosmetic(early, LJUNG, item), 'unknown', item.id);
  assert.equal(early.money - ok(buyCosmetic(at(LJUNG, level), LJUNG, item)).money, item.price);
  const x = LOOKS.flatMap((l) => l.place(LJUNG).choices(early)).find((y) => y.id === item.id)!;
  assert.ok(x.locked && !preview(early, x) && Object.keys(x.look!.decor!()).length === 1 && priceOf(x) === item.price);
  const had = at(LJUNG, 1, { cosmetics: [item.id] });
  assert.ok(!LOOKS.flatMap((l) => l.place(LJUNG).choices(had)).find((y) => y.id === item.id)!.locked);
  ok(setLook(had, LJUNG, { items: { [item.slot]: item.id } }));
}
console.log('OK   stripes and finishes for sale from their levels');

// 6. Cars from before: nothing worn, bought or earned is lost, and it is done once.
{
  const old = (car: string, level: number, more = {}): CareerState => ({ ...at(car, level), garage: { [car]: { ...carWith(car, []), ...more } } });
  const seen = (c: CareerState, car: string) => paintOffers(c, car).filter((p) => p.owned).map((p) => p.name);
  const twice = (c: CareerState) => {
    const m = migrateCareer(c);
    assert.ok(isCareerState(m) && migrateCareer(m) === m && m.money === c.money);
    return m;
  };
  // The Ljung stays yellow, and its new original, once chosen, stays too.
  const yellow = twice(old(LJUNG, 1));
  assert.equal(yellow.garage[LJUNG]!.paint, YELLOW);
  const red = ok(buyPaint(yellow, LJUNG, null));
  assert.ok(migrateCareer(red) === red && red.garage[LJUNG]!.paint === undefined && ok(buyPaint(red, LJUNG, YELLOW)).money === red.money);
  // A repainted one keeps its paint and the yellow it could go back to; one bought now is red without the yellow.
  const blue = twice(old(LJUNG, 1, { paint: 0x1c2a4a, cosmetics: ['paint-1c2a4a'] }));
  assert.deepEqual([blue.garage[LJUNG]!.paint, seen(blue, LJUNG)], [0x1c2a4a, ['Senapsgul', 'Midnattsblå']]);
  const now = ok(buyCar({ ...newCareer(), money: 100_000 }, LJUNG));
  assert.ok(migrateCareer(now) === now && now.garage[LJUNG]!.paint === undefined && offer(now, LJUNG, 'Senapsgul')!.locked);
  // Other cars keep their originals.
  assert.equal(twice(old(KAZE, 1)).garage[KAZE]!.paint, undefined);
  // The level paints of before, for those who had reached them only, and paints bought that are no longer sold.
  assert.deepEqual([2, 3, 4].map((l) => seen(twice(old(KAZE, l)), KAZE).filter((n) => OLD_LEVEL_PAINTS.some((p) => p.name === n))), [[], ['Grafit'], ['Grafit', 'Silverpil']]);
  assert.ok(!paintOffers(at(KAZE, 8), KAZE).some((p) => ['Grafit', 'Silverpil', 'Polarvit'].includes(p.name)));
  assert.deepEqual(seen(twice(old(KAZE, 1, { cosmetics: ['paint-f2f2ee', 'paint-c9a227'] })), KAZE), ['Polarvit', 'Guld']);
  // Under its old name, with the distance driven under it.
  const renamed = twice({ ...old(KAZE, 1), garage: { 'Ljung 2000 16V': carWith(KAZE, []) }, cars: { 'Ljung 2000 16V': { ...NO_STATS, m: 60_000 } } });
  assert.ok(renamed.garage[KAZE]!.factoryPaints && seen(renamed, KAZE).includes('Grafit'));
  assert.equal(twice(old('Hoshi 2.0 4WD Rally', 6)).garage['Hoshi 2.0 4WD Rally']!.factoryPaints, undefined);
  console.log('OK   older cars keep their colours, once');
}
