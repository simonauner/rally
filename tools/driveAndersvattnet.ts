/** Drive the full stage with the steering and speed targets of tests/stageWorker.ts.
 * Keep the pilot settings fixed so the comparison survives changes to the test driver.
 * Run with node --import tsx tools/driveAndersvattnet.ts. */
import { Vector3 } from 'three';
import { Car } from '../src/physics/car';
import { arashiTurbo } from '../src/physics/params';
import { loadGround } from '../src/physics/loadGround';
import { bestTyre, Stage, START_S } from '../src/physics/stage';
import { FULL_STAGES, STAGE_HOSJOALVEN } from '../src/physics/stages';
import { TYRE_GRIP, type SurfaceId } from '../src/physics/surfaces';
import { DT, idle, makeCar } from '../tests/sim';

const crest = process.argv.includes('--crest');
const def = crest ? STAGE_HOSJOALVEN : FULL_STAGES.find((d) => d.name === 'Storberget–Flarkån')!;
await loadGround(def.ground);
const stage = new Stage(def);
const tyre = bestTyre(def);
const car = crest ? new Car({ ...arashiTurbo(), tyre }, stage) : makeCar(stage, tyre);
const gripK = (surf: SurfaceId) => Math.sqrt(TYRE_GRIP[tyre][surf] / TYRE_GRIP.gravel.gravel);
// A fixed map position, so denser road points do not change the approach.
const mark = crest ? stage.project(-2343.43, -705.88).s : START_S;
const start = stage.poseAt(crest ? mark - 155 : START_S - 8);
car.reset(start.x, start.z, start.heading, crest ? 8 : 0);
let startTick = -1, maxOver = 0, peak = 0, peakAt = 0, air = 0, partial = 0, sum = 0, outside = 0;
// 20,503 m was the finish before the first joint was corrected.
const splits = crest ? [] : [5000, 10000, 15000, 20000, 20503].filter((s) => s < stage.finish - START_S);
splits.push((crest ? mark + 42 : stage.finish) - START_S);
let airborneSince = -1;
let takeoff = 0;
for (let tick = 0; tick < 2200 / DT; tick++) {
  const hit = stage.project(car.pos.x, car.pos.z);
  const s = hit.s - START_S;
  if (crest && hit.d > 2.25) throw new Error('Too close to the snowbank for a clean measurement');
  // The wheel contacts are not initialized on the reset tick.
  const measuring = s >= 0 && (!crest || hit.s >= mark - 20);
  if (measuring && startTick < 0) startTick = tick;
  if (s >= splits[0]!) {
    console.log(splits.shift(), 'm', (tick - startTick) * DT, 's');
    if (!splits.length) {
      console.log({
        maxOverMetres: maxOver,
        outsideSeconds: outside * DT,
        peakLoadInCarWeights: peak,
        peakMetres: peakAt,
        airborneSeconds: air * DT,
        partialContactSeconds: partial * DT,
        rmsLoadDeviation: Math.sqrt(sum / (tick - startTick)),
      });
      break;
    }
  }
  if (measuring) {
    maxOver = Math.max(maxOver, hit.d - hit.width / 2);
    if (hit.d > hit.width / 2) outside++;
    const contacts = car.wheels.filter((w) => w.contact).length;
    if (!contacts) {
      air++;
      if (airborneSince < 0) {
        airborneSince = tick;
        takeoff = s;
        console.log('Takeoff', s, 'm', car.speed * 3.6, 'km/h');
      }
    } else {
      if (airborneSince >= 0) {
        console.log('Landing', s, 'm, flight', s - takeoff, 'm', (tick - airborneSince) * DT, 's', car.speed * 3.6, 'km/h', hit.d, 'm from centre');
        airborneSince = -1;
      }
      if (contacts < 4) partial++;
    }
    const load = car.wheels.reduce((v, w) => v + w.fz, 0) / (car.params.mass * 9.81);
    if (load > peak) {
      peak = load;
      peakAt = s;
    }
    sum += (load - 1) ** 2;
  }
  const look = stage.poseAt(hit.s + (crest ? 7 + car.speed * 0.79 : 6 + car.speed * 0.6));
  const f = new Vector3(0, 0, 1).applyQuaternion(car.quat);
  const err = Math.atan2(look.x - car.pos.x, look.z - car.pos.z) - Math.atan2(f.x, f.z);
  const steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4));
  if (crest) {
    car.step(DT, { ...idle, steer, throttle: 1 });
    continue;
  }
  const turnAt = (at: number) => {
    const a = stage.poseAt(at).heading;
    const b = stage.poseAt(at + 30).heading;
    return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  };
  const turn = turnAt(hit.s + 10);
  // Hairpins (over about 90° in 30 m) are taken at a crawl, otherwise never below 8 m/s. Before a hairpin
  // the driver brakes in time, up to 80 m ahead (about 3 m/s²); other corners it sees 10–40 m ahead.
  let hairpin = Infinity;
  for (let d = 10; d <= 80; d += 10) if (turnAt(hit.s + 10 + d) > 1.5) hairpin = Math.min(hairpin, Math.sqrt(25 + 6 * d));
  const target = Math.min(hairpin, Math.max(turn > 1.5 ? 5 : 8, 24 - turn * 18)) * gripK(hit.surface);
  car.step(DT, {
    ...idle,
    steer,
    throttle: car.forwardSpeed < target ? 1 : 0,
    brake: car.forwardSpeed > target + 2 ? 0.6 : 0,
  });
}
if (splits.length) throw new Error('Did not finish');
