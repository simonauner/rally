/** Dry factory test benchmarks, timed from the start line at two driver settings. */
import { ProfileDriver, SORA_PROFILES } from '../src/physics/autopilot';
import { Car } from '../src/physics/car';
import { loadGround } from '../src/physics/loadGround';
import { CARS } from '../src/physics/params';
import { Stage, stageByName, START_S } from '../src/physics/stage';
import { factoryLoan } from '../src/career/testDrive';

for (const [prefix, road] of [['Brenner', 'Tollesrud'], ['Hoshi', 'Grinsbol'], ['Kaze 1.8 R', 'Grinsbol'], ['Sora 2.0 Turbo', 'Tollesrud']] as const) {
  const loan = factoryLoan(CARS.find(m => m.make().name === prefix || (m.make().name.startsWith(prefix) && m.make().name.endsWith('Rally')))!);
  const def = stageByName(road)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  stage.weather = 'clear';
  for (const pace of [0.85, 0.9, 0.95, 1, 1.05, 1.1]) {
    const car = new Car({ ...loan.model.make(), tyre: 'gravel' }, stage);
    const start = stage.poseAt(START_S - 8);
    car.reset(start.x, start.z, start.heading, 0);
    const profile = SORA_PROFILES.Grinsbol!;
    const driver = new ProfileDriver(stage, car, { ...profile, mu: profile.mu * pace, brake: profile.brake * pace });
    let from = 0;
    for (let i = 0; i < 300 * 240; i++) {
      const s = stage.project(car.pos.x, car.pos.z).s;
      if (!from && s >= START_S) from = i;
      if (s >= stage.finish || i === 300 * 240 - 1) {
        console.log(loan.car, road, def.version, pace, s >= stage.finish ? (i - from) / 240 : 'DNF');
        break;
      }
      car.step(1 / 240, driver.input(car));
    }
  }
}
