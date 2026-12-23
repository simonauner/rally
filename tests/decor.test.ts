/** The player's decor (docs/garage/10.md): each model takes it where src/render/mounts.ts says. */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAR_PRICES, isWorks } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { extraParts, surfaceAt } from '../src/render/raceDetails';
import { MOUNTS } from '../src/render/mounts';

const model = (car: string) => CARS.find((m) => m.make().name === car)!;
const ROAD = Object.keys(CAR_PRICES).filter((car) => !isWorks(car));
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
