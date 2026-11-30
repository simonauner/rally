// Free roaming (src/physics/freeWorld.ts) on a made-up square: a slope with a pixel step in the elevation data, a gravel
// road across it, a house beside the road and forest around. The road is smooth and drivable, the house is solid and
// the trees stay off the road. Also the OSM and terrain tile helpers (src/mapData.ts).
import { outerRings, surfaceOf, terrarium, tilePixel } from '../src/mapData';
import { Car } from '../src/physics/car';
import { FreeWorld, type FreeMap } from '../src/physics/freeWorld';
import { kvarn240 } from '../src/physics/params';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

const half = 300, step = 10, dn = (2 * half) / step + 1;
const heights = new Float32Array(dn * dn), cover = new Uint8Array(dn * dn).fill(10);
// Rising 5 % northwards, in whole-metre steps as coarse elevation data gives.
for (let j = 0; j < dn; j++) for (let i = 0; i < dn; i++) heights[j * dn + i] = Math.round((j * step - half) * 0.05);
const map: FreeMap = {
  half,
  step,
  heights,
  cover,
  roads: [{ pts: [{ x: 0, z: -280 }, { x: 0, z: 280 }], width: 5, surface: 'gravel' }],
  buildings: [{ id: 1, kind: 'house', walls: 3.5, ring: [{ x: 10, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 8 }, { x: 10, z: 8 }] }],
};
const world = new FreeWorld(map);

const bumps = Math.max(...Array.from({ length: 400 }, (_, k) => -200 + k).map((z) => Math.abs(world.heightAt(0, z + 1) - 2 * world.heightAt(0, z) + world.heightAt(0, z - 1))));
check('the road is smooth over the elevation steps', bumps < 0.02, `largest change of slope ${bumps.toFixed(3)} per m`);
check('surface on and off the road', world.surfaceAt(1, 0) === 'gravel' && world.surfaceAt(8, 30) === 'mud', `${world.surfaceAt(1, 0)}, ${world.surfaceAt(8, 30)}`);
check('trees in the forest but not on the road', world.trees.length > 5000 && world.trees.every((t) => Math.abs(t.x) > 4.5 || Math.abs(t.z) > 280), `${world.trees.length} trees`);
check('no trees in the house', !world.trees.some((t) => t.x > 10 && t.x < 20 && t.z > 0 && t.z < 8), 'none inside the footprint');
const sp = world.spawnNear(30, -100);
check('spawn on the road, heading along it', Math.abs(sp.x) < 1e-6 && Math.abs(sp.z + 100) < 1e-6 && Math.abs(Math.sin(sp.heading)) < 1e-6, `${sp.x.toFixed(1)}, ${sp.z.toFixed(1)}, heading ${sp.heading.toFixed(2)}`);

// Full throttle north along the road for 8 s: it stays on the gravel.
const car = new Car(kvarn240(), world);
car.reset(sp.x, sp.z, 0, 0);
let off = false;
for (let t = 0; t < 8; t += 1 / 240) {
  if (Math.round(t * 240) % 60 === 0) world.near(car.pos.x, car.pos.z);
  car.step(1 / 240, { throttle: 1, brake: 0, steer: 0, handbrake: 0 });
  off ||= world.surfaceAt(car.pos.x, car.pos.z) !== 'gravel';
}
check('the car drives up the road', !off && car.pos.z > -100 + 60 && Number.isFinite(car.pos.y), `${(car.pos.z + 100).toFixed(0)} m, ${(car.speed * 3.6).toFixed(0)} km/h`);

// Into the house's long wall from the road at 10 m/s: it stops at the wall.
car.reset(4, 4, Math.PI / 2, 10);
for (let t = 0; t < 3; t += 1 / 240) {
  if (Math.round(t * 240) % 60 === 0) world.near(car.pos.x, car.pos.z);
  car.step(1 / 240, { throttle: 0.5, brake: 0, steer: 0, handbrake: 0 });
}
check('the house is solid', car.pos.x < 10, `the car's centre at x = ${car.pos.x.toFixed(1)}, the wall at 10`);

// OSM: surface from the tags, and a multipolygon's outer ways joined into a ring.
check('surface from tags', surfaceOf({ highway: 'primary' }) === 'asphalt' && surfaceOf({ highway: 'track' }) === 'gravel' && surfaceOf({ highway: 'track', surface: 'asphalt' }) === 'asphalt', 'primary tarmac, track gravel, surface tag wins');
const ll = (lat: number, lon: number) => ({ lat, lon });
check(
  'multipolygon pieces join into a ring',
  outerRings([{ role: 'outer', geometry: [ll(0, 0), ll(0, 1)] }, { role: 'outer', geometry: [ll(0, 1), ll(1, 1), ll(0, 0)] }, { role: 'inner', geometry: [ll(0.1, 0.1), ll(0.2, 0.2)] }]).length === 1 &&
    outerRings([{ role: 'outer', geometry: [ll(0, 0), ll(0, 1)] }]).length === 0,
  'closed ring kept, open piece and inner role dropped',
);
// Terrarium: (128, 0, 0) is sea level; the tile maths puts Karlstad in tile 4403/2406 at zoom 13.
const tp = tilePixel({ lat: 59.38, lon: 13.5 });
check('terrain tiles', terrarium(new Uint8ClampedArray([128, 10, 128, 255]), 0) === 10.5 && tp.tx === 4403 && tp.ty === 2406, `tile ${tp.tx}/${tp.ty}`);

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nall free roaming tests passed');
