import assert from 'node:assert/strict';
import { Car } from '../src/physics/car';
import { CARS } from '../src/physics/params';
import { FlatWorld } from '../src/physics/specs';
import { TEST_OBSTACLES } from '../src/physics/stages';
import { ChaseVibration } from '../src/render/chaseVibration';
import { DT, idle, run } from './sim';

const jump = TEST_OBSTACLES.find((o) => o.name === 'medium jump')!;
class JumpRoad extends FlatWorld {
  override heightAt(_x = 0, z = 0) {
    return z >= 35 && z < 35 + jump.length ? jump.height(z - 35) : 0;
  }
}

for (const body of ['kvarn240', 'henryHatch']) {
  const car = new Car(CARS.find((m) => m.body === body)!.make(), new JumpRoad('gravel'));
  const vibration = new ChaseVibration();
  car.reset(0, 0, 0, 100 / 3.6);
  let air = 0;
  let landing = 0;
  run(car, 3.5, () => idle, (t) => {
    vibration.step(car, DT);
    assert.ok(Math.abs(vibration.y) <= 0.035);
    if (t < 1) return;
    if (car.wheels.every((w) => !w.contact || w.fz <= 0)) {
      air += DT;
      assert.equal(vibration.y, 0);
      assert.equal(vibration.x, 0);
    } else if (air > 0) {
      landing = Math.max(landing, vibration.y);
    }
  });
  assert.ok(air > 0.3 && landing > 0.01, body + ' leaves the road and kicks on landing');
  assert.ok(Math.abs(vibration.y) < 0.01, body + ' settles after landing');
  vibration.reset();
  assert.equal(vibration.y, 0);
  assert.equal(vibration.x, 0);
}
