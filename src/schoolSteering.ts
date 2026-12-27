import type { Stage } from './physics/stage';
import { SlushK } from './physics/slushK';
import type { Car, Input } from './physics/car';

// Percent changes relative to the stock ramp and rack. Never compound the two rates.
export type Tune = { soft: number; release: number; counter: number };
export const stock: Tune = { soft: 0, release: 0, counter: 0 };

export const profiles = {
  stock,
  light: { soft: 10, release: 15, counter: 10 },
  balance: { soft: 15, release: 30, counter: 25 },
} satisfies Record<string, Tune>;

export class SchoolSteering {
  profile: keyof typeof profiles = 'stock';
  get tune() { return profiles[this.profile]; }

  private last = 0;
  private held = 0;
  private neutral = true;
  key = 0;

  steerTime(dt: number, key: number, previous: number, tune: Tune) {
    this.key = key;
    if (key !== this.last) {
      this.last = key;
      this.held = 0;
      this.neutral = previous === 0;
    }
    const softTime = Math.max(0, Math.min(dt, 0.1 - this.held));
    this.held += dt;
    return key && this.neutral ? dt - softTime * tune.soft / 100 : dt;
  }

  step(car: Car, input: Input, dt: number, tune: Tune) {
    const rack = car.params.steer;
    const base = rack.centerRate;
    // Left turn has negative lateral speed. A right key is then active countersteer.
    const extra = !this.key ? tune.release : this.key * car.lateralSpeed > 0 &&
      Math.abs(car.lateralSpeed) > Math.abs(car.forwardSpeed) * Math.tan(5 * Math.PI / 180) ? tune.counter : 0;
    if (!extra || !input.keySteer) return car.step(dt, input);
    rack.centerRate = base * (1 + extra / 100);
    try { car.step(dt, input); } finally { rack.centerRate = base; }
  }
}

// The RWD snow reference is a keyboard preset, independent of tyre and chassis tuning.
export const rwdSnowReference = { profile: 'balance', spin: 'late', softThrottle: true } as const;

export function applyWinterKeyboardDefaults(
  stage: { winter?: boolean },
  car: Car,
  controls: { schoolSteering?: SchoolSteering; softKeyThrottle: boolean },
) {
  if (!stage.winter || car.params.frontShare !== 0) return false;
  const steering = new SchoolSteering();
  steering.profile = rwdSnowReference.profile;
  controls.schoolSteering = steering;
  controls.softKeyThrottle = rwdSnowReference.softThrottle;
  car.assists.schoolSpin = rwdSnowReference.spin;
  if (car.world.weather === 'thaw' && car.params.tyre === 'snow') car.slush = new SlushK();
  return true;
}

// Follow the road through mixed stages so clipping the verge doesn't change the steering.
export function gravelKeyboardSteering(stage: Stage, car: Car) {
  if (stage.def.winter || car.params.frontShare !== 0) return;
  const wet = ['rain', 'wetClear', 'wetOvercast'].includes(stage.weather);
  if (!wet && !['clear', 'overcast', 'fog'].includes(stage.weather)) return;
  if (!stage.def.points.some(p => p.surface === 'gravel')) return;
  const allGravel = stage.def.points.every(p => p.surface === 'gravel');
  const steering = new SchoolSteering();
  const profile = wet ? 'balance' : 'light';
  return {
    preset: wet ? 'rwd-wet-gravel-A' : 'rwd-dry-gravel-light',
    select() {
      const gravel = allGravel || stage.project(car.pos.x, car.pos.z).surface === 'gravel';
      steering.profile = gravel ? profile : 'stock';
      return steering;
    },
  } as const;
}
