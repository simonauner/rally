/** What a build does when driven, for tests/parts.test.ts and tools/partsTable.ts. Each is measured the same way every time. */

import { Car } from '../src/physics/car';
import { interp } from '../src/physics/drivetrain';
import type { CarParams } from '../src/physics/params';
import { FlatWorld } from '../src/physics/specs';
import type { SurfaceId } from '../src/physics/surfaces';

const DT = 1 / 240;

/** Separate short corrugations from long dips so their opposite damping responses do not mask each other. */
type RoughProfile = 'mixed' | 'washboard' | 'dips';

class Rough extends FlatWorld {
  constructor(private readonly profile: RoughProfile) {
    super('gravel');
  }
  override heightAt(x = 0, z = 0) {
    const washboard = 0.03 * Math.sin((2 * Math.PI * z) / 5 + (x > 0 ? 1.2 : 0));
    const dips = 0.12 * Math.sin((2 * Math.PI * z) / 26);
    if (this.profile === 'washboard') return washboard;
    if (this.profile === 'dips') return dips;
    return washboard + dips;
  }
}

/** Torque (Nm) at a rev, with full boost. */
export const torqueAt = (p: CarParams, rpm: number) => interp(p.engine.curveRpm, p.engine.curveNm, rpm);

/** Peak power in hp within the rev limit. */
export function hp({ engine: e }: CarParams): number {
  let best = 0;
  for (let rpm = e.idleRpm; rpm <= e.limiterRpm; rpm += 25) best = Math.max(best, (interp(e.curveRpm, e.curveNm, rpm) * rpm * Math.PI) / 30 / 735.5);
  return best;
}

export interface Run {
  /** Seconds from a standstill to 100, and from 60 to 120 km/h; NaN if never. */
  to100: number;
  from60to120: number;
  topKmh: number;
  /** Shifts down on the way, which the automatic should never make at full throttle, and the highest gear. */
  down: number;
  gear: number;
}

const runs = new Map<string, Run>();
/** Full throttle from a standstill on a flat surface with the automatic gearbox, as the player drives: to 120 km/h, or for `seconds`. */
export function run(p: CarParams, surface: SurfaceId = 'gravel', seconds?: number): Run {
  const key = JSON.stringify([p, surface, seconds]);
  const known = runs.get(key);
  if (known) return known;
  const car = new Car(p, new FlatWorld(surface));
  const out: Run = { to100: NaN, from60to120: NaN, topKmh: 0, down: 0, gear: 1 };
  let at60 = NaN;
  for (let t = 0; seconds ? t < seconds : t < 40 && Number.isNaN(out.from60to120); t += DT) {
    const before = car.drivetrain.gear;
    car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    const kmh = car.forwardSpeed * 3.6;
    if (car.drivetrain.gear < before) out.down++;
    out.gear = Math.max(out.gear, car.drivetrain.gear);
    out.topKmh = Math.max(out.topKmh, kmh);
    if (kmh >= 60 && Number.isNaN(at60)) at60 = t;
    if (kmh >= 100 && Number.isNaN(out.to100)) out.to100 = t;
    if (kmh >= 120 && Number.isNaN(out.from60to120)) out.from60to120 = t - at60;
  }
  runs.set(key, out);
  return out;
}

export interface Ride {
  /** Share of the time each wheel spends off the ground, % . */
  airborne: number;
  /** How fast the body pitches and rolls, degrees a second (root mean square). */
  shake: number;
}

/** Held at 80 km/h over a rough road, steering gently from side to side. */
export function rough(p: CarParams, profile: RoughProfile = 'mixed'): Ride {
  const car = new Car(p, new Rough(profile));
  car.reset(0, 0, 0, 80 / 3.6);
  let air = 0;
  let turn = 0;
  let n = 0;
  for (let t = 0; t < 12; t += DT) {
    car.step(DT, { throttle: car.forwardSpeed < 80 / 3.6 ? 0.8 : 0, brake: 0, steer: 0.1 * Math.sin(t * 2), handbrake: 0 });
    if (t < 1) continue;
    n++;
    air += car.wheels.filter((w) => !w.contact).length / 4;
    const local = car.angVel.clone().applyQuaternion(car.quatInv);
    turn += local.x ** 2 + local.z ** 2;
  }
  return { airborne: (air / n) * 100, shake: (Math.sqrt(turn / n) * 180) / Math.PI };
}

export interface Corner {
  /** How far the body leans in a steady corner, degrees. */
  roll: number;
  /** The path's radius (m) at full throttle and full steering: larger is more understeer. */
  radius: number;
  /** How far the tail hangs out then, degrees. */
  slide: number;
}

/** Full steering from 60 km/h, at `throttle`, with the game's own steering help off. */
export function corner(p: CarParams, surface: SurfaceId = 'gravel', throttle = 0.5): Corner {
  const car = new Car(p, new FlatWorld(surface));
  Object.assign(car.assists, { tc: false, steerAssist: 0 });
  car.reset(0, 0, 0, 60 / 3.6);
  let [roll, distance, turned, slide, n] = [0, 0, 0, 0, 0];
  let last = 0;
  for (let t = 0; t < 3; t += DT) {
    car.step(DT, { throttle, brake: 0, steer: 1, handbrake: 0 });
    const way = Math.atan2(car.vel.x, car.vel.z);
    if (t > 1) {
      turned += Math.abs(Math.atan2(Math.sin(way - last), Math.cos(way - last)));
      distance += car.vel.length() * DT;
      const left = car.pos.clone().set(1, 0, 0).applyQuaternion(car.quat);
      roll += Math.abs(Math.asin(left.y));
      slide += Math.abs(Math.atan2(car.lateralSpeed, car.forwardSpeed));
      n++;
    }
    last = way;
  }
  const degrees = (x: number) => (x / n) * (180 / Math.PI);
  return { roll: degrees(roll), radius: distance / turned, slide: degrees(slide) };
}
