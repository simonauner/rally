import { applyUpgrades, isWorks, upgradesFor } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { prepareLaunch } from '../src/prepareLaunch';
import { roads, launchTime } from '../src/physics/launch';
import { partsOf } from '../tests/classBuilds';

// Columns: surface, target rpm without/with, 0–30 s without/with, gain in ms,
// and mean positive slip ratio across driven wheels over the first 0.6 s without/with.
for (const model of CARS) {
  const name = model.make().name;
  if (isWorks(name) || !upgradesFor(name).some(u => u.id === 'launch')) continue;
  for (const tuned of [false, true]) {
    const parts = tuned ? partsOf(name, group => group === 'Motor') : {};
    const standard = applyUpgrades(model.make(), parts);
    const kit = applyUpgrades(model.make(), { ...parts, launch: 1 });
    console.log(name, tuned ? 'tuned' : 'stock', standard.fitted?.join(',') ?? '-');
    for (const road of roads) {
      standard.tyre = kit.tyre = road === 'asphalt' ? 'tarmac' : road;
      const stage = { winter: road === 'snow', points: [{ x: 0, z: 0, y: 0, width: 7, surface: road }] };
      const measure = async (p: typeof kit) => {
        const tune = await prepareLaunch(p, stage, 'clear');
        const rpm = tune?.[road] ?? p.engine.launchRpm;
        if (p === kit && !tune?.[road]) throw new Error('Missing launch calibration');
        let slip = 0;
        let samples = 0;
        const time = launchTime(p, road, 'clear', rpm, stage.winter, (car, seconds) => {
          if (seconds > 0.6) return;
          car.wheels.forEach((wheel, i) => {
            if (p.wheels[i]!.front ? p.frontShare > 0 : p.frontShare < 1) {
              slip += Math.max(0, wheel.kappa);
              samples++;
            }
          });
        });
        if (!Number.isFinite(time)) throw new Error(name);
        return { rpm, time, slip: (slip / samples).toFixed(4) };
      };
      const a = await measure(standard);
      const b = await measure(kit);
      console.log(road, a.rpm, b.rpm, a.time.toFixed(4), b.time.toFixed(4), ((a.time - b.time) * 1000).toFixed(1), a.slip, b.slip);
    }
  }
}
