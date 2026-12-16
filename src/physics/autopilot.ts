import { Vector3 } from 'three';
import type { Car, Input } from './car';
import type { Stage } from './stage';
import { TYRE_GRIP } from './surfaces';

const _fwd = new Vector3();

/**
 * Brings the car to a stop along the road after the finish: steers towards a point ahead of the car on the centre line,
 * brakes fully (ABS keeps it on the road) and pulls the handbrake once stopped. In neutral, because an automatic near
 * standstill takes the brake pedal as "select reverse" and then as throttle: the car would back away from the finish.
 */
export function brakeAlongRoad(stage: Stage, car: Car): Input {
  const s = stage.project(car.pos.x, car.pos.z).s;
  const rolling = car.speed > 1;
  return { throttle: 0, brake: rolling ? 1 : 0, handbrake: rolling ? 0 : 1, steer: steerAlongRoad(stage, car, s), neutral: true };
}

/** Steers towards a point ahead of the car on the centre line. */
function steerAlongRoad(stage: Stage, car: Car, s: number) {
  const look = stage.poseAt(s + 8 + car.speed * 0.5);
  _fwd.set(0, 0, 1).applyQuaternion(car.quat);
  const err = Math.atan2(look.x - car.pos.x, look.z - car.pos.z) - Math.atan2(_fwd.x, _fwd.z);
  return Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4));
}

/** How much the road turns (rad) over 20 m around s. */
export function turnAt(stage: Stage, s: number) {
  const d = stage.poseAt(s + 10).heading - stage.poseAt(s - 10).heading;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

/**
 * Drives along the road at a moderate pace, for the main menu background: the sharpest corner in the
 * next 70 m sets the speed, with lateral acceleration `grip` (m/s²).
 */
export function driveAlongRoad(stage: Stage, car: Car, grip = 7): Input {
  const s = stage.project(car.pos.x, car.pos.z).s;
  let turn = 0;
  for (let d = 0; d <= 70; d += 10) turn = Math.max(turn, Math.abs(turnAt(stage, s + d)));
  const want = Math.min(30, Math.sqrt((grip * 20) / Math.max(turn, 1e-3)));
  const err = want - car.speed;
  return { throttle: Math.max(0, Math.min(1, err * 0.4)), brake: Math.max(0, Math.min(1, -err * 0.25)), handbrake: 0, steer: steerAlongRoad(stage, car, s) };
}

/** The speed-profile driver's knobs, searched per car: lateral grip (g), braking (m/s²), look-ahead, steering gain. */
export interface ProfileParams { mu: number; brake: number; L0: number; Lk: number; gain: number; W: number; lead: number }

/**
 * Searched per stage for a stock Sora on gravel tyres in clear weather, with the time it drives. Right at the limit, so
 * on a stage it was not searched for it may go off: Grinsbol's go off on Dalvik–Nysveden.
 */
export const SORA_PROFILES: Record<string, ProfileParams> = {
  // 160 s; the test driver 226 s.
  Grinsbol: { mu: 0.838, brake: 5.163, L0: 7.948, Lk: 0.781, gain: 4.231, W: 14, lead: 0.192 },
  // 314 s; the test driver 469 s.
  'Dalvik–Nysveden': { mu: 0.807, brake: 4.992, L0: 6.971, Lk: 0.997, gain: 4.339, W: 14, lead: 0.174 },
};

/**
 * Drives a stage flat out for `?autopilot` (dev server only): the fastest speed each metre allows from the road's
 * curvature and the tyres' grip there, lowered so the car can brake down to every later corner in time.
 */
export class ProfileDriver {
  private readonly profile: Float64Array;

  constructor(private readonly stage: Stage, car: Car, private readonly p: ProfileParams = SORA_PROFILES[stage.def.name] ?? SORA_PROFILES.Grinsbol!) {
    const { xs, zs, surfaces } = stage;
    const n = xs.length;
    const tyre = car.params.tyre;
    const grip = (i: number) => TYRE_GRIP[tyre][surfaces[i]!] / TYRE_GRIP.gravel.gravel;
    const h = new Float64Array(n);
    for (let i = 0; i < n - 1; i++) h[i] = Math.atan2(xs[i + 1]! - xs[i]!, zs[i + 1]! - zs[i]!);
    h[n - 1] = h[n - 2]!;
    const v = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = h[Math.max(0, i - p.W)]!;
      const b = h[Math.min(n - 1, i + p.W)]!;
      const k = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) / (2 * p.W);
      v[i] = Math.min(70, Math.sqrt((p.mu * 9.81 * grip(i)) / Math.max(k, 1e-5)));
    }
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i]!, Math.sqrt(v[i + 1]! ** 2 + 2 * p.brake * grip(i)));
    this.profile = v;
  }

  input(car: Car): Input {
    const hit = this.stage.project(car.pos.x, car.pos.z);
    const look = this.stage.poseAt(hit.s + this.p.L0 + car.speed * this.p.Lk);
    _fwd.set(0, 0, 1).applyQuaternion(car.quat);
    const err = Math.atan2(look.x - car.pos.x, look.z - car.pos.z) - Math.atan2(_fwd.x, _fwd.z);
    const n = this.profile.length;
    const target = this.profile[Math.min(n - 1, Math.max(0, Math.round(hit.s + car.speed * this.p.lead)))]!;
    const v = car.forwardSpeed;
    return {
      throttle: v < target ? 1 : 0,
      brake: v > target + 1 ? Math.min(1, (v - target) / 4) : 0,
      handbrake: 0,
      steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * this.p.gain)),
    };
  }
}
