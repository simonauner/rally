/**
 * The player's decor (docs/garage/10.md): each model takes it where src/render/mounts.ts says, what is written on the car
 * fits and is kept as written, and none of it reaches another car.
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { CAR_PRICES, carWith, isWorks, newCareer } from '../src/career/career';
import { isStartNumber, wornDecor } from '../src/career/decor';
import { DRESSING, mountsOf } from '../src/career/decorChoices';
import { setLook } from '../src/career/garage';
import { LOOKS } from '../src/career/garageChoices';
import { EN_NAMES } from '../src/i18n';
import { CARS } from '../src/physics/params';
import { FLAGS } from '../src/render/flags';
import { nameSize } from '../src/render/glassDecals';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { extraParts, surfaceAt } from '../src/render/raceDetails';
import { MOUNTS } from '../src/render/mounts';

const GL = 'Kvarn 240 GL';
const KAZE = 'Kaze 1.8 R';
const ok = (r: CareerState | string | null): CareerState => {
  if (typeof r !== 'object' || !r) throw new Error(String(r));
  assert.ok(isCareerState(r));
  return r;
};
const model = (car: string) => CARS.find((m) => m.make().name === car)!;
const ROAD = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
const start = (...cars: string[]): CareerState => ({ ...newCareer(), money: 100_000, garage: Object.fromEntries(cars.map((car) => [car, carWith(car, [])])) });
const places = (car: string) => DRESSING.map((l) => ({ ...l, p: l.place(car) }));
/** Everything there is for the car: the last choice in every place, bought. */
const dressed = (c: CareerState, car: string): CareerState => {
  for (const { p, text } of places(car)) {
    const last = p.choices(c).at(-1)!;
    if (!text && !last.worn) c = ok(last.take(c));
  }
  return ok(setLook(c, car, { texts: { number: '007', driver: 'Åsa Öström', codriver: 'José Núñez' } }));
};

// 1. The mounts against the models: the names wholly on the side windows, hooks on a bumper, pins on the bonnet.
for (const car of ROAD) {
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
  // The strip's foot is on glass across the middle of the screen, and its top is where the glass ends.
  const [low, high] = mounts.windscreen!;
  const ahead = (h: number) => first(new THREE.Vector3(0, h, 5), new THREE.Vector3(0, 0, -1));
  assert.ok(ahead(low)?.glass && ahead(high - 0.02)?.glass && !ahead(high + 0.02)?.glass, `${car}: the windscreen's strip`);
  // A driver sits some 0.35 m behind the screen: the strip takes no more than the top tenth of a metre.
  assert.ok(high - low < 0.1, `${car}: the strip is too deep`);
  const extras = extraParts(data, mounts, { mudflaps: 0, towHooks: true, bonnetPins: true }, m.make().wheels, m.make().wheelRadius);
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

// 3. Each car its own, and none for the works cars, not even from a tampered save.
{
  const two = dressed(start(GL, KAZE), GL);
  assert.deepEqual(wornDecor(two, KAZE), {});
  assert.equal(wornDecor(two, GL).number, '007');
  for (const car of Object.keys(CAR_PRICES).filter(isWorks)) {
    const c = start(car);
    assert.ok(!mountsOf(car) && places(car).every(({ p }) => !p.choices(c).length), car);
    assert.equal(setLook(c, car, { texts: { number: '1' } }), 'unknown');
    assert.deepEqual(wornDecor({ ...c, garage: { [car]: { ...c.garage[car]!, look: { texts: { number: '1', driver: 'X' } } } } }, car), {});
  }
  console.log('OK   one car at a time, and the works cars as they left the factory');
}

// 4. Every name has an English one.
{
  const all = dressed(start(GL), GL);
  const names = [...LOOKS.flatMap((l) => (l.group ? [l.group] : [])), ...places(GL).flatMap(({ p, text }) => [p.name, ...(text ? [] : p.choices(all).map((c) => c.name))]), ...Object.values(FLAGS).map((f) => f.name)];
  assert.deepEqual(names.filter((n) => !(n in EN_NAMES)), []);
  console.log('OK   names in both languages');
}
