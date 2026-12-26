import assert from 'node:assert/strict';
import { LAMP_BROKEN } from '../src/physics/car';
import { CARS } from '../src/physics/params';
import { frontFeeds, setFrontFeeds, type LampMode } from '../src/render/frontOptics';

for (const { body } of CARS) {
  const feeds = frontFeeds();
  const separate = ['kaze18r', 'bayern3', 'hoshi4wd', 'volpeTurbo', 'soraRally', 'henryHatch', 'corbeauRally'].includes(body);
  const bumperPosition = body === 'kaze18r' || body === 'nami16';
  const fogLights = body === 'henryTurbo4x4' || body === 'bayern3';
  const drivingLights = body === 'corbeauGt';
  // Reuse the same feeds to catch a circuit that stays on across a mode change.
  function lit(mode: LampMode, fog = false, damage = 0, missing = '') {
    setFrontFeeds(feeds, body, mode, fog, damage, '_L', (name) => name === missing);
    return [feeds.position, feeds.dipped, feeds.high, feeds.bumper].map((feed) => feed.value > 0);
  }
  assert.deepEqual(lit(true), [true, separate, true, drivingLights], body);
  assert.deepEqual(lit('daylight'), [true, true, false, false], body);
  assert.deepEqual(lit('position'), [true, false, false, false], body);
  assert.deepEqual(lit('daylight', true), [true, true, false, fogLights], body);
  assert.deepEqual(lit(false, true), [false, false, false, false], body);
  assert.deepEqual(lit(true, true, 0, 'foglight_L'), [true, separate, true, false], body);
  assert.deepEqual(lit(true, false, LAMP_BROKEN), [bumperPosition, false, false, false], body);
  assert.deepEqual(lit('daylight', false, 0, 'headlight_L'), [bumperPosition, false, false, false], body);
  assert.deepEqual(lit('position', false, 0, 'blinker_L'), [!bumperPosition, false, false, false], body);
  assert.deepEqual(lit('daylight', false, 0, 'headlight_R'), [true, true, false, false], body);
}
console.log('Front lamp circuits checked for all ' + CARS.length + ' cars.');
