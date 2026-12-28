import assert from 'node:assert/strict';
import { bankExposure, exposure } from '../src/render/bankExposure';
import { loadGround } from '../src/physics/loadGround';
import { Stage } from '../src/physics/stage';
import { STAGES } from '../src/physics/stages';

assert.equal(exposure(3, 3, 3), 0);
assert.equal(exposure(0, -0.2, 0), -1);
assert.equal(exposure(0, 0.2, 0), 1);
assert.equal(exposure(0, 0.6, 1.2), 1);
assert.equal(exposure(1.2, 0.6, 0), 1);

for (const name of ['Grinsbol', 'Rickleån']) {
  const def = STAGES.find(d => d.name === name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  const ys = stage.ys.slice();
  const sample = bankExposure(stage);
  let pockets = 0;
  let faces = 0;
  for (let s = 20; s < stage.finish; s += 3.5) {
    const p = stage.poseAt(s);
    const road = stage.project(p.x, p.z);
    assert.equal(sample(road), 0);
    for (const side of [-1, 1]) {
      for (const edge of [1.5, 3, 5.5, 8]) {
        const site = { s, side, d: road.width / 2 + edge, width: road.width, way: -1 };
        const v = sample(site);
        assert.ok(v >= -1 && v <= 1);
        assert.equal(sample({ ...site, way: 0 }), 0);
        if (v < -0.2) pockets++;
        if (v > 0.2) faces++;
      }
    }
  }
  assert.ok(pockets && faces, name);
  assert.deepEqual(stage.ys, ys);
  console.log(name, pockets, 'hollows,', faces, 'exposed sites');
}
