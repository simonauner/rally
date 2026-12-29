import assert from 'node:assert/strict';
import { FlatWorld } from '../src/physics/specs';
import { rng } from '../src/physics/rng';
import { LandingDetector, SUSPENSION_SECONDS, landingStrength, renderLanding } from '../src/suspensionSound';
import { applyUpgrades } from '../src/career/career';
import { Car } from '../src/physics/car';
import { kvarn240 } from '../src/physics/params';
import { driveAlongRoad } from '../src/physics/autopilot';
import { Stage, TEST_TRACK } from '../src/physics/stage';
import { DT, idle, makeCar } from './sim';

function drop(height: number, upgrades: Record<string, number> = {}) {
  const car = new Car(applyUpgrades({ ...kvarn240(), tyre: 'tarmac' }, upgrades), new FlatWorld('asphalt'));
  const detector = new LandingDetector();
  const hits: number[] = [];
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
for (const hits of [light, heavy]) assert.equal(hits.length, 1);
assert.ok(heavy[0]! > light[0]!);
assert.notEqual(drop(0.2, { dampers: 3 })[0], light[0]);
assert.ok(landingStrength('Kvarn 240 GL', 2.8, 2.8) > landingStrength('Hoshi 2.0 4WD Rally', 2.8, 2.8));
assert.equal(landingStrength('Hoshi 2.0 4WD Rally', 8, 8), 1);

function touchdown(airSteps: number) {
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  const detector = new LandingDetector();
  for (let i = -airSteps; i < 30; i++) {
    for (const w of car.wheels) {
      w.contact = i >= 0;
      w.length = i < 0 ? 0.15 : 0.14;
      w.fz = i < 0 ? 0 : car.params.mass * 9.81 * (i === 6 ? 3 : 2) / 4;
    }
    const hit = detector.step(car, DT, false);
    if (hit) return hit;
  }
  throw new Error('Missing landing');
}
assert.equal(touchdown(60), touchdown(240));
assert.ok(Math.abs(touchdown(60) - landingStrength('Kvarn 240 GL', 2.4, 3)) < 1e-6);

const car = makeCar(new FlatWorld('gravel'), 'gravel');
const detector = new LandingDetector();
function compress(travel: number) {
  detector.reset();
  for (const w of car.wheels) {
    w.contact = true;
    w.length = 0.13;
    w.fz = car.params.mass * 9.81 / 4;
  }
  for (let i = 0; i < 40; i++) assert.equal(detector.step(car, DT, false), undefined);
  const hits: number[] = [];
  const wheel = car.wheels[0]!;
  wheel.fz *= travel < 0.02 ? 1.15 : 2.5;
  for (let i = 0; i < 80; i++) {
    if (i < 10) wheel.length -= travel / 10;
    const hit = detector.step(car, DT, false);
    if (hit) hits.push(hit);
  }
  return hits;
}
assert.deepEqual(compress(0.013), []);
assert.deepEqual(compress(0.04), []);
// Nor is there any sound of bottoming out.
assert.deepEqual(compress(0.13), []);
// A small compression before take-off stays silent. The landing must
// get through, but the same short flight on the rebound must stay quiet.
function shortHop(collision = false) {
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    for (const w of car.wheels) w.contact = i >= 24;
    if (detector.step(car, DT, collision && i === 26)) hits++;
  }
  return hits;
}
assert.deepEqual(compress(0.013), []);
assert.equal(shortHop(), 1);
assert.equal(shortHop(), 0);
// The body hitting the ground has a sound of its own.
assert.deepEqual(compress(0.013), []);
assert.equal(shortHop(true), 0);

for (const rate of [44100, 48000]) {
  const data = new Float32Array(Math.ceil(rate * SUSPENSION_SECONDS));
  renderLanding(data, rate, rng(17));
  assert.ok(data.every(v => Math.abs(v) <= 1));
  assert.ok(data.some(v => Math.abs(v) > 0.1));
  assert.ok(data[0] === 0 && data[data.length - 1] === 0);
}

// The test track's straights, after the loop, set off a landing at 80 km/h, and its line closes at the start.
{
  const stage = new Stage(TEST_TRACK);
  const [first, last] = [stage.poseAt(0), stage.poseAt(stage.length)];
  assert.ok(Math.hypot(first.x - last.x, first.z - last.z) < 2);
  const car = makeCar(stage, 'gravel');
  const from = stage.length - 1460;
  const p = stage.poseAt(from);
  car.reset(p.x, p.z, p.heading, 22);
  const detector = new LandingDetector();
  let landings = 0;
  let s = from;
  for (let i = 0; i < 240 * 90 && s < stage.length - 100; i++) {
    car.step(DT, { ...driveAlongRoad(stage, car, 5), throttle: car.speed < 22 ? 0.7 : 0, brake: 0 });
    if (detector.step(car, DT, car.damageEvents.some((e) => e.kind === 'ground' && e.impulse >= 150))) landings++;
    car.damageEvents.length = 0;
    s = stage.project(car.pos.x, car.pos.z).s;
  }
  assert.ok(s >= stage.length - 100, `stopped at ${s} of ${stage.length}`);
  assert.ok(landings > 0);
}
