/** Check the start settings and 0–30 km/h times. Add --works for factory kits. */
import { applyUpgrades } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { launchTime, roads, sweepLaunch } from '../src/physics/launch';

const works = process.argv.includes('--works');
console.log('Car | surface | launch rpm | seconds');
for (const model of CARS) {
  if (works && !model.livery) continue;
  const p = works ? applyUpgrades(model.make(), {}) : model.make();
  for (const surface of roads) {
    p.tyre = surface === 'asphalt' ? 'tarmac' : surface;
    const rpm = p.factoryLaunch ? sweepLaunch(p, surface, 'clear').rpm : p.engine.launchRpm;
    const time = launchTime(p, surface, 'clear', rpm);
    if (!Number.isFinite(time)) throw new Error(p.name);
    console.log(p.name, surface, rpm, time.toFixed(4));
  }
}
