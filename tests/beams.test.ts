import assert from 'node:assert/strict';
import { nextBeams, startBeams, type Beams } from '../src/beams';
import { WEATHER_NAMES, type Weather } from '../src/physics/weather';

for (const weather of Object.keys(WEATHER_NAMES) as Weather[]) {
  assert.equal(startBeams(undefined, weather, true), 'low', `day, ${weather}`);
  assert.equal(startBeams('night', weather, false), 'high', `night, ${weather}`);
  assert.equal(startBeams('night', weather, true), 'bar', `night with a bar, ${weather}`);
  for (const light of ['dusk', 'dawn'] as const) assert.equal(startBeams(light, weather, false), weather === 'rain' ? 'high' : 'low', `${light}, ${weather}`);
}
const presses = (from: Beams, bar: boolean) => [1, 2, 3].map(() => (from = nextBeams(from, bar)));
assert.deepEqual(presses('low', true), ['high', 'bar', 'low']);
assert.deepEqual(presses('low', false), ['high', 'low', 'high']);
// The bar broke while it was lit.
assert.equal(nextBeams('bar', false), 'low');
console.log('OK   which beams a stage starts with, and the light key');
