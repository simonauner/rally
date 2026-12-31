import assert from 'node:assert/strict';
import { CARS } from '../src/physics/params';
import { basicSpecs, carSpecs, carSpecSteps } from '../src/physics/specs';

// Simulate switching cards and resuming unfinished measurements in a different order.
const pending = CARS.map((m) => {
  const steps = carSpecSteps(m.make());
  const expected = carSpecs(m.make());
  for (const [k, value] of Object.entries(basicSpecs(m.make()))) {
    assert.equal(expected[k as keyof typeof expected], value);
  }
  assert.equal(steps.next().done, false, 'the test drive must yield');
  return { steps, expected };
});
while (pending.length) {
  for (let i = pending.length - 1; i >= 0; i--) {
    const { steps, expected } = pending[i]!;
    const result = steps.next();
    if (!result.done) continue;
    assert.deepEqual(result.value, expected);
    pending.splice(i, 1);
  }
}
console.log('Resumed car specifications match for all', CARS.length, 'cars');
