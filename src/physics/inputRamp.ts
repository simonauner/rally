import type { Input } from './car';

/** The same input response in the browser and in headless driving tests. */
export class InputRamp {
  private throttle = 0;
  private brake = 0;
  private steer = 0;

  get currentSteer() { return this.steer; }

  sample(dt: number, speed: number, throttleT: number, brakeT: number, steerT: number, handbrake: number, keySteer: boolean, softThrottle = false, steerDt = dt): Input {
    const ramp = (cur: number, target: number, up: number, down: number) =>
      cur + Math.max(-down * dt, Math.min(up * dt, target - cur));
    this.throttle = softThrottle
      ? ramp(this.throttle, throttleT, 1 / 0.4, 1 / 0.35)
      : ramp(this.throttle, throttleT, 4, 9);
    this.brake = ramp(this.brake, brakeT, 6, 12);
    // Out from the centre at 5/s, back at 7/s, either side. A key tap at speed must not throw the car, so keys turn out
    // more slowly the faster it goes: full lock in 0.2 s standing still, 0.5 s at 108 km/h.
    const out = Math.abs(steerT) > Math.abs(this.steer) && steerT * this.steer >= 0;
    const steerRate = !out ? 7 : keySteer ? 5 / (1 + speed / 20) : 5;
    this.steer += Math.max(-steerRate * steerDt, Math.min(steerRate * steerDt, steerT - this.steer));

    return { throttle: this.throttle, brake: this.brake, steer: this.steer, keySteer, handbrake };
  }
}
