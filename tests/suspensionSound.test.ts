import assert from 'node:assert/strict';
import { FlatWorld } from '../src/physics/specs';
import { rng } from '../src/physics/rng';
import { SUSPENSION_SECONDS, SuspensionDetector, renderSuspension, type SuspensionHit } from '../src/suspensionSound';
import { driveAlongRoad } from '../src/physics/autopilot';
import { Stage, TEST_TRACK } from '../src/physics/stage';
import { DT, idle, makeCar } from './sim';

function drop(height: number) {
  const car = makeCar(new FlatWorld('asphalt'), 'tarmac');
  const detector = new SuspensionDetector();
  const hits: SuspensionHit[] = [];
  for (let i = 0; i < 720; i++) {
    if (i === 241) car.pos.y += height;
    car.step(DT, idle);
    const hit = detector.step(car, DT, false);
    if (hit) hits.push(hit);
  }
  return hits;
}
assert.deepEqual(drop(0), []);
const light = drop(0.2);
const heavy = drop(1);
for (const hits of [light, heavy]) assert.deepEqual(hits.map(h => h.kind), ['landing']);
assert.ok(heavy[0]!.strength > light[0]!.strength);

const car = makeCar(new FlatWorld('gravel'), 'gravel');
const detector = new SuspensionDetector();
function compress(travel: number, collision = false, reset = false) {
  detector.reset();
  for (const w of car.wheels) {
    w.contact = true;
    w.length = 0.13;
    w.fz = car.params.mass * 9.81 / 4;
  }
  for (let i = 0; i < 40; i++) assert.equal(detector.step(car, DT, false), undefined);
  const hits: SuspensionHit[] = [];
  const wheel = car.wheels[0]!;
  wheel.fz *= travel < 0.02 ? 1.15 : 2.5;
  for (let i = 0; i < 80; i++) {
    if (i < 10) wheel.length -= travel / 10;
    if (reset && i === 2) detector.reset();
    const hit = detector.step(car, DT, collision && i === 3);
    if (hit) hits.push(hit);
  }
  return hits;
}
assert.deepEqual(compress(0.013), []);
assert.deepEqual(compress(0.04).map(h => h.kind), ['bump']);
assert.deepEqual(compress(0.13).map(h => h.kind), ['stop']);
// Slowly into the stops: the bump at the start does not hide them.
detector.reset();
const slow: string[] = [];
for (let i = 0; i < 120; i++) {
  for (const w of car.wheels) {
    w.length = 0.13 - Math.min(0.13, Math.max(0, i - 60) * 0.0032);
    w.fz = car.params.mass * 9.81 / 4 * (w.length < 0.01 ? 3 : 1.6);
  }
  const hit = detector.step(car, DT, false);
  if (hit) slow.push(hit.kind);
}
assert.deepEqual(slow, ['bump', 'stop'], String(slow));
assert.deepEqual(compress(0.13, true), []);
assert.deepEqual(compress(0.04, false, true), []);

for (const kind of ['bump', 'stop', 'landing'] as const) {
  for (const rate of [44100, 48000]) {
    const data = new Float32Array(Math.ceil(rate * SUSPENSION_SECONDS));
    renderSuspension(data, rate, kind, rng(17));
    assert.ok(data.every(v => Math.abs(v) <= 1));
    assert.ok(data.some(v => Math.abs(v) > 0.1));
    assert.ok(data[0] === 0 && data[data.length - 1] === 0);
  }
}

// The test track's straights, after the loop, set off every sound at 80 km/h, and its line closes at the start.
{
  const stage = new Stage(TEST_TRACK);
  const [first, last] = [stage.poseAt(0), stage.poseAt(stage.length)];
  assert.ok(Math.hypot(first.x - last.x, first.z - last.z) < 2);
  const car = makeCar(stage, 'gravel');
  const from = stage.length - 1460;
  const p = stage.poseAt(from);
  car.reset(p.x, p.z, p.heading, 22);
  const detector = new SuspensionDetector();
  const kinds = new Set<string>();
  let s = from;
  for (let i = 0; i < 240 * 90 && s < stage.length - 100; i++) {
    car.step(DT, { ...driveAlongRoad(stage, car, 5), throttle: car.speed < 22 ? 0.7 : 0, brake: 0 });
    const hit = detector.step(car, DT, car.damageEvents.some((e) => e.kind === 'ground' && e.impulse >= 150));
    car.damageEvents.length = 0;
    if (hit) kinds.add(hit.kind);
    s = stage.project(car.pos.x, car.pos.z).s;
  }
  assert.ok(s >= stage.length - 100, `stopped at ${s} of ${stage.length}`);
  assert.deepEqual([...kinds].sort(), ['bump', 'landing', 'stop']);
}
