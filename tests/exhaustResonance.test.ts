import assert from 'node:assert/strict';
import { EXHAUST_RESPONSES, resonanceDb } from '../src/exhaustResonance';
import { CARS } from '../src/physics/params';

for (const model of CARS) {
  const name = model.make().name;
  const response = EXHAUST_RESPONSES[name];
  assert.ok(response, name);
  assert.ok(response.depth >= 0 && response.depth <= 1);
  for (const band of [response.body, response.edge]) {
    assert.ok(band[0] > 0 && band[0] < 2000);
    assert.ok(resonanceDb(band, 0, 1) === 0);
    assert.equal(resonanceDb(band, 0.45, 1), band[1]);
    assert.equal(resonanceDb(band, 1, 1), band[2]);
    assert.equal(resonanceDb(band, 1, 0), band[2] * 0.25);
  }
}
