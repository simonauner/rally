import assert from 'node:assert/strict';
import { Car, keySpinLimit } from '../src/physics/car';
import { CARS, kvarn240Turbo } from '../src/physics/params';
import { STAGES, FULL_STAGES, STAGE_NAS, Stage } from '../src/physics/stage';
import { applyWinterKeyboardDefaults, SchoolSteering } from '../src/schoolSteering';
import { InputRamp } from '../src/physics/inputRamp';
import { DT } from './sim';

const trial = new Stage(STAGE_NAS);
assert.equal(trial.def.name, 'Näs');
const stages = [...STAGES, ...FULL_STAGES];
const winterStages = stages.filter(s => s.winter);
assert(winterStages.includes(STAGE_NAS) && winterStages.some(s => FULL_STAGES.includes(s)));
for (const model of CARS) {
  const car = new Car(model.make(), trial);
  for (const stage of stages) {
    const controls: { softKeyThrottle: boolean; schoolSteering?: SchoolSteering } = { softKeyThrottle: false };
    const enabled = !!stage.winter && car.params.frontShare === 0;
    car.assists.schoolSpin = undefined;
    assert.equal(applyWinterKeyboardDefaults(stage, car, controls), enabled, stage.name + ' ' + car.params.name);
    assert.equal(controls.softKeyThrottle, enabled);
    assert.equal(car.assists.schoolSpin, enabled ? 'late' : undefined);
    assert.equal(controls.schoolSteering?.profile, enabled ? 'balance' : undefined);
  }
}

// Compare the same sequence on the actual stage with a manual preset selection.
function drive(road: Stage, preset: boolean, keys = true) {
  const car = new Car(kvarn240Turbo(), road);
  car.params.tyre = 'studded';
  const controls = { softKeyThrottle: true, schoolSteering: new SchoolSteering() };
  if (preset) assert(applyWinterKeyboardDefaults(road.def, car, controls));
  else if (keys) {
    controls.schoolSteering.profile = 'balance';
    car.assists.schoolSpin = 'late';
  }
  Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: keys ? keySpinLimit(0) : 0 });
  const start = road.poseAt(30);
  car.reset(start.x, start.z, start.heading, 12);
  const ramp = new InputRamp(), steering = controls.schoolSteering;
  const samples = [];
  for (let frame = 0; frame < 120; frame++) {
    const key = frame < 15 ? 0 : frame < 36 ? 1 : frame < 48 ? 0 : frame < 63 ? -1 : 0;
    const input = ramp.sample(1 / 60, car.speed, Number(frame < 70), 0, key, 0, keys,
      keys && controls.softKeyThrottle, keys ? steering.steerTime(1 / 60, key, ramp.currentSteer, steering.tune) : 1 / 60);
    for (let i = 0; i < 4; i++) steering.step(car, input, DT, steering.tune);
    samples.push([input.throttle, input.steer, car.steerAngle, car.assistedThrottle, car.forwardSpeed, car.lateralSpeed]);
  }
  assert(samples.flat().every(Number.isFinite));
  return samples;
}
assert.deepEqual(drive(trial, true), drive(trial, false));
assert.deepEqual(drive(trial, true, false), drive(trial, false, false));

// At 60.65 s in the Turbo log, forward speed fell through 4 m/s while
// ground speed was still 50 km/h. Feed both directions of the same slide.
for (const side of [-1, 1]) {
  const car = new Car(kvarn240Turbo(), trial);
  car.params.tyre = 'studded';
  Object.assign(car.assists, { schoolSpin: 'late', tc: false, steerAssist: 0, spinLimit: keySpinLimit(0) });
  car.reset(0, 0, 0, 14);
  const step = (forward: number, lateral: number, yaw: number) => {
    car.vel.set(-side * lateral, 0, forward).applyQuaternion(car.quat);
    car.angVel.set(0, side * yaw, 0).applyQuaternion(car.quat);
    car.step(DT, { brake: 0, steer: 0, handbrake: 0, keySteer: true, throttle: 1 });
    return car.assistedThrottle;
  };
  for (let i = 0; i < 80; i++) step(12 - i / 10, 12, 1.2);
  for (const forward of [4.08, 3.74, 3.06, 1.75, 0, -0.47]) {
    assert(step(forward, 13.4, 1.2) < 0.2, 'No throttle surge when moving sideways');
  }
  let previous = car.assistedThrottle;
  for (let i = 0; i <= 144; i++) {
    const angle = (90 - i * 0.5) * Math.PI / 180;
    const gas = step(14 * Math.cos(angle), 14 * Math.sin(angle), 0.8);
    assert(gas - previous < 0.05, 'Progressive throttle return');
    if (i >= 130) assert(Math.abs(gas - 1) < 1e-8);
    previous = gas;
  }
}

console.log(winterStages.length, 'winter stages with RWD keyboard defaults. Checked', CARS.length, 'cars on', stages.length, 'stages.');
