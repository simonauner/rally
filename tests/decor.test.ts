/**
 * The player's decor (docs/garage/10.md): each model takes it where src/render/mounts.ts says, what is written on the car
 * fits and is kept as written, buying and switching costs what it should, and none of it changes how the car drives, its
 * class or another car.
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { uniform } from 'three/tsl';
import { buildLightBar, REMOVABLE_AERIAL, tailpipeStyle } from '../src/render/carMesh';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { carClass } from '../src/career/carClass';
import { applyUpgrades, buyCar, CAR_PRICES, carWith, fittedLevels, isWorks, newCareer, salePrice } from '../src/career/career';
import { DECOR, DECOR_COLORS, DECOR_DEFAULTS, isStartNumber, wornDecor } from '../src/career/decor';
import { DRESSING, mountsOf, PAINTWORK } from '../src/career/decorChoices';
import { restoreLook, setLook } from '../src/career/garage';
import { LOOKS, preview, priceOf } from '../src/career/garageChoices';
import { LEVEL_DECOR, NO_STATS } from '../src/career/levels';
import { EN_NAMES } from '../src/i18n';
import { CARS } from '../src/physics/params';
import { carSpecs } from '../src/physics/specs';
import { FLAGS } from '../src/render/flags';
import { nameSize } from '../src/render/glassDecals';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { extraParts, flapGeometry, headTape, surfaceAt } from '../src/render/raceDetails';
import { MOUNTS } from '../src/render/mounts';

const GL = 'Kvarn 240 GL';
const KAZE = 'Kaze 1.8 R';
const ok = (r: CareerState | string | null): CareerState => {
  if (typeof r !== 'object' || !r) throw new Error(String(r));
  assert.ok(isCareerState(r));
  return r;
};
const model = (car: string) => CARS.find((m) => m.make().name === car)!;
const start = (...cars: string[]): CareerState => ({ ...newCareer(), money: 100_000, garage: Object.fromEntries(cars.map((car) => [car, carWith(car, [])])), cars: Object.fromEntries(cars.map((car) => [car, { ...NO_STATS, m: 200_000 }])) });
const ROAD = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
const places = (car: string) => [...PAINTWORK, ...DRESSING].map((l) => ({ ...l, p: l.place(car) }));
const sold = (id: string | null) => !LEVEL_DECOR.some((x) => x.id === id);
/** Everything there is for the car: the last choice in every place that is sold, bought. */
const dressed = (c: CareerState, car: string): CareerState => {
  for (const { p, text } of places(car)) {
    const last = p.choices(c).filter((x) => sold(x.id)).at(-1)!;
    if (!text && !last.worn) c = ok(last.take(c));
  }
  return ok(setLook(c, car, { texts: { number: '007', driver: 'Åsa Öström', codriver: 'José Núñez' } }));
};

// 1. The mounts against the models: the names wholly on the side windows, hooks on a bumper, pins on the bonnet.
for (const car of Object.keys(CAR_PRICES)) {
  const m = model(car);
  const mounts = MOUNTS[m.body]!;
  assert.ok(mounts, `${car} has no mounts`);
  const file = m.body === 'kvarn240Turbo' ? 'kvarn240' : m.body;
  const data = ((await import(`../src/render/models/${file}.ts`)) as Record<string, ModelData>)[file]!;
  const glass = data.materials.indexOf('glass');
  const panes = data.parts.filter((p) => p.name.startsWith('body') && !p.name.includes('@')).map((p) => new THREE.Mesh(partGeometry(p), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const first = (from: THREE.Vector3, along: THREE.Vector3) => {
    const hit = new THREE.Raycaster(from, along).intersectObjects(panes)[0];
    return hit && { ...hit, glass: (hit.object as THREE.Mesh).geometry.getAttribute('mat').getX(hit.face!.a) === glass };
  };
  const { z, y } = mounts.crew!;
  const bad: string[] = [];
  for (const side of [1, -1])
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 4; j++) {
        const at = new THREE.Vector3(side * 3, y[0] + ((y[1] - y[0]) * j) / 4, z[0] + ((z[1] - z[0]) * i) / 8);
        if (!first(at, new THREE.Vector3(-side, 0, 0))?.glass) bad.push(`${side} ${at.y.toFixed(3)} ${at.z.toFixed(3)}`);
      }
  assert.deepEqual(bad, [], `${car}: the names leave the glass (side, y, z)`);
  if (isWorks(car)) {
    console.log(`OK   ${car}: names ${(z[1] - z[0]).toFixed(2)} m wide on glass both sides`);
    continue; // It takes nothing else.
  }
  // The strip's foot is on glass across the middle of the screen, and its top is where the glass ends.
  const [low, high] = mounts.windscreen!;
  const ahead = (h: number) => first(new THREE.Vector3(0, h, 5), new THREE.Vector3(0, 0, -1));
  assert.ok(ahead(low)?.glass && ahead(high - 0.02)?.glass && !ahead(high + 0.02)?.glass, `${car}: the windscreen's strip`);
  // A driver sits some 0.35 m behind the screen: the strip takes no more than the top tenth of a metre.
  assert.ok(high - low < 0.1, `${car}: the strip is too deep`);
  const extras = extraParts(data, mounts, { mudflaps: 0, towHooks: true, bonnetPins: true });
  const own = data.parts.some((p) => p.name.startsWith('flap_'));
  assert.equal(extras.length, (own ? 0 : 4) + 4, car);
  const pin = surfaceAt(data, new THREE.Vector3(mounts.bonnetPin![0], 3, mounts.bonnetPin![1]), new THREE.Vector3(0, -1, 0))!;
  assert.ok(pin.normal.y > 0.85, `${car}: a pin on a slope`);
  const right = surfaceAt(data, new THREE.Vector3(-mounts.bonnetPin![0], 3, mounts.bonnetPin![1]), new THREE.Vector3(0, -1, 0))!;
  assert.ok(Math.abs(pin.point.y - right.point.y) < 0.02, `${car}: the pins are uneven`);
  for (const e of extras.filter((x) => x.name.startsWith('flap'))) assert.ok(new THREE.Box3().setFromBufferAttribute(e.geometry.getAttribute('position') as THREE.BufferAttribute).min.y + e.at.y > m.make().wheels[0]!.mount[1] - 0.125 - m.make().wheelRadius, `${car}: a flap in the ground`);
  panes.forEach((p) => p.geometry.dispose());
  console.log(`OK   ${car}: names ${(z[1] - z[0]).toFixed(2)} m wide on glass both sides, ${own ? "the model's own flaps" : 'four flaps'}, hooks, pins on ${pin.part}`);
}

// Check the actual wheel-facing surface, including the works cars' factory flaps.
// Cast back from the hub at several points across the top seam. A wall within
// the sheet's thickness is a mounting point. A nearer wall hides the flap.
for (const model of CARS) {
  const file = model.body === 'kvarn240Turbo' ? 'kvarn240' : model.body;
  const data = ((await import(`../src/render/models/${file}.ts`)) as Record<string, ModelData>)[file]!;
  const mounts = MOUNTS[model.body];
  const factory = data.parts.filter((p) => p.name.startsWith('flap_'));
  if (!mounts?.mudflaps) {
    assert.equal(factory.length, 0, file);
    continue;
  }
  const car = model.make();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const panels = data.parts.filter((p) => p.name.startsWith('body') && !p.name.includes('@')).map((p) => new THREE.Mesh(partGeometry(p), material));
  const extras = extraParts(data, mounts, { mudflaps: 0 });
  assert.equal(factory.length + extras.length, 4, car.name);
  if (model.body === 'volpeTurbo') {
    // The works car carries four red flaps even without a decor selection.
    const stock = extraParts(data, mounts, {});
    assert.equal(stock.length, 4);
    for (const flap of stock) {
      assert.equal(flap.colour?.getHex(), 0xc8141c);
      assert.equal(extras.find((e) => e.name === flap.name)?.colour?.getHex(), 0);
      const mat = flap.geometry.getAttribute('mat');
      assert.ok(Array.from(mat.array).includes(data.materials.indexOf('chrome')), flap.name);
      flap.geometry.dispose();
    }
  }
  for (const wheel of car.wheels) {
    const [x, y, z] = wheel.mount;
    const axle = wheel.front ? 'front' : 'rear';
    const name = `flap_${axle}_${x > 0 ? 'L' : 'R'}`;
    const part = factory.find((p) => p.name === name);
    const extra = extras.find((p) => p.name === name);
    const at = part ? new THREE.Vector3(...part.at) : extra!.at;
    const geometry: THREE.BufferGeometry = extra?.geometry ?? flapGeometry(data, mounts.mudflaps[axle], Math.sign(x), at, 'black');
    const flap = new THREE.Mesh(geometry, material);
    flap.position.copy(at);
    flap.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(flap);
    const label = `${car.name} ${name}`;
    assert.ok(box.min.y > y - 0.125 - car.wheelRadius, label);
    let seated = 0;
    for (let i = 1; i < 10; i++) {
      const across = THREE.MathUtils.lerp(box.min.x, box.max.x, i / 10);
      const ray = new THREE.Raycaster(new THREE.Vector3(across, box.max.y - 0.001, z), new THREE.Vector3(0, 0, -1));
      const face = ray.intersectObject(flap)[0]!;
      const wall = ray.intersectObjects(panels)[0];
      if (!wall) continue;
      const depth = wall.distance - face.distance;
      assert.ok(depth > -0.001, `${label} behind the arch at ${across}`);
      if (depth <= 0.0101) seated++;
    }
    assert.ok(seated >= 2, `${label} has only ${seated} mounting points`);
    geometry.dispose();
  }
  panels.forEach((p) => p.geometry.dispose());
  material.dispose();
}

// The roof bar is available on every car. Check both soles against the actual
// exported roof, including its crown and the raised air intakes on the rally cars.
for (const model of CARS) {
  const file = model.body === 'kvarn240Turbo' ? 'kvarn240' : model.body;
  const data = ((await import(`../src/render/models/${file}.ts`)) as Record<string, ModelData>)[file]!;
  const bar = buildLightBar(model.body, uniform(1));
  bar.updateMatrixWorld();
  const [rail, left, right, ...lamps] = bar.children as THREE.Mesh[];
  const beam = new THREE.Box3().setFromObject(rail!);
  assert.equal(lamps.length, 8, `${model.body}: expected four housings and four lenses`);
  for (let i = 0; i < lamps.length; i += 2) {
    const housing = new THREE.Box3().setFromObject(lamps[i]!);
    const lens = new THREE.Box3().setFromObject(lamps[i + 1]!);
    const overlap = beam.max.y - housing.min.y;
    assert.ok(beam.intersectsBox(housing) && overlap < 0.003, `${model.body}: lamp base must sit on the rail`);
    assert.ok(housing.containsBox(lens) && lens.min.y > beam.max.y + 0.01, `${model.body}: lens must sit in the rim above the rail`);
  }
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  // Only the Corbeau 5 aerial comes off with the bar fitted. All fixed aerials must clear it.
  const removable = data.parts.filter((p) => p.name === REMOVABLE_AERIAL);
  assert.equal(removable.length, model.body === 'corbeauGt' ? 1 : 0, model.body);
  const panels = data.parts.filter((p) => (p.name.startsWith('body') || p.name === 'antenna') && p.name !== REMOVABLE_AERIAL).map((p) => {
    const mesh = new THREE.Mesh(partGeometry(p), material);
    mesh.position.set(...p.at);
    mesh.updateMatrixWorld();
    return mesh;
  }).filter((m) => new THREE.Box3().setFromObject(m).max.y > beam.min.y - 0.15);
  for (const foot of [left!, right!]) {
    const box = new THREE.Box3().setFromObject(foot);
    assert.ok(beam.intersectsBox(box), `${model.body}: a foot misses the rail`);
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 8; j++) {
      // Stay just inside the edges to avoid missing a triangle on a shared edge.
      const x = THREE.MathUtils.lerp(box.min.x + 0.00001, box.max.x - 0.00001, i / 4);
      const z = THREE.MathUtils.lerp(box.min.z + 0.00001, box.max.z - 0.00001, j / 8);
      const below = new THREE.Raycaster(new THREE.Vector3(x, box.min.y - 0.01, z), new THREE.Vector3(0, 1, 0));
      const above = new THREE.Raycaster(new THREE.Vector3(x, beam.max.y, z), new THREE.Vector3(0, -1, 0));
      const sole = below.intersectObject(foot)[0]!.point.y;
      const roof = above.intersectObjects(panels)[0]!.point.y;
      assert.ok(roof >= sole && roof - sole < 0.006, `${model.body}: roof overlap ${(roof - sole) * 1000} mm at ${x}, ${z}`);
    }
  }
  // Require clearance over the entire footprint, including between the feet.
  const clearance = [rail!, ...lamps].map((m) => new THREE.Box3().setFromObject(m).expandByScalar(0.01));
  const triangle = new THREE.Triangle();
  for (const panel of panels) {
    const index = panel.geometry.index!;
    const position = panel.geometry.getAttribute('position');
    for (let i = 0; i < index.count; i += 3) {
      triangle.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      triangle.a.add(panel.position);
      triangle.b.add(panel.position);
      triangle.c.add(panel.position);
      if (clearance.some((box) => box.intersectsTriangle(triangle))) assert.fail(`${model.body}: roof too close to rail or lamps`);
    }
    panel.geometry.dispose();
  }
  material.dispose();
}

// 2. What can be written: 0–999 as typed, letters in any script, and no name wider than its window.
{
  for (const n of ['0', '7', '007', '00', '42', '999']) assert.ok(isStartNumber(n), n);
  for (const n of ['', '1000', '-1', '1.5', ' 7', '7a', '٣']) assert.ok(!isStartNumber(n), n);
  const write = (text: string) => ok(setLook(start(GL), GL, { texts: { driver: text } }));
  for (const name of ['Åsa Öström', 'José Núñez', "O'Brien", 'Łukasz Żółć', 'Þór', 'Иван Петров', '山田']) assert.equal(wornDecor(write(name), GL).crew!.driver.name, name);
  for (const name of ['<b>x', 'a&b', '"', 'x'.repeat(25)]) assert.equal(setLook(start(GL), GL, { texts: { driver: name } }), 'unknown', name);
  assert.equal(wornDecor(ok(setLook(start(GL), GL, { texts: { number: '0420' } })), GL).number, undefined, 'a save with another text there');
  assert.equal(wornDecor(ok(setLook(start(GL), GL, { texts: { number: '007' } })), GL).number, '007');
  assert.deepEqual(wornDecor(start(GL), GL), {}, 'nothing to begin with');
  // Letters 0.6 wide on average, and i:s that are narrow: it is the width that counts, not how many they are.
  const measure = (text: string) => [...text].reduce((w, c) => w + (/[il.]/.test(c) ? 0.28 : /[MW]/.test(c) ? 0.9 : 0.6), 0);
  assert.ok(nameSize('Li', 0.48, measure) === 0.054 && nameSize('Åsa Öström', 0.48, measure) > 0.04);
  assert.ok(nameSize('i'.repeat(20), 0.48, measure) > 0 && nameSize('W'.repeat(20), 0.48, measure) === 0);
  assert.ok(nameSize('Åsa Öström', 0.35, measure) > 0, 'the narrowest window takes an ordinary name');
  console.log('OK   start numbers, names with diacritics, and the width');
}

// 3. Buying: the price in the brief's span, free to switch and restore, nothing back when the car is sold.
{
  for (const items of Object.values(DECOR)) for (const { id, price, slot } of items) assert.ok(['finish', 'stripes'].includes(slot) ? price >= 1000 && price <= 3000 : price >= 300 && price <= 1500, id);
  for (const car of ROAD) {
    const bare = start(car);
    const all = dressed(bare, car);
    const spent = Object.values(DECOR).reduce((sum, items) => sum + items.filter((x) => x.id !== 'finish-metallic' || !model(car).metallic).at(-1)!.price, 0);
    assert.equal(bare.money - all.money, spent, car);
    assert.equal(salePrice(all, car), salePrice(bare, car));
    // Back to the original in each place, and on again, for free.
    let c = all;
    for (const { p, text } of places(car)) if (!text) for (const pick of [0, -1]) { const x = p.choices(c).filter((y) => sold(y.id)).at(pick); if (x && !x.worn) { assert.equal(priceOf(x), 0, `${car} ${p.name}`); c = ok(x.take(c)); } }
    assert.deepEqual([c.money, wornDecor(c, car)], [all.money, wornDecor(all, car)]);
    const plain = ok(restoreLook(all, car));
    assert.deepEqual([wornDecor(plain, car), plain.garage[car]!.cosmetics], [{}, all.garage[car]!.cosmetics]);
    // It drives the same, to the last digit, in the same class.
    const built = (x: CareerState) => applyUpgrades(model(car).make(), fittedLevels(x, car));
    assert.deepEqual(built(all), built(bare));
    assert.deepEqual(carClass(car, fittedLevels(all, car)), carClass(car, fittedLevels(bare, car)));
  }
  assert.deepEqual(carSpecs(applyUpgrades(model(KAZE).make(), fittedLevels(dressed(start(KAZE), KAZE), KAZE))), carSpecs(model(KAZE).make()));
  const matte = DECOR.finish[0]!;
  const finish = PAINTWORK[0]!.place(GL);
  assert.equal(finish.choices(start(GL))[1]!.take({ ...start(GL), money: matte.price - 1 }), 'poor');
  assert.equal(wornDecor(preview({ ...start(GL), money: 0 }, finish.choices(start(GL))[1]!)!, GL).finish, 'matte', 'tried without the money');
  assert.ok(places(GL).filter(({ p }) => /färg$/.test(p.name)).every(({ p }) => !p.choices(start(GL)).length), 'no colour to choose for what is not there');
  assert.ok(places(GL).every(({ p }) => !p.drives), 'the card shows neither numbers nor class');
  console.log(`OK   ${ROAD.length} road cars: bought once, switched and restored for free, no resale, the same physics and class`);
}

// 4. Sponsors: the discounts, and a main sponsor's livery over the player's paint.
{
  const deal = (name: string): CareerState => ({ ...start(GL), sponsors: { deals: [{ name, since: 0 }] } });
  const price = (c: CareerState, name: string) => priceOf(places(GL).find(({ p }) => p.name === name)!.p.choices(c)[1]!);
  assert.deepEqual([price(deal('Kulörverket'), 'Lackfinish'), price(start(GL), 'Lackfinish')], [1000, 2000]);
  assert.deepEqual([price(deal('Plåtslagarn'), 'Bogseröglor'), price(deal('Plåtslagarn'), 'Vindrutedekal')], [340, 600]);
  const all = dressed(start(GL), GL);
  const { finish: _f, stripes: _s, ...rest } = wornDecor(all, GL);
  assert.deepEqual(wornDecor(all, GL, true), rest, 'only the paint waits for the deal to end');
  console.log('OK   sponsors: their discounts, and their livery over the player\'s finish and stripes');
}

// 5. Each car its own, and only the number, names and flags for the works cars, even from a tampered save.
{
  const two = dressed(start(GL, KAZE), GL);
  assert.deepEqual(wornDecor(two, KAZE), {});
  assert.equal(wornDecor(two, GL).number, '007');
  for (const car of Object.keys(CAR_PRICES).filter(isWorks)) {
    const c = start(car);
    const open = places(car).filter(({ p }) => p.choices(c).length);
    assert.ok(!mountsOf(car) && open.every((l) => l.works), car);
    assert.deepEqual(open.map(({ p }) => p.name), ['Startnummer', 'Förare', 'Förarens flagga', 'Kartläsare', 'Kartläsarens flagga']);
    for (const change of [{ items: { finish: 'finish-matte' } }, { colors: { stripes: 0 } }]) assert.equal(setLook(c, car, change), 'unknown');
    const texts = { number: '1', driver: 'X', 'driver-flag': 'SE' };
    const worn = { number: '1', crew: { driver: { name: 'X', flag: 'SE' }, codriver: {} } };
    assert.deepEqual(wornDecor(ok(setLook(c, car, { texts })), car), worn);
    assert.deepEqual(wornDecor({ ...c, garage: { [car]: { ...c.garage[car]!, look: { texts, items: { finish: 'finish-matte', towhooks: 'towhooks' } } } } }, car), worn);
  }
  console.log('OK   one car at a time, and the works cars with only number, names and flags');
}

// A new car takes over what is written on the last bought car that has any of it, and nothing that costs money.
{
  const LJUNG = 'Ljung 1600 S';
  const NAMI = 'Nami 1.6 Roadster';
  const WORKS = Object.keys(CAR_PRICES).find(isWorks)!;
  const rich = (c: CareerState) => ({ ...c, money: 10_000_000 });
  const first = ok(setLook(dressed(start(GL), GL), GL, { texts: { 'driver-flag': 'SE' } }));
  const second = ok(buyCar(rich(first), KAZE));
  assert.deepEqual([second.garage[KAZE]!.look, second.garage[KAZE]!.cosmetics], [{ texts: first.garage[GL]!.look!.texts }, undefined]);
  const renamed = ok(setLook(second, KAZE, { texts: { driver: 'Li' } }));
  assert.equal(second.garage[GL]!.look!.texts!.driver, 'Åsa Öström', 'the old car keeps its own');
  const works = ok(buyCar(renamed, WORKS));
  assert.deepEqual(works.garage[WORKS]!.look, renamed.garage[KAZE]!.look, 'a works car too');
  const third = ok(buyCar(ok(setLook(works, WORKS, { texts: { driver: 'Bo' } })), LJUNG));
  assert.equal(third.garage[LJUNG]!.look!.texts!.driver, 'Bo', 'from the newest, a works car');
  const emptied = ok(restoreLook(third, LJUNG));
  assert.equal(ok(buyCar(emptied, NAMI)).garage[NAMI]!.look!.texts!.driver, 'Bo', 'past a car with nothing on it');
  assert.equal(ok(buyCar(rich(newCareer()), GL)).garage[GL]!.look, undefined, 'a first car has nothing to take over');
  console.log('OK   a new car takes over number, names and flags from the last bought');
}

// 6. Every name has an English one.
{
  const all = dressed(start(GL), GL);
  const names = [...LOOKS.flatMap((l) => (l.group ? [l.group] : [])), ...places(GL).flatMap(({ p, text }) => [p.name, ...(text ? [] : p.choices(all).map((c) => c.name))]), ...Object.values(FLAGS).map((f) => f.name), ...DECOR_COLORS.map((c) => c.name)];
  assert.deepEqual(names.filter((n) => !(n in EN_NAMES)), []);
  for (const color of Object.values(DECOR_DEFAULTS)) assert.ok(DECOR_COLORS.some((c) => c.color === color));
  console.log('OK   names in both languages');
}

// 7. Two glasses in one lamp: a cross of tape in the middle of each, also where a glass has a crease of doubled vertices.
{
  const half = (x: number) => new THREE.PlaneGeometry(0.1, 0.2, 2, 2).translate(x, 0, 0);
  const lamp = mergeGeometries([half(-0.05), half(0.05), half(0.35)]);
  const [pos, off] = [lamp.getAttribute('position'), headTape(lamp).geometry.getAttribute('tape')];
  const crossed = new Set<string>();
  for (let i = 0; i < pos.count; i++) if (Math.hypot(off.getX(i), off.getY(i)) < 1e-6) crossed.add(`${pos.getX(i).toFixed(2)} ${pos.getY(i).toFixed(2)}`.replaceAll('-0.00', '0.00'));
  assert.deepEqual([...crossed].sort(), ['0.00 0.00', '0.35 0.00']);
  const only = headTape(lamp, true).geometry.getIndex()!;
  assert.ok(only.count === 48 && [...only.array].every((i) => pos.getX(i) < 0.2), 'only the largest glass');
  console.log('OK   headlamp tape: a cross on each glass, or only the largest');
}

// Factory tips stay in the model. Only five bodies get the large competition silencer.
{
  const cans = new Set<string>();
  for (const { body } of CARS) {
    assert.equal(tailpipeStyle(body), undefined);
    assert.equal(tailpipeStyle(body, 'sport'), 'sport');
    assert.equal(tailpipeStyle(body, 'steel'), 'steel');
    const race = tailpipeStyle(body, 'race');
    if (race === 'can') cans.add(body);
    else if (body === 'henryHatch') assert.equal(race, 'slash');
    else if (body === 'corbeauRally') assert.equal(race, 'brushed');
    else assert.equal(race, body === 'volpeTurbo' || body === 'soraRally' || body === 'brenner5t' ? undefined : 'steel', body);
  }
  assert.deepEqual(cans, new Set(['kaze18r', 'nami16', 'hoshi4wd', 'soraTurbo', 'arashiTurbo']));
  console.log('OK   exhaust tips and competition silencers');
}
