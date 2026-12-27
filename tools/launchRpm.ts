/** Run with node --import tsx tools/launchRpm.ts (add --works for factory kits). Times are 0–30 km/h from GO, in seconds. */
import { applyUpgrades } from '../src/career/career';
import { Car, keySpinLimit } from '../src/physics/car';
import { CARS, type CarModel } from '../src/physics/params';
import { FlatWorld } from '../src/physics/specs';
import { applyWinterKeyboardDefaults } from '../src/schoolSteering';
import { DT, idle, run } from '../tests/sim';

const works = process.argv.includes('--works');
const build = (model: CarModel) => works ? applyUpgrades(model.make(), {}) : model.make();

function launch(model: CarModel, rpm: number | undefined, surface: 'gravel' | 'snow' | 'asphalt') {
  const p = build(model);
  if (rpm !== undefined) p.keyLaunchRpm = { stock: rpm, works: rpm };
  p.tyre = surface === 'asphalt' ? 'tarmac' : surface;
  const car = new Car(p, new FlatWorld(surface));
  Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: keySpinLimit(p.frontShare) });
  applyWinterKeyboardDefaults({ winter: surface === 'snow' }, car, { softKeyThrottle: false });
  const gas = { ...idle, throttle: 1 };
  run(car, 1, () => ({ ...gas, neutral: true, brake: 1, handbrake: 1 }));
  for (let step = 1; step <= 10 / DT; step++) {
    car.step(DT, gas);
    if (car.forwardSpeed >= 30 / 3.6) return step * DT;
  }
  return Infinity;
}

console.log('Car | current rpm | best rpm | selected rpm | gravel current/best/selected | snow current/selected | asphalt current/selected');
for (const model of CARS) {
  if (works && !model.livery) continue;
  const { name, engine, keyLaunchRpm } = build(model);
  const results = [];
  for (let rpm = Math.ceil(engine.idleRpm / 100) * 100; rpm < engine.limiterRpm; rpm += 100) {
    results.push({ rpm, time: launch(model, rpm, 'gravel') });
  }
  const best = results.reduce((a, b) => a.time <= b.time ? a : b);
  if (!Number.isFinite(best.time)) throw new Error(name);
  const selected = results.filter(r => r.time <= best.time + 0.02).at(-1)!;
  const current = (works ? keyLaunchRpm?.works : keyLaunchRpm?.stock) ?? engine.launchRpm;
  const actual = launch(model, undefined, 'gravel');
  if (current !== selected.rpm || actual !== selected.time) process.exitCode = 1;
  const times = [actual, best.time, selected.time,
    launch(model, undefined, 'snow'), launch(model, selected.rpm, 'snow'),
    launch(model, undefined, 'asphalt'), launch(model, selected.rpm, 'asphalt')];
  console.log(name, current, best.rpm, selected.rpm, ...times.map(t => t.toFixed(4)));
}
