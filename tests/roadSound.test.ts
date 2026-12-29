import assert from 'node:assert/strict';
import { GravelWheel } from '../src/gravelSound';
import { rng } from '../src/physics/rng';
import { Stage, stageByName } from '../src/physics/stage';
import { roadUnder, TRACK_DRIFT, TRACK_MID, unpavedLaneMiddle } from '../src/render/roadShape';
import { gravelDetail, snowDetail } from '../src/roadSound';
import { balance } from '../src/soundView';

const track = { loose: 0, pool: true };
const edge = { loose: 1, pool: false };
const packed = gravelDetail(track, false, 0);
const loose = gravelDetail(edge, false, 0);
const wet = gravelDetail(track, true, 0);
assert.ok(packed.density < loose.density && packed.roll < loose.roll);
assert.ok(wet.density < packed.density && wet.spray > gravelDetail(edge, true, 0).spray);
assert.equal(packed.spray, 0);
assert.ok(gravelDetail(track, false, 1).density > packed.density);
assert.ok(balance(packed.roll, loose.roll) > 0 && balance(wet.spray, 0) < 0);
assert.equal(gravelDetail(null, false, 0).density, 1);
assert.deepEqual(snowDetail(null, true), { roll: 1, treble: 0, spray: 0 });
assert.ok(snowDetail(track, false).treble > snowDetail(edge, false).treble);
assert.ok(snowDetail(track, true).spray > snowDetail(edge, true).spray);
for (let i = 0; i <= 100; i++) {
  for (const damp of [false, true]) {
    const road = { loose: i / 100, pool: i < 10 };
    const g = gravelDetail(road, damp, 0.5);
    const s = snowDetail(road, damp);
    assert.ok(g.density > 0 && g.density < 2.3 && g.roll > 0 && g.roll < 1.3);
    assert.ok(s.roll > 0 && s.roll < 1.1 && Math.abs(s.treble) <= 3.5);
    assert.ok(g.spray >= 0 && g.spray <= 1 && s.spray >= 0 && s.spray <= 1);
  }
}
function hits(density: number) {
  const gen = new GravelWheel(rng(47));
  const w = { surface: 'gravel' as const, contact: true, fz: 3000, omega: 100, kappa: 0, tanAlpha: 0 };
  let n = 0;
  for (let i = 0; i < 240 * 60; i++) if (gen.step(w, 30, 0.3, 1, true, true, 1 / 240, density)) n++;
  return n;
}
assert.ok(hits(loose.density) > 2 * hits(packed.density));
assert.ok(hits(wet.density) < hits(packed.density));

// Follow the lane as it splits on a wider winter road, on both sides.
const stage = new Stage(stageByName('Rickleån')!);
let pools = 0, tracks = 0;
for (let s = 50; s < stage.finish; s += 2) {
  const pose = stage.poseAt(s);
  const half = stage.project(pose.x, pose.z).width / 2;
  const drift = TRACK_DRIFT.reduce((v, [a, f, p]) => v + a * Math.sin(s * f + p), 0);
  for (const sign of [-1, 1]) {
    const at = (delta: number) => {
      const offset = drift + sign * (unpavedLaneMiddle(half) + delta);
      return roadUnder(stage, pose.x + Math.cos(pose.heading) * offset, pose.z - Math.sin(pose.heading) * offset);
    };
    const rut = at(TRACK_MID), ridge = at(0);
    if (!rut || !ridge) continue;
    assert.ok(rut.loose < ridge.loose);
    if (rut.pool) pools++;
    tracks++;
  }
}
assert.ok(tracks > 1000 && pools > 0 && pools < tracks);
