import { applyWinterKeyboardDefaults } from '../schoolSteering';
import { Car, keySpinLimit } from './car';
import type { CarParams, LaunchRpm } from './params';
import { FlatWorld } from './specs';
import type { Weather } from './weather';

const DT = 1 / 240;
const gas = { throttle: 1, brake: 0, steer: 0, handbrake: 0 };
const hold = { ...gas, neutral: true, brake: 1, handbrake: 1 };

export type Road = keyof LaunchRpm;
export const roads: Road[] = ['gravel', 'asphalt', 'snow'];

// Same countdown and keyboard assists as a standing stage start. Keep the actual tyre and build.
export function launchTime(params: CarParams, road: Road, weather: Weather, rpm?: number, winter = road === 'snow', onStep?: (car: Car, seconds: number) => void) {
  const world = new FlatWorld(road);
  world.weather = weather;
  const car = new Car(params, world, rpm === undefined ? undefined : { [road]: rpm });
  Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: keySpinLimit(params.frontShare) });
  applyWinterKeyboardDefaults({ winter }, car, { softKeyThrottle: false });
  for (let i = 0; i < 1 / DT; i++) car.step(DT, hold);
  for (let step = 1; step <= 10 / DT; step++) {
    car.step(DT, gas);
    onStep?.(car, step * DT);
    if (car.forwardSpeed >= 30 / 3.6) return step * DT;
  }
  return Infinity;
}

export function sweepLaunch(params: CarParams, road: Road, weather: Weather, winter = road === 'snow') {
  const { idleRpm, limiterRpm } = params.engine;
  let best = { rpm: idleRpm, time: Infinity };
  for (let rpm = Math.ceil(idleRpm / 100) * 100; rpm < limiterRpm; rpm += 100) {
    const time = launchTime(params, road, weather, rpm, winter);
    if (time <= best.time) best = { rpm, time };
  }
  return best;
}

export interface LaunchRequest {
  params: CarParams;
  surfaces: Road[];
  weather: Weather;
  winter: boolean;
}

// Prefer the highest revs on tied times.
export function calibrateLaunch({ params, surfaces, weather, winter }: LaunchRequest) {
  const tune: Partial<LaunchRpm> = {};
  for (const surface of surfaces) {
    const selected = sweepLaunch(params, surface, weather, winter);
    if (Number.isFinite(selected.time)) tune[surface] = selected.rpm;
  }
  return tune;
}
