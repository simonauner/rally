import assert from 'node:assert/strict';
import { SoundComparison, passSeconds } from '../src/soundComparison';

const run = new SoundComparison();
const frames: number[][] = [];
let second = false, i = 0;
assert.equal(run.view, 'förarvy');
while (run.advance(second ? 1 / 37 : 1 / 60, car => {
  const values = [car.speed, car.drivetrain.rpm, run.throttle, ...car.wheels.flatMap(w => [w.fz, w.kappa, w.tanAlpha])];
  if (second) assert.deepEqual(values, frames[i++]);
  else frames.push(values);
}, () => {
  assert.equal(run.view, 'bakifrån nära');
  second = true;
})) {}
assert.equal(i, passSeconds * 240);
assert.equal(frames.length, i);
assert.ok(frames.some(([speed]) => speed! > 100 / 3.6));
