import { Car, type Input } from './car';
import { interp } from './drivetrain';
import type { CarParams } from './params';
import type { SurfaceId } from './surfaces';
import { World } from './world';

const DT = 1 / 240;

/** Flat ground with a single surface and no obstacles, for test drives. */
export class FlatWorld extends World {
  constructor(private surface: SurfaceId) {
    super();
    this.boxes.length = 0;
  }
  override heightAt() {
    return 0;
  }
  override surfaceAt(): SurfaceId {
    return this.surface;
  }
}

export interface CarSpecs {
  powerKw: number;
  powerRpm: number;
  torqueNm: number;
  torqueRpm: number;
  /** Fraction of the weight on the front axle. */
  frontWeight: number;
  /** Measured at full throttle on flat gravel, with the car's own tyres. NaN if the car never reaches 100. */
  zeroTo100: number;
  /** Top speed on flat asphalt, km/h. */
  topSpeedKmh: number;
  /** Full stops from 100 km/h in a row on gravel before the brakes fade and a stop gets 5 % longer; HARD_STOPS_MAX if they never do. */
  hardStops: number;
  /** Seconds to turn 45° on gravel from 70 km/h with full steering, off the throttle. */
  turnIn: number;
  /** Seconds from 0 to 60 km/h on snow, which the driven wheels decide. NaN if the car never reaches 60. */
  snowTo60: number;
  /** Largest slide angle (degrees) in a quick left-right flick at 80 km/h on gravel. */
  flickSlide: number;
}

export const HARD_STOPS_MAX = 20;

/** The car's specs: engine figures come from the torque curve, acceleration is test-driven in the physics. */
export function carSpecs(p: CarParams): CarSpecs {
  const steps = carSpecSteps(p);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

/** Same measurements, with checkpoints so a menu can pause between batches of physics steps. */
export function* carSpecSteps(p: CarParams): Generator<void, CarSpecs> {
  return {
    ...basicSpecs(p),
    zeroTo100: yield* fullThrottle(p, 'gravel', 30, (car) => car.forwardSpeed >= 100 / 3.6),
    topSpeedKmh: yield* topSpeed(p),
    hardStops: yield* hardStops(p),
    turnIn: turnIn(p),
    snowTo60: yield* fullThrottle(p, 'snow', 30, (car) => car.forwardSpeed >= 60 / 3.6),
    flickSlide: flickSlide(p),
  };
}

/** Available on the first frame of the car card, before its test drives finish. */
export function basicSpecs(p: CarParams) {
  const e = p.engine;
  let powerKw = 0;
  let powerRpm = 0;
  for (let rpm = e.idleRpm; rpm <= e.limiterRpm; rpm += 25) {
    const kw = (interp(e.curveRpm, e.curveNm, rpm) * rpm * 2 * Math.PI) / 60 / 1000;
    if (kw > powerKw) [powerKw, powerRpm] = [kw, rpm];
  }
  const peak = e.curveNm.indexOf(Math.max(...e.curveNm));
  const zF = p.wheels.find((w) => w.front)!.mount[2];
  const zR = p.wheels.find((w) => !w.front)!.mount[2];
  return {
    powerKw,
    powerRpm,
    torqueNm: e.curveNm[peak]!,
    torqueRpm: e.curveRpm[peak]!,
    frontWeight: -zR / (zF - zR),
  };
}

/**
 * The star plot's axes: the values that give 0 and 100. One scale for both classes, with the slowest factory car a bit
 * out from the centre and a fully built one near the rim, so the star grows with upgrades.
 */
const SCALES = {
  zeroTo100: [13, 3.4],
  topSpeedKmh: [150, 290],
  hardStops: [0, HARD_STOPS_MAX],
  turnIn: [2.1, 1.66],
  snowTo60: [18, 5],
  flickSlide: [22, 8],
} as const;

/** 0–100 on one of the star plot's axes, higher is better; 0 if the car never got there (NaN). */
export function score(s: CarSpecs, axis: keyof typeof SCALES): number {
  const [worst, best] = SCALES[axis];
  return Math.min(100, Math.max(0, ((s[axis] - worst) / (best - worst)) * 100 || 0));
}

const full: Input = { throttle: 1, brake: 0, steer: 0, handbrake: 0 };

/** Time until `done` becomes true at full throttle, or NaN. */
function* fullThrottle(p: CarParams, surface: SurfaceId, seconds: number, done: (car: Car) => boolean): Generator<void, number> {
  const car = new Car(p, new FlatWorld(surface));
  let count = 0;
  for (let t = 0; t < seconds; t += DT) {
    if (++count % 480 === 0) yield;
    car.step(DT, full);
    if (done(car)) return t;
  }
  return NaN;
}

function* topSpeed(p: CarParams): Generator<void, number> {
  const car = new Car(p, new FlatWorld('asphalt'));
  let best = 0;
  let count = 0;
  for (let t = 0; t < 90; t += DT) {
    if (++count % 480 === 0) yield;
    car.step(DT, full);
    best = Math.max(best, car.forwardSpeed);
  }
  return best * 3.6;
}

function* hardStops(p: CarParams): Generator<void, number> {
  const car = new Car(p, new FlatWorld('gravel'));
  let first = 0;
  for (let n = 0; n < HARD_STOPS_MAX; n++) {
    yield;
    // Straight back up to 100 with no time to cool off: reset leaves the brake heat.
    car.reset(0, 0, 0, 100 / 3.6);
    for (let i = 0; i < 20 / DT && (i < 10 || car.forwardSpeed > 0.3); i++) car.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: 0 });
    first ||= car.pos.z;
    if (car.pos.z > first * 1.05) return n;
  }
  return HARD_STOPS_MAX;
}

function turnIn(p: CarParams): number {
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 70 / 3.6);
  for (let t = 0; t < 5; t += DT) {
    car.step(DT, { throttle: 0, brake: 0, steer: 1, handbrake: 0 });
    // The way the car goes, not where the nose points: a slide is not a turn.
    if (Math.abs(Math.atan2(car.vel.x, car.vel.z)) > Math.PI / 4) return t;
  }
  return NaN;
}

function flickSlide(p: CarParams): number {
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 80 / 3.6);
  let max = 0;
  for (let t = 0; t < 4; t += DT) {
    car.step(DT, { throttle: 0.6, brake: 0, steer: t < 0.6 ? 1 : t < 1.2 ? -1 : 0, handbrake: 0 });
    max = Math.max(max, Math.abs(Math.atan2(car.lateralSpeed, car.forwardSpeed)));
  }
  return (max * 180) / Math.PI;
}
