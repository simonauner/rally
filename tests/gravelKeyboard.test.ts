import assert from 'node:assert/strict';
import { Car } from '../src/physics/car';
import { CARS, kvarn240 } from '../src/physics/params';
import { Stage } from '../src/physics/stage';
import { STAGE_GRINSBOL, STAGE_NAS, stageByName } from '../src/physics/stages';
import { gravelKeyboardSteering } from '../src/schoolSteering';

const road = new Stage(stageByName('Tollesrud')!);
for (const model of CARS) {
  const car = new Car(model.make(), road);
  for (const weather of ['clear', 'overcast', 'fog', 'thaw', 'snowfall', 'rain', 'wetClear', 'wetOvercast'] as const) {
    road.weather = weather;
    const wet = ['rain', 'wetClear', 'wetOvercast'].includes(weather);
    const enabled = car.params.frontShare === 0 && weather !== 'snowfall' && weather !== 'thaw';
    const mode = gravelKeyboardSteering(road, car);
    assert.equal(mode?.preset, enabled ? (wet ? 'rwd-wet-gravel-A' : 'rwd-dry-gravel-light') : undefined);
    const steering = mode?.select();
    assert.equal(steering?.profile, enabled ? (wet ? 'balance' : 'light') : undefined, car.params.name + ' ' + weather);
    if (steering) {
      assert.deepEqual(steering.tune, wet ? { soft: 15, release: 30, counter: 25 } : { soft: 10, release: 15, counter: 10 });
      assert(Math.abs(steering.steerTime(0.05, 1, 0, steering.tune) - (wet ? 0.0425 : 0.045)) < 1e-12);
    }
  }
}

const winter = new Stage(STAGE_NAS);
assert.equal(gravelKeyboardSteering(winter, new Car(kvarn240(), winter)), undefined);
const mixed = new Stage(STAGE_GRINSBOL);
const car = new Car(kvarn240(), mixed);
const dry = gravelKeyboardSteering(mixed, car)!;
mixed.weather = 'rain';
const wet = gravelKeyboardSteering(mixed, car)!;
const seen = new Set<string>();
for (let s = 20; s < mixed.finish; s += 10) {
  const { x, z } = mixed.poseAt(s);
  car.pos.set(x, 0, z);
  const surface = mixed.project(x, z).surface;
  seen.add(surface);
  assert.equal(wet.select().profile, surface === 'gravel' ? 'balance' : 'stock');
  assert.equal(dry.select().profile, surface === 'gravel' ? 'light' : 'stock');
}
assert(seen.has('asphalt') && seen.has('gravel'));
console.log('Wet and dry gravel keyboard defaults checked for', CARS.length, 'cars and mixed surfaces on Grinsbol');
