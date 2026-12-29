import assert from 'node:assert/strict';
import { nextBeams, startBeams, type Beams } from '../src/beams';
import { WEATHER_NAMES, type Weather } from '../src/physics/weather';

for (const weather of Object.keys(WEATHER_NAMES) as Weather[]) {
  for (const mount of ['off', 'roof', 'front'] as const) {
    assert.equal(startBeams(undefined, weather, mount), 'low', `day, ${mount}, ${weather}`);
    assert.equal(startBeams('night', weather, mount), mount === 'off' ? 'high' : 'bar', `night, ${mount}, ${weather}`);
  }
  for (const light of ['dusk', 'dawn'] as const) {
    assert.equal(startBeams(light, weather, 'roof'), 'bar', `${light}, roof, ${weather}`);
    assert.equal(startBeams(light, weather, 'front'), weather === 'rain' ? 'bar' : 'low', `${light}, front, ${weather}`);
    assert.equal(startBeams(light, weather, 'off'), weather === 'rain' ? 'high' : 'low', `${light}, off, ${weather}`);
  }
}
const presses = (from: Beams, bar: boolean) => [1, 2, 3].map(() => (from = nextBeams(from, bar)));
assert.deepEqual(presses('low', true), ['high', 'bar', 'low']);
assert.deepEqual(presses('low', false), ['high', 'low', 'high']);
// The bar broke while it was lit.
assert.equal(nextBeams('bar', false), 'low');
console.log('OK   which beams a stage starts with, and the light key');
