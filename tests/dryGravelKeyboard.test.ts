import assert from 'node:assert/strict';
import { Car } from '../src/physics/car';
import { CARS, kvarn240 } from '../src/physics/params';
import { Stage, STAGE_GRINSBOL, STAGE_NAS, stageByName } from '../src/physics/stage';
import { dryGravelKeyboardSteering } from '../src/schoolSteering';

const road = new Stage(stageByName('Tollesrud')!);
for (const model of CARS) {
  const car = new Car(model.make(), road);
  for (const weather of ['clear', 'overcast', 'fog', 'thaw', 'snowfall', 'rain', 'wetClear', 'wetOvercast'] as const) {
    road.weather = weather;
    const enabled = car.params.frontShare === 0 && ['clear', 'overcast', 'fog'].includes(weather);
    const steering = dryGravelKeyboardSteering(road, car)?.();
    assert.equal(steering?.profile, enabled ? 'light' : undefined, car.params.name + ' ' + weather);
    if (steering) {
      assert.deepEqual(steering.tune, { soft: 10, release: 15, counter: 10 });
      assert(Math.abs(steering.steerTime(0.05, 1, 0, steering.tune) - 0.045) < 1e-12);
    }
  }
}

const winter = new Stage(STAGE_NAS);
assert.equal(dryGravelKeyboardSteering(winter, new Car(kvarn240(), winter)), undefined);
const mixed = new Stage(STAGE_GRINSBOL);
const car = new Car(kvarn240(), mixed);
const select = dryGravelKeyboardSteering(mixed, car)!;
const seen = new Set<string>();
for (let s = 20; s < mixed.finish; s += 10) {
  const { x, z } = mixed.poseAt(s);
  car.pos.set(x, 0, z);
  const surface = mixed.project(x, z).surface;
  seen.add(surface);
  assert.equal(select().profile, surface === 'gravel' ? 'light' : 'stock');
}
assert(seen.has('asphalt') && seen.has('gravel'));
console.log('Dry gravel keyboard defaults checked for', CARS.length, 'cars and mixed surfaces on Grinsbol');
