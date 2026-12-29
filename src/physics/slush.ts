import type { Car, Input } from './car';
import { TYRE_SURFACES } from './surfaces';

// Packed-road baseline used in the common F trials, independent of the stage geometry.
export const slushGripFactor = 0.90 / 0.80;
export const slushTyre = { ...TYRE_SURFACES.snow.snow, peakTanSlipAngle: 0.17 };

export class SlushKeyboard {
  cap = 1;
  handbrakeTime = 0;

  reset() {
    this.cap = 1;
    this.handbrakeTime = 0;
  }

  active(car: Car) {
    return car.assists.spinLimit > 0 && car.slushPhysics && car.params.frontShare === 0;
  }

  // Read the previous physics step before Sen 2. Never raise the driver's pedal.
  pedal(car: Car, input: Input, dt: number): Input {
    if (!this.active(car) || input.neutral || car.drivetrain.gear < 0 || input.handbrake > 0.1) {
      this.cap = 1;
      return input;
    }
    const kappa = Math.min(car.wheels[2]!.kappa, car.wheels[3]!.kappa);
    const slip = Math.atan2(Math.abs(car.lateralSpeed), Math.abs(car.forwardSpeed)) * 180 / Math.PI;
    const fade = Math.max(0, Math.min(1, (15 - slip) / 10));
    const target = 1 - fade * Math.min(0.85, Math.max(0, (kappa - 0.18) * 2.5));
    this.cap += (target - this.cap) * dt / (target < this.cap ? 0.05 : 0.18);
    return this.cap < input.throttle ? { ...input, throttle: this.cap } : input;
  }
}
