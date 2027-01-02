import { Matrix4, Quaternion, Vector3 } from 'three';
import { cornerLift, slideThrottleFloor } from '../src/physics/fwdKeys';
import { Car, GLASS_BROKEN, keySpinLimit, LAMP_BROKEN } from '../src/physics/car';
import { arashiTurbo, CARS, corbeauGt, kvarn240, kvarn240Turbo, henryGrpA, ljung1600, kaze18r, henryTurbo4x4, nami16, type CarParams } from '../src/physics/params';
import { Drivetrain, splitDiff } from '../src/physics/drivetrain';
import { applyUpgrades, tierOf, UPGRADES } from '../src/career/career';
import { Barriers } from '../src/physics/barriers';
import { fogLayer, rollWeather, type Weather } from '../src/physics/weather';
import { bestTyre, STAGE_NAS, CORRIDOR_WALL, FULL_STAGES, hazardSize, isMeadow, surfaceShares, START_S, Stage, STAGE_ASJON, STAGE_GRINSBOL, smoothLine, STAGES, type Hazard } from '../src/physics/stage';
import { lightAt } from '../src/physics/lightAt';
import { STAGE_MYRKULLA, STAGE_SKOGSBERG } from './stages';
import { driveAlongRoad } from '../src/physics/autopilot';
import { GhostRecorder, sampleGhost } from '../src/physics/ghost';
import { generateNotes, NoteCaller, type PaceNote } from '../src/physics/pacenotes';
import { StageTimer } from '../src/physics/timing';
import { World } from '../src/physics/world';
import { carSpecs, FlatWorld, score } from '../src/physics/specs';
import { SURFACES, TYRE_SURFACES, type SurfaceId, type TyreType } from '../src/physics/surfaces';
import { recordValid } from '../src/records';
import { Lake, naturalShore } from '../src/physics/ground';
import { loadGround } from '../src/physics/loadGround';
import { crowdNear, crowdSpots } from '../src/physics/crowdSpots';
import { TEST_OBSTACLES, TEST_TRACK } from '../src/physics/stage';
import { prepareLaunch } from '../src/prepareLaunch';
import { launchTime } from '../src/physics/launch';
import { DT, idle, makeCar, run } from './sim';

/** Takes the trees off a stage, for a test of something else at the road's edge; posts and rails stay. */
function withoutForest(stage: Stage) {
  const keep = stage.trunks.filter((t) => t.hidden);
  stage.trunks.length = 0;
  stage.trunks.push(...keep);
}

/** Leaves out the bales closing the roads straight on at the junctions the stage turns at. */
function withoutBales(stage: Stage) {
  const keep = stage.props.filter((p) => p.kind !== 'bale');
  stage.props.length = 0;
  stage.props.push(...keep);
}

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

// A map lake: on its water inside the shoreline but not on its island, and how far out from the shore.
{
  const ring = (pts: [number, number][]) => [...pts, pts[0]!].map(([x, z]) => ({ x, z }));
  const lake = new Lake(1, 0, [ring([[0, 0], [100, 0], [100, 60], [0, 60]]), ring([[40, 20], [60, 20], [60, 40], [40, 40]])]);
  const on = [[10, 10], [70, 30], [99.5, 59.5]].every(([x, z]) => lake.contains(x!, z!));
  const off = [[-1, 10], [50, 30], [101, 30], [50, 61]].every(([x, z]) => !lake.contains(x!, z!));
  const out = [lake.inside(5, 30, 50), lake.inside(30, 30, 50), lake.inside(50, 30, 50), lake.inside(50, 10, 50), lake.inside(-5, 30, 50), lake.inside(30, 30, 4)];
  check('map lake: water and island', on && off && out.join() === '5,10,0,10,0,4', `on ${on}, off ${off}, out from the shore ${out.join(', ')}`);
}

// A map lake's shoreline becomes a natural shore: its corner rounded, its stretches no longer straight, the lake as large.
{
  const square = [[0, 0], [200, 0], [200, 200], [0, 200], [0, 0]].map(([x, z]) => ({ x: x!, z: z! }));
  const shore = naturalShore(square);
  const area = (r: { x: number; z: number }[]) => Math.abs(r.slice(1).reduce((sum, p, i) => sum + r[i]!.x * p.z - p.x * r[i]!.z, 0)) / 2;
  const corner = Math.min(...shore.map((p) => Math.hypot(p.x, p.z)));
  const middle = shore.filter((p) => p.z < 20 && p.x > 80 && p.x < 120).map((p) => p.z);
  const step = Math.max(...shore.slice(1).map((p, i) => Math.hypot(p.x - shore[i]!.x, p.z - shore[i]!.z)));
  const same = JSON.stringify(naturalShore(square)) === JSON.stringify(shore);
  const closed = shore[0]!.x === shore.at(-1)!.x && shore[0]!.z === shore.at(-1)!.z;
  check(
    'natural shore: rounded, wavy, same size',
    corner > 4 && Math.max(...middle) - Math.min(...middle) > 0.5 && Math.abs(area(shore) / area(square) - 1) < 0.04 && step < 7 && same && closed,
    `corner ${corner.toFixed(1)} m in, straight stretch wanders ${(Math.max(...middle) - Math.min(...middle)).toFixed(1)} m, area ${((area(shore) / area(square)) * 100).toFixed(1)} %, longest step ${step.toFixed(1)} m`,
  );
}

// 1. Standstill: correct load and weight distribution (the axles as in the model: 1.499 of 2.645 m on the front), no drift.
{
  const car = makeCar(new FlatWorld('asphalt'), 'tarmac');
  run(car, 4, () => idle);
  const fz = car.wheels.map((w) => w.fz);
  const total = fz.reduce((a, b) => a + b, 0);
  const front = (fz[0]! + fz[1]!) / total;
  check('rest: total load', Math.abs(total / (car.params.mass * 9.81) - 1) < 0.03, `${(total / 9.81).toFixed(0)} kg of ${car.params.mass}`);
  check('rest: front weight distribution', Math.abs(front - 0.567) < 0.02, `${(front * 100).toFixed(1)} %`);
  check('rest: still', car.speed < 0.05, `${car.speed.toFixed(4)} m/s`);
  check('rest: centre of mass height', Math.abs(car.pos.y - car.params.cgHeight + 0.02) < 0.12, `y=${car.pos.y.toFixed(3)} (suspension sinks a little)`);
}

// 1b. Every car stands level at rest, though the front axle carries more and sinks further on its springs.
{
  const pitches = CARS.map(({ make }) => {
    const car = new Car(make(), new FlatWorld('asphalt'));
    run(car, 4, () => idle);
    const nose = new Vector3(0, 0, 1).applyQuaternion(car.quat);
    return { name: car.params.name, deg: (Math.asin(nose.y) * 180) / Math.PI };
  });
  check('rest: every car stands level', pitches.every((x) => Math.abs(x.deg) < 0.05), pitches.map((x) => `${x.name} ${x.deg.toFixed(2)}°`).join(' · '));
}

// Braking on level ground pitches the body forward. Forward speed alone must not
// pull the rear suspension down when the car is nose down.
for (const model of CARS) {
  const p = model.make();
  const world = new FlatWorld('gravel');
  const car = new Car(p, world);
  car.reset(0, 0, 0, 100 / 3.6);
  run(car, 1, () => idle);
  const front = car.wheels[0]!.length;
  const rear = car.wheels[2]!.length;
  run(car, 0.6, () => ({ ...idle, brake: 1 }));
  const dive = front - car.wheels[0]!.length;
  const lift = car.wheels[2]!.length - rear;
  check(
    p.name + ' under braking: nose dips and rear rises',
    dive > 0.015 && lift > 0.015 && car.wheels.every((w) => w.contact && w.length > p.susp.minLen),
    `front compresses ${(1000 * dive).toFixed(1)} mm, rear extends ${(1000 * lift).toFixed(1)} mm`,
  );

  // Reset from a different stroke must give the same first damper load as a fresh start.
  const fresh = new Car(p, world);
  for (const c of [car, fresh]) {
    c.reset(0, 0, 0, 0);
    c.step(DT, idle);
  }
  check(p.name + ' clears damper history on reset', car.wheels.every((w, i) => w.fz === fresh.wheels[i]!.fz), 'first wheel loads');
}

// Same gravel bend for each variant, including the road and Group A cars sharing a body.
for (const model of CARS) {
  const [low, high] = model.body === 'kvarn240' ? [3.1, 3.8] : model.body === 'henryHatch' ? [1.4, 1.9] : [1.2, 3.8];
  const car = new Car(model.make(), new FlatWorld('gravel'));
  car.reset(0, 0, 0, 70 / 3.6);
  run(car, 1, () => idle);
  let peak = 0;
  let minLoad = Infinity;
  let residual = 0;
  const left = new Vector3();
  run(car, 2.5, (t) => ({
    ...idle,
    steer: 0.36 * Math.max(0, Math.min(1, t * 6, (1.25 - t) * 6)),
  }), (t) => {
    const roll = Math.abs(Math.asin(left.set(1, 0, 0).applyQuaternion(car.quat).y)) * 180 / Math.PI;
    peak = Math.max(peak, roll);
    if (t >= 2) residual = Math.max(residual, roll);
    for (const w of car.wheels) minLoad = Math.min(minLoad, w.fz);
  });
  check(
    car.params.name + ' gravel turn: body roll and recovery',
    peak > low && peak < high && residual < 0.3 && minLoad > 0,
    `peak ${peak.toFixed(2)}°, after exit ${residual.toFixed(2)}°, lightest wheel ${minLoad.toFixed(0)} N`,
  );
}

// 2. Acceleration 0-100 km/h
for (const [surface, tyre, lo, hi] of [
  ['asphalt', 'tarmac', 6.5, 10.5],
  ['gravel', 'gravel', 8, 13],
  ['snow', 'gravel', 14, 40],
] as const) {
  const car = makeCar(new FlatWorld(surface), tyre);
  let t100 = NaN;
  run(car, 40, () => ({ ...idle, throttle: 1 }), (t) => {
    if (Number.isNaN(t100) && car.forwardSpeed >= 100 / 3.6) t100 = t;
  });
  check(`0-100 ${surface}/${tyre}`, t100 >= lo && t100 <= hi, `${Number.isNaN(t100) ? 'not reached' : t100.toFixed(2) + ' s'} (expected ${lo}-${hi}), top speed ${(car.forwardSpeed * 3.6).toFixed(0)} km/h, gear ${car.drivetrain.gear}`);
}

// 2b. Car specs in the car picker: reasonable values for a heavy 80s saloon.
{
  const t0 = performance.now();
  const s = carSpecs(kvarn240());
  const ms = performance.now() - t0;
  const hp = s.powerKw * 1.36;
  check('specs: power', hp > 90 && hp < 160, `${hp.toFixed(0)} hp at ${s.powerRpm} rpm, ${s.torqueNm} Nm at ${s.torqueRpm} rpm`);
  check('specs: 0-100 gravel', s.zeroTo100 > 8 && s.zeroTo100 < 13, `${s.zeroTo100.toFixed(1)} s`);
  check('specs: top speed', s.topSpeedKmh > 150 && s.topSpeedKmh < 200, `${s.topSpeedKmh.toFixed(0)} km/h`);
  check('specs: weight distribution', Math.abs(s.frontWeight - 0.567) < 0.01, `${(s.frontWeight * 100).toFixed(0)} % front`);
  // About 80 ms locally and up to 400 ms on a shared CI runner, so the budget only catches big slowdowns.
  check('specs: fast enough for the menu', ms < 1000, `${ms.toFixed(0)} ms`);
}
// Every selectable car must be drivable: reaches 100 and has a reasonable top speed. The upper limit leaves room for
// the fastest road cars with their originals' drag: the Hoshi's and the Arashi's originals do some 250 km/h unrestricted.
for (const m of CARS) {
  const p = m.make();
  const s = carSpecs(p);
  check(`specs: ${p.name}`, s.zeroTo100 < 15 && s.topSpeedKmh > 150 && s.topSpeedKmh < 260, `${(s.powerKw * 1.36).toFixed(0)} hp, 0-100 ${s.zeroTo100.toFixed(1)} s, ${s.topSpeedKmh.toFixed(0)} km/h`);
}

// The star plot in the car picker: every car, from the factory and fully built, stays on the scales, and they tell the cars
// apart the way they drive.
{
  const axes = ['zeroTo100', 'topSpeedKmh', 'hardStops', 'flickSlide', 'turnIn', 'snowTo60'] as const;
  const full = Object.fromEntries(UPGRADES.map((u) => [u.id, 1]));
  const stars = CARS.flatMap((m) => [m.make(), applyUpgrades(m.make(), full)]).map((p) => ({ name: p.name, v: axes.map((a) => score(carSpecs(p), a)) }));
  // Only the brakes may reach 100: they stop at HARD_STOPS_MAX. The fully built 240 Turbo's tail comes close to 0.
  check('star plot: every car on the scales', stars.every(({ v }) => v.every((x, i) => x > 0 && (x < 100 || axes[i] === 'hardStops'))), stars.map(({ name, v }) => `${name} ${v.map((x) => x.toFixed(0)).join('/')}`).join(' · '));
  const of = (p: CarParams, a: (typeof axes)[number]) => score(carSpecs(p), a);
  const [rwd, fwd, awd] = [kvarn240(), ljung1600(), henryTurbo4x4()];
  check('star plot: traction follows the driven wheels', of(awd, 'snowTo60') > of(fwd, 'snowTo60') + 20 && of(fwd, 'snowTo60') > of(rwd, 'snowTo60') + 20, `4WD ${of(awd, 'snowTo60').toFixed(0)}, FWD ${of(fwd, 'snowTo60').toFixed(0)}, RWD ${of(rwd, 'snowTo60').toFixed(0)}`);
  check('star plot: a car that never gets there scores 0', score({ ...carSpecs(rwd), zeroTo100: NaN }, 'zeroTo100') === 0, 'NaN → 0');
}

// Traction control at a standing start: a strong rear-driven car (every part there is, more than the game sells for it)
// pulls away. Letting the throttle go at once, it stood still in first for some drag areas, which only shift the steps.
{
  const full = Object.fromEntries(UPGRADES.map((u) => [u.id, 1]));
  const after4s = [0.716, 0.832, 0.88, 0.924, 0.996].map((cdA) => {
    const p = applyUpgrades(kvarn240Turbo(), full);
    p.aero = { ...p.aero, cdA };
    const car = new Car(p, new FlatWorld('asphalt'));
    for (let i = 0; i < 4 * 240; i++) car.step(1 / 240, { throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    return car.forwardSpeed * 3.6;
  });
  check('traction control: a strong rear-driven car pulls away', after4s.every((v) => v > 60), after4s.map((v) => `${v.toFixed(0)} km/h`).join(', ') + ' after 4 s');
}

// The classes step up in power to weight: class 2 over class 1 among the two-wheel-drive cars, class 4's works cars at their
// real weights over class 3's four-wheel-drive road cars, and class 3 on average over class 2.
{
  const specs = CARS.map((m) => m.make()).map((p) => ({ name: p.name, tier: tierOf(p.name), s: carSpecs(p), kgHp: p.mass / (carSpecs(p).powerKw * 1.36) }));
  const of = (k: number) => specs.filter((x) => x.tier === k);
  const kgHp = (k: number) => of(k).map((x) => x.kgHp);
  const mean = (k: number) => kgHp(k).reduce((a, b) => a + b, 0) / of(k).length;
  const slowestTwo = Math.max(...of(2).map((x) => x.s.zeroTo100));
  const fastestOne = Math.min(...of(1).map((x) => x.s.zeroTo100));
  check(
    'classes: each a step up',
    Math.max(...kgHp(2)) < Math.min(...kgHp(1)) && slowestTwo < fastestOne && Math.max(...kgHp(4)) < Math.min(...kgHp(3)) && mean(3) < mean(2) && Math.min(...kgHp(4)) > 3.5,
    [1, 2, 3, 4].map((k) => `${k}: ${Math.min(...kgHp(k)).toFixed(1)}–${Math.max(...kgHp(k)).toFixed(1)} kg/hp`).join(' · '),
  );
}

// Centre diff: the base split when the axles turn equally fast, and more torque to the rear when the front axle spins.
{
  const d = { lock: 0.5, preload: 100 };
  const [f0, r0] = splitDiff(1000, 50, 50, d, 0.4);
  const [f1, r1] = splitDiff(1000, 60, 50, d, 0.4);
  const [l, r] = splitDiff(800, 50, 50, d);
  check('centre diff', f0 === 400 && r0 === 600 && f1 < 400 && r1 > 600 && f1 + r1 === 1000 && l === 400 && r === 400, `equal ${f0}/${r0}, front axle spinning ${f1}/${r1}`);
  const awd = henryGrpA();
  const s = carSpecs(awd);
  const fixed = carSpecs({ ...awd, centerDiff: undefined });
  check('four-wheel drive: quickest off the line', s.zeroTo100 < carSpecs(kvarn240Turbo()).zeroTo100 - 2 && Math.abs(s.zeroTo100 - fixed.zeroTo100) < 1, `0–100 ${s.zeroTo100.toFixed(1)} s (fixed split ${fixed.zeroTo100.toFixed(1)} s)`);
}

// 2c. A wing presses the rear axle down at speed and leaves the front axle alone: the mean load per axle [front,
// rear] over five seconds at 100 km/h.
const axleLoads = (p: CarParams, wingLost = false) => {
  const car = new Car(p, new FlatWorld('asphalt'));
  car.wingLost = wingLost;
  const fz = [0, 0];
  let n = 0;
  run(car, 30, () => ({ ...idle, throttle: Math.min(1, Math.max(0, (100 / 3.6 - car.forwardSpeed) * 2)) }), (t) => {
    if (t < 25) return;
    car.wheels.forEach((w, i) => (fz[p.wheels[i]!.front ? 0 : 1]! += w.fz));
    n++;
  });
  return fz.map((f) => f / n) as [number, number];
};
// The Ljung's roof wing (0.5 × 1.2 × 0.2 × v², 93 N at 100 km/h) also costs a little top speed.
{
  const winged = applyUpgrades(ljung1600(), { roofwing: 1 });
  const [bare, fitted, lost] = [axleLoads(ljung1600()), axleLoads(winged), axleLoads(winged, true)];
  const [front, rear] = [fitted[0] - bare[0], fitted[1] - bare[1]];
  check('wing: rear load at 100 km/h', rear > 75 && rear < 110, `+${rear.toFixed(0)} N (expected 75-110)`);
  check('wing: front load at 100 km/h', Math.abs(front) < 15, `${front.toFixed(0)} N`);
  check('wing: none once it has come off', Math.abs(lost[1] - bare[1]) < 15, `${(lost[1] - bare[1]).toFixed(0)} N`);
  const down = carSpecs(ljung1600()).topSpeedKmh - carSpecs(winged).topSpeedKmh;
  check('wing: top speed', down > 1 && down < 6, `-${down.toFixed(1)} km/h`);
}
// The Nami's boot lid wing (0.5 × 1.2 × 0.12 × v², 56 N at 100 km/h) costs less top speed than the Ljung's.
{
  const winged = applyUpgrades(nami16(), { bootwing: 1 });
  const rear = axleLoads(winged)[1] - axleLoads(nami16())[1];
  check('boot lid wing: rear load at 100 km/h', rear > 45 && rear < 67, `+${rear.toFixed(0)} N (expected 45-67)`);
  const down = carSpecs(nami16()).topSpeedKmh - carSpecs(winged).topSpeedKmh;
  check('boot lid wing: top speed', down > 0.5 && down < 4, `-${down.toFixed(1)} km/h`);
}
// Every car sold with a wing: what its downforce area gives, within a fifth.
{
  const cars = CARS.map((m) => m.make()).filter((p) => p.aero.rearClA);
  const rows = cars.map((p) => {
    const gain = axleLoads(p)[1] - axleLoads({ ...p, aero: { ...p.aero, rearClA: 0 } })[1];
    return { name: p.name, gain, want: 0.5 * p.aero.rho * p.aero.rearClA! * (100 / 3.6) ** 2 };
  });
  check('wing: every winged car\'s rear load at 100 km/h', rows.length === 12 && rows.every((r) => Math.abs(r.gain / r.want - 1) < 0.2), rows.map((r) => `${r.name} +${r.gain.toFixed(0)} N of ${r.want.toFixed(0)}`).join(' · '));
}

// 3. Braking distance 100 -> 0
for (const [surface, tyre, lo, hi] of [
  ['asphalt', 'tarmac', 34, 50],
  ['gravel', 'gravel', 45, 75], // 47 m since rolling resistance acts on the car, not as a brake on the wheels
] as const) {
  for (const abs of [true, false]) {
    const car = makeCar(new FlatWorld(surface), tyre);
    car.assists.abs = abs;
    car.reset(0, 0, 0, 100 / 3.6);
    const z0 = car.pos.z;
    let dist = 0;
    let stopped = false;
    run(car, 12, () => ({ ...idle, brake: stopped ? 0 : 1 }), () => {
      if (!stopped && car.forwardSpeed < 0.3) {
        stopped = true;
        dist = car.pos.z - z0;
      }
    });
    const ok = abs ? dist >= lo && dist <= hi : dist > 30 && dist < 110;
    check(`brake 100-0 ${surface} ABS ${abs ? 'on' : 'off'}`, ok, `${dist.toFixed(1)} m, remaining speed ${car.speed.toFixed(2)} m/s`);
  }
}

// 4. Lateral grip (g) in a circle: hold the throttle so the speed stays around 18 m/s, with full steering.
for (const [surface, tyre, lo, hi] of [
  ['asphalt', 'tarmac', 0.8, 1.25],
  ['gravel', 'gravel', 0.65, 1.0],
] as const) {
  const car = makeCar(new FlatWorld(surface), tyre);
  car.assists.steerAssist = 0;
  car.reset(0, 0, 0, 18);
  let peak = 0;
  run(car, 8, (t, c) => ({ ...idle, steer: t > 0.5 ? 1 : 0, throttle: c.speed < 18 ? 0.5 : 0 }), (t) => {
    if (t > 3) peak = Math.max(peak, Math.abs(car.gLat));
  });
  check(`lateral grip ${surface}`, peak >= lo && peak <= hi, `${peak.toFixed(2)} g (expected ${lo}-${hi})`);
}

// 4b. Winter tyres on snow: studs bite, so the studded tyre corners harder and stops shorter than the friction tyre, which still
// beats the gravel tyre; in thaw slush it is the other way round, and on asphalt the studs slide. The slush model applies only to
// friction tyres on the snow road.
{
  const brake = (surface: SurfaceId, tyre: TyreType, weather: Weather = 'clear') => {
    const world = new FlatWorld(surface);
    world.weather = weather;
    const car = makeCar(world, tyre);
    car.reset(0, 0, 0, 100 / 3.6);
    let dist = 0;
    let stopped = false;
    run(car, 15, () => ({ ...idle, brake: stopped ? 0 : 1 }), () => {
      if (!stopped && car.forwardSpeed < 0.3) {
        stopped = true;
        dist = car.pos.z;
      }
    });
    return dist;
  };
  const lateral = (tyre: TyreType, weather: Weather = 'clear') => {
    const world = new FlatWorld('snow');
    world.weather = weather;
    const car = makeCar(world, tyre);
    car.assists.steerAssist = 0;
    car.reset(0, 0, 0, 14);
    let peak = 0;
    run(car, 8, (t, c) => ({ ...idle, steer: t > 0.5 ? 1 : 0, throttle: c.speed < 14 ? 0.5 : 0 }), (t) => {
      if (t > 3) peak = Math.max(peak, Math.abs(car.gLat));
    });
    return peak;
  };
  const latStud = lateral('studded');
  const latFric = lateral('snow');
  const latGravel = lateral('gravel');
  const brStud = brake('snow', 'studded');
  const brFric = brake('snow', 'snow');
  const brGravel = brake('snow', 'gravel');
  check(
    'winter tyres on snow: studded best, friction next',
    latStud > latFric * 1.05 && latFric > latGravel && latStud < 0.9 && brStud < brFric * 0.95 && brFric < brGravel && brStud > 45,
    `lateral studded ${latStud.toFixed(2)} g, friction ${latFric.toFixed(2)} g, gravel ${latGravel.toFixed(2)} g · 100-0 studded ${brStud.toFixed(1)} m, friction ${brFric.toFixed(1)} m, gravel ${brGravel.toFixed(1)} m`,
  );
  const thawStud = brake('snow', 'studded', 'thaw');
  const thawFric = brake('snow', 'snow', 'thaw');
  const latThawStud = lateral('studded', 'thaw');
  const latThawFric = lateral('snow', 'thaw');
  check(
    'winter tyres in thaw: friction beats studs and grips better than on frozen snow',
    thawFric < thawStud && latThawFric > latThawStud && thawFric < brFric && latThawFric > latFric &&
      thawFric > 45 && thawFric < 50 && latThawFric > 0.49 && latThawFric < 0.54,
    `100-0 friction ${thawFric.toFixed(1)} m, studded ${thawStud.toFixed(1)} m · lateral friction ${latThawFric.toFixed(2)} g, studded ${latThawStud.toFixed(2)} g`,
  );
  const tarStud = brake('asphalt', 'studded');
  const tarFric = brake('asphalt', 'snow');
  check('studded tyres slide on asphalt', tarStud > tarFric, `100-0 asphalt studded ${tarStud.toFixed(1)} m, friction ${tarFric.toFixed(1)} m`);
  const same = (['tarmac', 'gravel', 'snow'] as const).every((t) => (Object.keys(SURFACES) as SurfaceId[]).every((sf) => TYRE_SURFACES[t][sf] === SURFACES[sf]));
  check('tarmac, gravel and friction tyres keep the surfaces\' curves', same && TYRE_SURFACES.studded.snow.curveC < SURFACES.snow.curveC && TYRE_SURFACES.studded.snow.bulldoze === SURFACES.snow.bulldoze, `studded on snow: C ${TYRE_SURFACES.studded.snow.curveC.toFixed(2)}, peak tan ${TYRE_SURFACES.studded.snow.peakTanSlipAngle.toFixed(3)}`);
}

// 5. Handbrake slide: the car must be able to rotate without becoming unstable.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  car.reset(0, 0, 0, 22);
  car.assists.steerAssist = 0;
  let maxYawRate = 0;
  run(car, 4, (t) => ({ ...idle, steer: t < 0.6 ? 1 : -0.2, handbrake: t > 0.4 && t < 1.0 ? 1 : 0, throttle: 0.3 }), () => {
    maxYawRate = Math.max(maxYawRate, Math.abs(car.angVel.y));
  });
  check('handbrake: can rotate', maxYawRate > 0.8 && maxYawRate < 6, `max yaw rate ${maxYawRate.toFixed(2)} rad/s`);
}

// 5a. Short handbrake pull at speed off throttle in a rear-wheel-drive car: the clutch disengages, so the engine
// doesn't drag the speed down and the gearbox doesn't drop to first when the rear wheels lock.
{
  const speedAfter = (handbrake: number) => {
    const car = makeCar(new FlatWorld('gravel'), 'gravel');
    car.reset(0, 0, 0, 25);
    car.drivetrain.gear = 3;
    let gear = 3;
    run(car, 1.5, (t) => ({ ...idle, throttle: t < 0.5 ? 0 : 1, steer: t < 0.8 ? 0.35 : 0, handbrake: t < 0.5 ? handbrake : 0 }), () => {
      gear = Math.min(gear, car.drivetrain.gear);
    });
    return { kmh: car.speed * 3.6, gear };
  };
  const free = speedAfter(0);
  const hb = speedAfter(1);
  const loss = free.kmh - hb.kmh;
  check('handbrake: speed loss', loss < 13, `${loss.toFixed(1)} km/h vs. without handbrake (expected < 13)`);
  check('handbrake: no downshift to first', hb.gear >= 2, `lowest gear ${hb.gear}`);
}

// 5a1. A slide to the left, held on the throttle with the wheel nearly straight and full countersteer assist: as the
// slide dies out the assist must not keep counter-steering and throw the car into a slide the other way.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  car.reset(0, 0, 0, 16);
  car.assists.steerAssist = 1;
  car.assists.tc = false;
  let maxLeft = 0;
  let maxRight = 0;
  run(car, 5, (t) => (t < 0.8 ? { ...idle, steer: 1, throttle: 0.5, handbrake: t > 0.3 && t < 0.7 ? 1 : 0 } : { ...idle, steer: 0.1, throttle: 0.7 }), (t) => {
    const slip = (-Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed)) * 180) / Math.PI;
    if (t > 0.8) [maxLeft, maxRight] = [Math.max(maxLeft, slip), Math.min(maxRight, slip)];
  });
  check('countersteer assist: no snap the other way', maxLeft > 30 && maxRight > -10, `tail out ${maxLeft.toFixed(0)}° left, then ${(-maxRight).toFixed(0)}° right (expected < 10)`);
}

// 5a1b. No assists, keyboard steering at 65 km/h: the tail steps out on full throttle, and at 10° the driver holds full
// countersteer with the throttle still down. The front wheels follow towards the direction of travel at the centring
// rate, so the slide is caught before the car spins.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  car.reset(0, 0, 0, 18);
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  let steer = 0;
  let caughtAt = -1;
  let max = 0;
  run(car, 3, () => {
    const target = caughtAt < 0 ? 0.7 : -1;
    // The keyboard ramp in src/input.ts: out at 5/s, slower with speed, back towards the centre at 7/s.
    const rate = Math.abs(target) > Math.abs(steer) && Math.sign(target) === Math.sign(steer || target) ? 5 / (1 + car.speed / 20) : 7;
    steer += Math.max(-rate * DT, Math.min(rate * DT, target - steer));
    return { ...idle, steer, throttle: 1 };
  }, (t) => {
    const slip = (-Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed)) * 180) / Math.PI;
    if (caughtAt < 0 && t > 0.2 && slip >= 10) caughtAt = t;
    if (caughtAt >= 0) max = Math.max(max, slip);
  });
  check('countersteer catches a power slide', caughtAt >= 0 && max < 50, `tail out at most ${max.toFixed(0)}° (expected < 50)`);
}

// 5a1c. A slide logged from a real keyboard drive, no assists: at 67 km/h in third on full throttle a flick right, then the
// keys let go and the throttle lifted for a moment, then full countersteer on full throttle. With the hands loose the
// caster turns the front wheels into the countersteer, so the slide holds at about 30° instead of spinning.
const keys = (parts: [number, number][]) => parts.flatMap(([v, n]) => Array<number>(n).fill(v));
const loggedSlide = (surface: 'gravel' | 'asphalt') => {
  const steer = [...keys([[0, 11]]), -0.18, -0.35, -0.53, -0.7, -0.88, ...keys([[-1, 15]]), -0.87, -0.75, -0.62, -0.5, -0.38, -0.25, -0.12, ...keys([[0, 13]]), 0.09, 0.21, 0.33, 0.46, 0.59, 0.71, 0.84, 0.96, ...keys([[1, 40]])];
  const throttle = [...keys([[1, 38]]), 0.78, 0.55, 0.33, 0.1, 0, 0, 0.07, 0.17, 0.26, 0.37, 0.47, 0.57, 0.67, 0.77, 0.87, 0.96, ...keys([[1, 45]])];
  const car = makeCar(new FlatWorld(surface), surface === 'gravel' ? 'gravel' : 'tarmac');
  car.reset(0, 0, 0, 18.7);
  car.vel.x = 18.7 * Math.tan(-0.113);
  car.angVel.y = 0.458;
  car.drivetrain.gear = 3;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  let maxSlip = 0;
  let maxYaw = 0;
  // The log's keys come 25 ms apart.
  run(car, 2.5, (t) => {
    const k = Math.floor(t / 0.025);
    return { ...idle, steer: steer[k] ?? 1, throttle: throttle[k] ?? 1 };
  }, (t) => {
    if (t > 1) maxSlip = Math.max(maxSlip, (Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))) * 180) / Math.PI);
    maxYaw = Math.max(maxYaw, Math.abs(car.angVel.y));
  });
  return { maxSlip, maxYaw };
};
{
  const { maxSlip } = loggedSlide('gravel');
  check('logged keyboard slide is caught', maxSlip < 45, `tail out at most ${maxSlip.toFixed(0)}° (expected < 45)`);
}

// 5a1c2. Bulldozing: the same logged slide with the loose surfaces' bulldozing turned off. On gravel the sliding tyres
// push the gravel and lean on it, so the slide is smaller; asphalt has none, so it drives the same.
{
  const saved = Object.values(SURFACES).map((sp) => [sp, sp.bulldoze] as const);
  const on = { gravel: loggedSlide('gravel'), asphalt: loggedSlide('asphalt') };
  for (const [sp] of saved) sp.bulldoze = undefined;
  const off = { gravel: loggedSlide('gravel'), asphalt: loggedSlide('asphalt') };
  for (const [sp, b] of saved) sp.bulldoze = b;
  const f = (r: { maxSlip: number; maxYaw: number }) => `${r.maxSlip.toFixed(1)}°, ${r.maxYaw.toFixed(2)} rad/s`;
  check('bulldozing: a gravel slide leans on the gravel', on.gravel.maxSlip < off.gravel.maxSlip - 1, `on ${f(on.gravel)}, off ${f(off.gravel)} (expected a smaller slide)`);
  check('bulldozing: asphalt is unchanged', on.asphalt.maxSlip === off.asphalt.maxSlip && on.asphalt.maxYaw === off.asphalt.maxYaw, `on ${f(on.asphalt)}, off ${f(off.asphalt)}`);
}

// 5a1d. In a 30° slide at 55 km/h, holding the countersteer key must turn the front wheels to where the front axle is
// going (here full lock), past the lock the speed otherwise allows, and at least as far as letting go does (the caster).
{
  const lockAfter = (steer: number) => {
    const car = makeCar(new FlatWorld('gravel'), 'gravel');
    car.reset(0, 0, 0, 15);
    car.vel.x = -15 * Math.tan(0.52);
    car.angVel.y = 0.8;
    car.assists.steerAssist = 0;
    run(car, 0.3, () => ({ ...idle, steer }));
    return (car.steerAngle * 180) / Math.PI;
  };
  const loose = lockAfter(0);
  const held = lockAfter(-1);
  check('countersteer key reaches the direction of travel', held < -28 && held <= loose + 0.5 && loose < -15, `held ${held.toFixed(0)}°, hands loose ${loose.toFixed(0)}°`);
}

// 5a1e. Another logged keyboard slide: at 70 km/h in third the left key held into a long slide on full throttle, the
// throttle lifted and back to full, then the keys let go. The throttle key's spin limit keeps the rear wheels from
// spinning away the side grip, so the caster can catch it.
{
  const steer = [...keys([[1, 53]]), 0.94, 0.77, 0.59, 0.42, 0.24, 0.36, 0.49, 0.61, 0.74, 0.87, 0.99, ...keys([[1, 13]]), 0.95, 0.77, 0.59, 0.42, 0.24, 0.07, ...keys([[0, 22]]), 0.12, 0.25, 0.37, 0.5, 0.62, 0.45, 0.27, 0.1, 0];
  const throttle = [0.37, 0.47, 0.57, 0.67, 0.77, 0.87, 0.97, ...keys([[1, 19]]), 0.93, 0.7, 0.48, 0.25, 0.03, ...keys([[0, 13]]), 0.07, 0.17, 0.27, 0.37, 0.47, 0.56, 0.67, 0.77, 0.87, 0.97];
  const replay = (spinLimit: number) => {
    const car = makeCar(new FlatWorld('gravel'), 'gravel');
    car.reset(0, 0, 0, 19.6);
    car.vel.x = 19.6 * Math.tan(-0.137);
    car.angVel.y = 0.463;
    car.drivetrain.gear = 3;
    car.assists.steerAssist = 0;
    car.assists.tc = false;
    car.assists.spinLimit = spinLimit;
    let max = 0;
    run(car, 3.5, (t) => {
      const k = Math.floor(t / 0.025);
      return { ...idle, steer: steer[k] ?? 0, throttle: throttle[k] ?? 1 };
    }, () => {
      if (car.speed > 3) max = Math.max(max, (Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))) * 180) / Math.PI);
    });
    return max;
  };
  const max = replay(keySpinLimit(kvarn240().frontShare));
  check('throttle key spin limit catches a logged slide', max < 45, `tail out at most ${max.toFixed(0)}° (expected < 45), ${replay(0).toFixed(0)}° without`);
}

// A standing keyboard start releases the clutch progressively at the same rate on all surfaces.
{
  const start = (surface: SurfaceId, launch: boolean) => {
    const p = applyUpgrades(henryTurbo4x4(), launch ? { launch: 1 } : {});
    p.tyre = 'snow';
    const car = new Car(p, new FlatWorld(surface));
    Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: keySpinLimit(p.frontShare) });
    run(car, 1, () => ({ ...idle, neutral: true, throttle: 1, brake: 1, handbrake: 1 }));
    const boost = car.drivetrain.boost;
    let minGas = 1;
    run(car, 0.1, () => ({ ...idle, throttle: 1 }), () => {
      minGas = Math.min(minGas, car.assistedThrottle);
    });
    const first = car.drivetrain.engage;
    run(car, 0.3, () => ({ ...idle, throttle: 1 }));
    return { boost, minGas, first, last: car.drivetrain.engage, speed: car.forwardSpeed };
  };
  const snow = start('snow', false);
  const asphalt = start('asphalt', false);
  const kit = start('snow', true);
  check('standard clutch takes up progressively on full throttle',
    [snow, asphalt].every(s => s.minGas === 1 && s.first > 0 && s.first <= 0.25 && s.last >= 0.74 && s.speed > 0),
    JSON.stringify({ snow, asphalt }));
  check('launch control preloads the turbo and meters clutch torque on snow',
    kit.boost > snow.boost && kit.first > snow.first && kit.last < snow.last && kit.minGas === 1, JSON.stringify(kit));
}

// A mixed road must not change the clutch target mid-launch. A reset on the new surface must.
{
  const road = new FlatWorld('gravel');
  let surface: SurfaceId = 'asphalt';
  road.surfaceAt = () => surface;
  const p = applyUpgrades(henryTurbo4x4(), { launch: 1 });
  const tune = { asphalt: 4000, snow: 5700 };
  const car = new Car(p, road, tune);
  Object.assign(car.assists, { tc: false, spinLimit: keySpinLimit(p.frontShare) });
  const gas = { ...idle, throttle: 1 };
  car.step(DT, gas);
  surface = 'snow';
  run(car, 0.35, () => gas);
  const asphalt = car.drivetrain.rpm;
  car.reset(0, 0, 0, 0);
  run(car, 0.35, () => gas);
  const snow = car.drivetrain.rpm;
  check('keyboard launch holds its starting surface until reset',
    Math.abs(asphalt - tune.asphalt) < 20 && Math.abs(snow - tune.snow) < 20,
    `asphalt ${asphalt.toFixed(0)}, snow ${snow.toFixed(0)} rpm`);
}

// Reuse a stage but change the motor and the purchased kit independently.
{
  const stage = { points: [{ x: 0, y: 0, z: 0, width: 7, surface: 'gravel' as const }] };
  const stock = henryTurbo4x4();
  const kit = applyUpgrades(stock, { launch: 1 });
  const motor = applyUpgrades(stock, { ecu: 3, boost: 1 });
  const both = applyUpgrades(stock, { ecu: 3, boost: 1, launch: 1 });
  const rpm = async (p: CarParams) => (await prepareLaunch(p, stage, 'clear'))?.gravel;
  const [base, a, b, c] = await Promise.all([stock, kit, motor, both].map(rpm));
  const time = (p: CarParams, target?: number) => launchTime(p, 'gravel', 'clear', target);
  check('purchased launch control uses the fitted motor and fastest keyboard start',
    base === undefined && a !== undefined && b === undefined && c !== undefined && c !== a &&
    time(kit, a) <= time(stock) && time(both, c) < time(motor, b) &&
    time(both, c) <= time(both, c - 100) && time(both, c) <= time(both, c + 100),
    `kit ${a}, motor ${b}, both ${c} rpm`);
}

// 5a1e2. Out of a ditch on a throttle key: the four-wheel-drive Henry stuck at an angle in a muddy ditch 35 cm deep, as
// on Grinsbol. One wheel hangs over the ditch and spins; when its spin cut the throttle the loaded wheels had too little
// to climb with.
{
  class Ditch extends FlatWorld {
    override heightAt(x = 0) {
      const a = Math.abs(x);
      return a < 0.3 ? -0.35 : a < 0.8 ? -0.35 * (1 - (a - 0.3) / 0.5) : 0;
    }
  }
  const out: number[] = [];
  for (const heading of [15, 30]) {
    const p = henryTurbo4x4();
    p.tyre = 'gravel';
    const car = new Car(p, new Ditch('mud'));
    car.reset(0, 0, (heading * Math.PI) / 180, 0);
    car.assists.tc = false;
    car.assists.spinLimit = keySpinLimit(car.params.frontShare);
    run(car, 1, () => ({ ...idle, brake: 1 }));
    run(car, 6, () => ({ ...idle, throttle: 1, steer: 1 }));
    out.push(Math.abs(car.pos.x));
  }
  check('a throttle key drives a four-wheel-drive car out of a ditch', out.every((x) => x > 2.5), `${out.map((x) => x.toFixed(1)).join(' and ')} m from the ditch's middle (expected > 2.5)`);
}

// 5a1e3. A corner cut into a road cut, as on Grinsbol from the laser heights: at 80 km/h the nose runs at an angle into a
// steep earth bank beside the road. The soil gives way and scrubs speed; it used to throw the car up as off a ramp, to
// 3 m and for most of a second in the air.
{
  class Cut extends FlatWorld {
    slope = 1;
    override heightAt(x = 0) {
      return Math.min(1.5, Math.max(0, x - 4) * this.slope);
    }
  }
  const hits = ([[30, 40], [20, 50]] as const).map(([angle, slope]) => {
    const p = arashiTurbo();
    p.tyre = 'gravel';
    const world = new Cut('gravel');
    world.slope = Math.tan((slope * Math.PI) / 180);
    const car = new Car(p, world);
    const heading = (angle * Math.PI) / 180;
    car.reset(3 - 15 * Math.sin(heading), 0, heading, 22);
    let air = 0;
    let longest = 0;
    let rise = 0;
    run(car, 1, () => idle, () => {
      air = car.wheels.every((w) => !w.contact) ? air + DT : 0;
      longest = Math.max(longest, air);
      rise = Math.max(rise, car.pos.y - world.heightAt(car.pos.x) - p.cgHeight);
    });
    return { label: `${angle}° into ${slope}°`, longest, rise, kmh: Math.hypot(car.vel.x, car.vel.z) * 3.6 };
  });
  check(
    'a steep earth bank stops a car instead of launching it',
    hits.every((h) => h.longest < 0.2 && h.rise < 0.5 && h.kmh < 60),
    hits.map((h) => `${h.label}: ${h.longest.toFixed(2)} s in the air, ${h.rise.toFixed(2)} m up, ${h.kmh.toFixed(0)} km/h after 1 s`).join(' · ') + ' (expected < 0.2 s, < 0.5 m, < 60 km/h from 79)',
  );
  // A bank only just steeper than 30° gives way only a little: it scrubs speed, not stops the car dead in a step.
  {
    const p = arashiTurbo();
    p.tyre = 'gravel';
    const world = new Cut('gravel');
    world.slope = Math.tan((31 * Math.PI) / 180);
    const car = new Car(p, world);
    const heading = Math.PI / 6;
    car.reset(3 - 15 * Math.sin(heading), 0, heading, 22);
    const speeds: number[] = [];
    run(car, 1, () => idle, () => speeds.push(Math.hypot(car.vel.x, car.vel.z)));
    const drop = Math.max(...speeds.slice(6).map((v, i) => speeds[i]! - v)) * 3.6;
    check('a bank just past 30° does not stop a car dead', drop < 20, `${drop.toFixed(0)} km/h lost in 25 ms at 30° into 31° (expected < 20)`);
  }
}

// 5a1e3b. The same corner on Grinsbol at 46 km/h on full throttle, as logged: the left wheels climb the cut and the car
// leans over it. The suspension looked for the ground along the tilted car's axis as if it were level, read a wheel
// hanging over the bank as compressed half a metre into it, and its bump stop threw the car end over end, nearly 3 m up.
{
  const def = [...STAGES, ...FULL_STAGES].find((d) => d.name === 'Grinsbol')!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  const p = CARS.find((m) => m.make().name === 'Sora 2.0 Turbo')!.make();
  p.tyre = 'gravel';
  const car = new Car(p, stage);
  car.reset(145.58, -150.73, 0, 0);
  car.pos.set(145.58, -1.15, -150.73);
  car.quat.set(0.1215, 0.8227, 0.1251, 0.5411).normalize();
  car.quatInv.copy(car.quat).invert();
  car.vel.set(12.8, 0.64, -4.48);
  car.angVel.set(0.52, -0.1, -0.36);
  car.drivetrain.gear = 2;
  car.wheels.forEach((w, i) => (w.omega = [45.3, 60.2, 65.6, 44][i]!));
  car.assists.tc = false;
  let rise = 0;
  run(car, 1.2, () => ({ ...idle, throttle: 1 }), () => {
    rise = Math.max(rise, car.pos.y - stage.groundAt(car.pos.x, car.pos.z) - p.cgHeight);
  });
  check('a car leaning over a bank does not throw itself', rise < 0.6, `${rise.toFixed(2)} m up (expected < 0.6)`);
}

// 5a1e4. A car rolled far onto its side, as it went over a bank on Grinsbol, slides past a tree. The trunks met the upright
// body's outline from above, which the tree was inside, and pushed the car out along a side that faced up: metres sideways
// within a fifth of a second.
{
  const world = new FlatWorld('gravel');
  world.trunks.push({ x: 2.5, z: 0.5, y: 0, r: 0.25, scale: 1 });
  const car = new Car(arashiTurbo(), world);
  const up = new Vector3(0.52, 0.4, 0.76).normalize();
  const fwd = new Vector3(0.82, 0.04, -0.58).normalize();
  car.quat.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(up, fwd).normalize(), up, fwd));
  car.pos.set(0, 0.75, 0);
  car.vel.set(12.54, 0, -5.9);
  let jump = 0;
  const last = car.pos.clone();
  run(car, 0.3, () => idle, () => {
    jump = Math.max(jump, Math.hypot(car.pos.x - last.x - car.vel.x * DT, car.pos.z - last.z - car.vel.z * DT));
    last.copy(car.pos);
  });
  check('a tree beside a car on its side does not push it away', jump < 0.02, `pushed ${jump.toFixed(2)} m in one step (expected < 0.02)`);
}

// 5a1f. A light tap on a steering key at 97 km/h on full throttle, then the keys let go: the car keeps the heading the tap
// gave it. With the caster turning centred wheels towards the direction of travel it gave back over 40 %.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  car.reset(0, 0, 0, 27);
  car.drivetrain.gear = 4;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  let steer = 0;
  let heading = 0;
  let turned = 0;
  run(car, 2.9, (t) => {
    const target = t > 0.2 && t < 0.4 ? -1 : 0;
    // The keyboard ramp in src/input.ts.
    const rate = Math.abs(target) > Math.abs(steer) ? 5 / (1 + car.speed / 20) : 7;
    steer += Math.max(-rate * DT, Math.min(rate * DT, target - steer));
    return { ...idle, steer, throttle: 1 };
  }, () => {
    heading += car.angVel.y * DT;
    turned = Math.min(turned, heading);
  });
  const kept = heading / turned;
  check('a key tap keeps its heading', turned < -0.05 && kept > 0.9, `turned ${((-turned * 180) / Math.PI).toFixed(1)}°, kept ${(kept * 100).toFixed(0)} % (expected > 90)`);
}

// Full throttle at 80 km/h. A slightly longer key press should turn the car
// a little further, without the tail carrying a short tap into a long slide.
for (const model of CARS.filter((m) => m.make().frontShare === 0)) {
  const turn = (frames: number, fixed = false) => {
    const params = model.make();
    const damping = params.steer.keyYawDamping!;
    if (fixed) params.steer.keyYawDamping = { ...damping, slide: damping.grip };
    const car = new Car(params, new FlatWorld('gravel'));
    const yaw: number[] = [];
    let peakSlip = 0;
    let yawDrop = 0;
    const speed = 80 / 3.6;
    car.reset(0, 0, 0, speed);
    Object.assign(car.assists, { steerAssist: 0, tc: false, spinLimit: keySpinLimit(0) });
    let steer = 0;
    // 60 Hz keyboard sampling, four physics steps per frame. Hold the entry
    // speed during the half-second that loads the drivetrain.
    for (let frame = -30; frame < 210; frame++) {
      if (frame < 0) car.vel.z = speed;
      steer = frame >= 0 && frame < frames
        ? Math.min(1, steer + 5 / (1 + car.speed / 20) / 60)
        : Math.max(0, steer - 7 / 60);
      const throttle = Math.min(1, (frame + 31) * 4 / 60);
      for (let i = 0; i < 4; i++) {
        car.step(DT, { ...idle, throttle, steer, keySteer: true });
        if (frame < frames) continue;
        peakSlip = Math.max(peakSlip, Math.abs(Math.atan2(car.lateralSpeed, car.forwardSpeed)) * 180 / Math.PI);
        // Largest fall in yaw rate over 100 ms after letting go.
        const rate = car.angVel.y * 180 / Math.PI;
        yaw.push(rate);
        if (yaw.length > 24) yawDrop = Math.max(yawDrop, yaw.shift()! - rate);
      }
    }
    return { course: Math.atan2(car.vel.x, car.vel.z) * 180 / Math.PI, peakSlip, yawDrop };
  };
  const turns = [9, 12, 15, 18].map((frames) => turn(frames).course);
  check(
    model.make().name + ' steering key taps give progressive turns',
    turns[0]! > 2 && turns[3]! < 22 && turns.every((a, i) => !i || (a > turns[i - 1]! && a - turns[i - 1]! < 8)),
    turns.map((a) => a.toFixed(1) + '°').join(', '),
  );
  const before = turn(36, true);
  const after = turn(36);
  check(
    model.make().name + ' catches a sustained slide progressively',
    after.yawDrop < before.yawDrop * 0.8 && after.peakSlip > 13 && Math.abs(after.peakSlip - before.peakSlip) < 2,
    `yaw drop ${before.yawDrop.toFixed(1)} → ${after.yawDrop.toFixed(1)}°/s, peak slip ${before.peakSlip.toFixed(1)} → ${after.peakSlip.toFixed(1)}°`,
  );
}

// 5a1g. A handbrake turn in the front-driven Ljung with keys: left and the handbrake at 83 km/h, then the keys let go on
// full throttle. The car goes on in the direction it was turned to; with the full caster its pulling front wheels turned
// it back until it kept less than 20°.
{
  const p = ljung1600();
  p.tyre = 'gravel';
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 23);
  car.drivetrain.gear = 3;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  run(car, 3.5, (t) => {
    const steer = t < 0.7 ? Math.min(1, t * 2.4) : Math.max(0, 1 - (t - 0.7) * 8);
    const throttle = t < 0.1 ? 1 : t < 0.5 ? 0 : Math.min(1, (t - 0.5) * 8);
    return { ...idle, steer, throttle, handbrake: t > 0.5 && t < 0.65 ? 1 : 0 };
  });
  const course = (Math.atan2(car.vel.x, car.vel.z) * 180) / Math.PI;
  const slide = (Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))) * 180) / Math.PI;
  check('a front-driven handbrake turn keeps its direction', course > 35 && slide < 10, `going ${course.toFixed(0)}° left, sliding ${slide.toFixed(0)}° (expected > 35, < 10)`);
}

// 5a1g2. A slide caught with the keys let go, as logged in the Arashi: left into a corner at 114 km/h, a dab on the brake,
// then the keys let go and the throttle opened. The caster catches the tail and must let go as the nose swings back; held
// until the slide was over it threw the nose out of the corner.
{
  const steer = [0.98, ...keys([[1, 6]]), 0.88, 0.65, 0.53, 0.3, 0.18];
  const throttle = [1, 0.84, 0.54, 0.39, 0.1, ...keys([[0, 9]]), 0.06, 0.13, 0.27, 0.33, 0.47, 0.53, 0.67, 0.73, 0.87, 0.93];
  const brake = [0, 0.1, 0.3, 0.4, 0.6, 0.7, 0.9, 0.7, 0.29, 0.09];
  const p = arashiTurbo();
  p.tyre = 'gravel';
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 31.8);
  car.vel.x = 31.8 * Math.tan(-0.055);
  car.angVel.y = 0.669;
  car.steerAngle = 0.201;
  car.drivetrain.gear = 3;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  let tail = 0;
  let back = 0;
  run(car, 2, (t) => {
    const k = Math.floor(t / 0.025);
    return { ...idle, steer: steer[k] ?? 0, throttle: throttle[k] ?? 1, brake: brake[k] ?? 0 };
  }, () => {
    const deg = (Math.atan2(car.lateralSpeed, car.forwardSpeed) * 180) / Math.PI;
    tail = Math.max(tail, -deg);
    back = Math.min(back, (car.angVel.y * 180) / Math.PI);
  });
  check('a caught slide does not throw the nose back', tail > 8 && tail < 25 && back > -20, `tail out at most ${tail.toFixed(1)}°, nose back at ${(-back).toFixed(1)}°/s (expected 8-25, < 20)`);
}

// 5a1g2b. A slide caught on full countersteer with a gamepad, as logged in the Sora on wet gravel: 25° of slide at 115 km/h
// on full throttle, the stick to full countersteer and back. The countersteer's reach past the speed's lock followed the
// slide while it closed, so the nose swung back at 74°/s and 7° past straight, out of the corner.
{
  const steer = [...keys([[0, 7]]), -0.08, -0.21, -0.33, -0.46, -0.58, -0.71, -0.83, -0.96, -1, -1, -0.88, -0.7, -0.53, -0.35, -0.18, ...keys([[0, 5]]), 0.13, 0.25, 0.38, 0.5, 0.63, 0.75, 0.88];
  const p = applyUpgrades(CARS.find((m) => m.make().name === 'Sora 2.0 Turbo')!.make(), { gravelslicks: 1, lightweight: 1 });
  p.tyre = 'gravel';
  const world = new FlatWorld('gravel');
  world.weather = 'rain';
  const car = new Car(p, world);
  car.reset(0, 0, 0, 32);
  car.vel.x = 32 * Math.tan(-0.434);
  car.angVel.y = 0.466;
  car.steerAngle = -0.046;
  car.drivetrain.gear = 4;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = 0;
  let back = 0;
  let past = 0;
  run(car, 1.2, (t) => ({ ...idle, steer: steer[Math.floor(t / 0.025)] ?? 1, throttle: t < 0.9 ? 1 : 0 }), () => {
    back = Math.min(back, (car.angVel.y * 180) / Math.PI);
    past = Math.max(past, (Math.atan2(car.lateralSpeed, car.forwardSpeed) * 180) / Math.PI);
  });
  check('a slide held on full countersteer does not throw the nose back', back > -35 && past < 2, `nose back at ${(-back).toFixed(0)}°/s, ${past.toFixed(1)}° past straight (expected < 35, < 2)`);
}

// 5a1g3. The same in a front-driven car, as logged in the Corbeau on snow: the keys let go in a 10° slide at 110 km/h on
// full throttle. Its rear tyres pull it straight faster, so the wheels must also hold the nose back as it swings.
{
  const p = corbeauGt();
  p.tyre = 'studded';
  const car = new Car(p, new FlatWorld('snow'));
  car.reset(0, 0, 0, 30.5);
  car.vel.x = 30.5 * Math.tan(0.168);
  car.angVel.y = -0.29;
  car.steerAngle = -0.129;
  car.drivetrain.gear = 3;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  let past = 0;
  let back = 0;
  run(car, 2, () => ({ ...idle, throttle: 1 }), () => {
    past = Math.max(past, (-Math.atan2(car.lateralSpeed, car.forwardSpeed) * 180) / Math.PI);
    back = Math.max(back, (car.angVel.y * 180) / Math.PI);
  });
  check('a front-driven slide closes without swinging past straight', past < 0.9 && back < 19, `nose back at ${back.toFixed(1)}°/s, ${past.toFixed(1)}° past straight (expected < 19, < 0.9)`);
}

// 5a1g4. A hairpin on full throttle, as logged in the Corbeau on snow: full lock at 44 km/h and a pull on the handbrake. The
// spin limit for a throttle key went by the inner front wheel and cut the engine to a tenth, so the car rolled through.
{
  const p = corbeauGt();
  p.tyre = 'studded';
  const car = new Car(p, new FlatWorld('snow'));
  car.reset(0, 0, 0, 12.2);
  car.angVel.y = -0.38;
  car.steerAngle = -0.37;
  car.drivetrain.gear = 1;
  car.drivetrain.rpm = 5700;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  let turned = 0;
  run(car, 1.2, (t) => ({ ...idle, steer: -1, throttle: 1, handbrake: t > 0.12 && t < 0.25 ? 1 : 0 }), () => {
    turned -= (car.angVel.y / 240) * (180 / Math.PI);
  });
  check('a front-driven car pulls through a hairpin on full throttle', car.speed * 3.6 > 36 && turned > 45, `${(car.speed * 3.6).toFixed(1)} km/h after 1.2 s from 44, turned ${turned.toFixed(0)}° (expected > 36, > 45)`);
}

// A longer pull in the same snowy hairpin leaves both front wheels spinning. Check forward speed, since the car
// can still be moving sideways or even backwards with plenty of revs.
{
  const p = corbeauGt();
  p.tyre = 'studded';
  const car = new Car(p, new FlatWorld('snow'));
  car.reset(0, 0, 0, 12.2);
  car.angVel.y = -0.38;
  car.steerAngle = -0.37;
  Object.assign(car.assists, { steerAssist: 0, tc: false, spinLimit: keySpinLimit(car.params.frontShare) });
  let turned = 0;
  let minRpm = Infinity;
  run(car, 2.9, (t) => ({ ...idle, steer: t < 1.25 ? -1 : 0, throttle: 1, handbrake: t > 0.12 && t < 0.9 ? 1 : 0 }), (t) => {
    turned -= car.angVel.y * DT * (180 / Math.PI);
    if (t > 1.1) minRpm = Math.min(minRpm, car.drivetrain.rpm);
  });
  const afterTwo = car.forwardSpeed * 3.6;
  run(car, 0.5, () => ({ ...idle, throttle: 1 }));
  const exit = car.forwardSpeed * 3.6;
  check('a long handbrake turn on snow keeps front drive', minRpm > 4000 && afterTwo > 4 && exit > afterTwo + 4 && turned > 115,
    `minimum ${minRpm.toFixed(0)} rpm, ${afterTwo.toFixed(1)} → ${exit.toFixed(1)} km/h at 2 and 2.5 s after release, turned ${turned.toFixed(0)}°`);
}

// Valsfäboda's first tight left in slush. Replay the keyboard ramps through braking, handbrake and exit.
{
  const def = STAGES.find((s) => s.name === 'Valsfäboda')!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  stage.weather = 'thaw';
  const start = stage.poseAt(148);
  const turn = (tyre: TyreType, speed: number, braking: number, pull: number) => {
    const p = applyUpgrades(corbeauGt(), { rallytyres: 1, raceintake: 1, raceexhaust: 1 });
    p.tyre = tyre;
    const car = new Car(p, stage);
    car.reset(start.x, start.z, -0.045, speed);
    Object.assign(car.assists, { steerAssist: 0, tc: false, spinLimit: keySpinLimit(p.frontShare) });
    let steer = 0;
    let maxSlide = 0;
    let maxOffset = 0;
    let downshiftSpeed: number | undefined;
    let minRpm = Infinity;
    run(car, 5.7, (t) => {
      const turnTime = t - braking;
      if (turnTime >= 0) steer = Math.min(1, Math.max(0, steer + DT * (turnTime < 1.6 ? 5 / (1 + car.speed / 20) : -7)));
      return {
        steer, brake: turnTime < 0 ? 1 : 0, handbrake: turnTime > 0.3 && turnTime < 0.3 + pull ? 1 : 0,
        throttle: Math.min(1, Math.max(0, (turnTime - 0.65) * 4)),
      };
    }, (t) => {
      // After 2.4 s the automatic is free to kick down again.
      const sinceRelease = t - braking - 0.3 - pull;
      if (sinceRelease < 2.4 - DT && car.drivetrain.gear === 1) downshiftSpeed ??= car.speed;
      if (t > 2.7) minRpm = Math.min(minRpm, car.drivetrain.rpm);
      maxSlide = Math.max(maxSlide, Math.abs(Math.atan2(car.lateralSpeed, car.forwardSpeed)) * 180 / Math.PI);
      maxOffset = Math.max(maxOffset, stage.project(car.pos.x, car.pos.z).d);
    });
    return { exit: car.forwardSpeed * 3.6, maxSlide, maxOffset, downshiftSpeed, minRpm };
  };
  // With the stronger slush brakes, enter at 83 km/h to reach the bend in second.
  const bend = turn('snow', 23, 1.35, 0.4);
  check('keyboard FWD holds second during the Valsfäboda slide',
    bend.downshiftSpeed === undefined && bend.minRpm > 4000 && bend.exit > 24 && bend.maxSlide > 30 && bend.maxOffset < 3.5,
    JSON.stringify(bend));
  // With a longer brake application the car slows to walking pace before the hold expires.
  for (const [tyre, speed] of [['studded', 15], ['snow', 17]] as const) {
    const slow = turn(tyre, speed, 1.7, 0.7);
    check('keyboard FWD gives first back at walking pace', slow.downshiftSpeed !== undefined &&
      slow.downshiftSpeed <= 3.1 && slow.minRpm > 4000, tyre + ' ' + JSON.stringify(slow));
  }
}

// The throttle key can preserve drive through deep slides on matching tyres.
{
  const p = applyUpgrades(corbeauGt(), { rallytyres: 1, raceintake: 1, raceexhaust: 1 });
  p.tyre = 'snow';
  const slush = new FlatWorld('snow');
  slush.weather = 'thaw';
  const car = new Car(p, slush);
  const originalGrip = car.surfaceGrip('snow');
  car.assists.tc = false;
  car.assists.spinLimit = 2;
  const keyGrip = car.surfaceGrip('snow');
  car.assists.spinLimit = 0;
  check('switching to a trigger preserves slush grip',
    keyGrip === originalGrip && car.surfaceGrip('snow') === originalGrip, p.name);
  check('deep slide throttle ramps symmetrically and requires both front tyres on the road',
    [-0.7, 0.7].every(beta => Math.abs(slideThrottleFloor(beta, 'snow', 'thaw', 'snow', 'snow') - 0.25) < 1e-8 &&
      slideThrottleFloor(beta, 'gravel', 'rain', 'mud', 'gravel') === 0), p.name);
  const slideGas = (params: CarParams, lateral: number, surface: SurfaceId = 'snow', weather: Weather = 'thaw', spinLimit = keySpinLimit(params.frontShare)) => {
    const world = new FlatWorld(surface);
    world.weather = weather;
    const car = new Car(params, world);
    Object.assign(car.assists, { tc: false, spinLimit });
    car.reset(0, 0, 0, 10);
    car.vel.x = lateral;
    for (const w of car.wheels) {
      w.surface = surface;
      w.fz = 3000;
      w.kappa = 4;
    }
    car.step(DT, { ...idle, throttle: 1 });
    return car.assistedThrottle;
  };
  const ljung = applyUpgrades(ljung1600(), { rallytyres: 1, raceintake: 1, raceexhaust: 1 });
  for (const lateral of [-18, 18]) {
    ljung.tyre = 'gravel';
    check('deep FWD slide preserves half throttle on dry and wet gravel',
      slideGas(ljung, lateral, 'gravel', 'clear') === 0.5 && slideGas(ljung, lateral, 'gravel', 'rain') === 0.5, String(lateral));
    ljung.tyre = 'studded';
    check('deep FWD slide preserves half throttle on snow and slush',
      slideGas(ljung, lateral, 'snow', 'overcast') === 0.5 && slideGas(p, lateral) === 0.5, String(lateral));
  }
  check('ordinary spin limit on mismatched tyres, banks and shallow slides',
    slideGas(ljung, 18) === 0.1 && slideGas(p, 18, 'snowbank') === 0.1 && slideGas(p, 4) === 0.1, p.name);
  check('analogue gas stays uncut', slideGas(p, 18, 'snow', 'thaw', 0) === 1, p.name);
  for (const other of [kvarn240(), henryTurbo4x4()]) {
    other.tyre = 'snow';
    const rear = new Car(other, slush);
    const grip = rear.surfaceGrip('snow');
    rear.assists.spinLimit = keySpinLimit(other.frontShare);
    check('RWD and AWD retain standard grip and spin limit',
      rear.assists.spinLimit === 1.25 && rear.surfaceGrip('snow') === grip && slideGas(other, 18) === 0.1, other.name);
  }
}

// 5a1h. Countersteering in the front-driven Ljung on full throttle, as logged: the full countersteer key in a 16° slide
// at 56 km/h, the keys let go, then steering the other way. Its pulling front wheels throw the car the other way; with
// the countersteer turned all the way to the direction of travel it went into a 40° slide and spun.
{
  const p = ljung1600();
  p.tyre = 'gravel';
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 15.6);
  car.vel.x = 15.6 * Math.tan(-0.108);
  car.angVel.y = 1.24;
  car.drivetrain.gear = 2;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  const steer = [...keys([[0, 6]]), -0.02, -0.09, -0.16, -0.23, -0.3, -0.37, -0.44, -0.51, -0.58, -0.65, -0.72, -0.78, -0.85, -0.92, -0.99, ...keys([[-1, 13]]), -0.82, -0.65, -0.47, -0.3, -0.12, ...keys([[0, 20]]), 0.07, 0.14, 0.21, 0.29, 0.36, 0.43, 0.5, 0.58, 0.65, 0.72, 0.8, 0.87, 0.94, ...keys([[1, 12]])];
  let max = 0;
  // The log's keys come 25 ms apart.
  run(car, 3.5, (t) => ({ ...idle, steer: steer[Math.floor(t / 0.025)] ?? 0, throttle: 1 }), () => {
    max = Math.max(max, (Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))) * 180) / Math.PI);
  });
  check('a front-driven countersteer on full throttle does not throw the car', max < 25, `tail out at most ${max.toFixed(0)}° (expected < 25)`);
}

// 5a1i. Braking into a handbrake turn, as logged in the front-driven Kaze: full brake and full steer at 83 km/h, the
// handbrake pulled for 0.15 s. With the ABS off on every wheel while the handbrake was up, the front wheels locked, the
// gearbox dropped to first and the car turned 10° where it should have swung round.
{
  const p = kaze18r();
  p.tyre = 'gravel';
  const car = new Car(p, new FlatWorld('gravel'));
  car.reset(0, 0, 0, 23);
  car.vel.x = 23 * Math.tan(-0.029);
  car.angVel.y = 0.31;
  car.drivetrain.gear = 2;
  car.drivetrain.rpm = 5480;
  car.steerAngle = 0.31;
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  car.assists.spinLimit = keySpinLimit(car.params.frontShare);
  const brake = [1, 1, 1, 1, 1, 1, 1, 1, 0.8, 0.5, 0.2];
  let turned = 0;
  run(car, 0.8, (t) => { const i = Math.floor(t / 0.025); return { ...idle, steer: 1, brake: brake[i] ?? 0, handbrake: i >= 3 && i < 9 ? 1 : 0 }; }, () => {
    turned += car.angVel.y / 240;
  });
  turned = (turned * 180) / Math.PI;
  check('a handbrake pulled while braking swings the car round', turned > 20 && car.drivetrain.gear === 2, `turned ${turned.toFixed(0)}° in 0.8 s, gear ${car.drivetrain.gear} (expected > 20°, still second)`);
}

// 5a1j. Wheels spinning backwards in a forward gear, in the air (upside down after a crash, or rolling back down a
// hill): the engine brake holds them back. It pushed the shaft backwards whatever way it turned, so it barely slowed
// them and the engine sat at the limiter with the throttle shut.
{
  const car = new Car(kvarn240(), new FlatWorld('gravel'));
  car.reset(0, 0, 0, 0);
  car.pos.y = 1000;
  car.drivetrain.gear = 1;
  car.drivetrain.rpm = 3500;
  for (const w of car.wheels) w.omega = -80;
  run(car, 2, () => idle);
  const spin = -car.wheels[2]!.omega;
  check('the engine brake slows wheels turning backwards', spin < 60, `driven wheels at ${spin.toFixed(0)} rad/s backwards after 2 s from 80 with the throttle shut (expected < 60)`);
  // The brake key reverses an automatic once the car stands; with no wheel on the ground it is still a brake, or
  // holding it on the roof revved the engine to the limiter.
  for (const w of car.wheels) w.omega = 0;
  run(car, 1, () => ({ ...idle, brake: 1 }));
  check('no wheel on the ground: the brake key does not reverse', car.drivetrain.gear === 1 && car.drivetrain.rpm < 2000, `gear ${car.drivetrain.gear}, ${car.drivetrain.rpm.toFixed(0)} rpm (expected first, < 2000)`);
}

// 5a2. Revving on the start line in neutral: the engine revs, the car stays, and at GO an automatic is in drive and pulls away.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  run(car, 2, () => ({ ...idle, throttle: 1, brake: 0.2, handbrake: 1, neutral: true }));
  const rpm = car.drivetrain.rpm;
  let cuts = 0;
  let cut = car.drivetrain.limiterCut;
  run(car, 1, () => {
    if (car.drivetrain.limiterCut && !cut) cuts++;
    cut = car.drivetrain.limiterCut;
    return { ...idle, throttle: 1, brake: 0.2, handbrake: 1, neutral: true };
  });
  check('neutral: bounces on the limiter', cuts >= 5 && cuts <= 15, `${cuts} cuts in 1 s`);
  check('neutral: revs on the line', rpm > car.params.engine.limiterRpm * 0.94 && car.speed < 0.1 && car.drivetrain.gear === 0, `${rpm.toFixed(0)} rpm, ${car.speed.toFixed(2)} m/s, gear ${car.drivetrain.gear}`);
  run(car, 1, () => ({ ...idle, throttle: 1 }));
  check('neutral: drive at GO', car.drivetrain.gear >= 1 && car.forwardSpeed > 2, `gear ${car.drivetrain.gear}, ${car.forwardSpeed.toFixed(1)} m/s after 1 s`);
}

// 5b. Full throttle in a gravel corner with assists on (as on a keyboard): the car must not spin.
for (const [v0, steer] of [[15, 0.6], [20, 0.5], [25, 0.4]] as const) {
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  car.reset(0, 0, 0, v0);
  let maxBeta = 0;
  run(car, 5, (t) => ({ ...idle, steer, throttle: t > 0.5 ? 1 : 0.3 }), () => {
    if (car.speed > 3) maxBeta = Math.max(maxBeta, Math.abs(Math.atan2(car.lateralSpeed, car.forwardSpeed)));
  });
  const deg = (maxBeta * 180) / Math.PI;
  check(`full throttle in corner ${v0} m/s`, deg < 30, `max slip angle ${deg.toFixed(0)}° (expected < 30)`);
}

// The medium jump on level gravel. Check the wheel geometry after integration,
// including the first frame of landing before contact forces have caught up.
function checkLanding(model: (typeof CARS)[number], params: CarParams, label: string) {
  const jump = TEST_OBSTACLES.find((o) => o.name === 'medium jump')!;
  const road = new class extends FlatWorld {
    override heightAt(_x = 0, z = 0) {
      return z >= 35 && z < 35 + jump.length ? jump.height(z - 35) : 0;
    }
  }('gravel');
  const car = new Car(params, road);
  car.reset(0, 0, 0, 100 / 3.6);
  run(car, 1, () => idle);
  const lengths = car.wheels.map((w) => w.length);
  let air = 0;
  let extension = 0;
  let sink = 0;
  let load = 0;
  const maxLoad = model.body === 'kvarn240' || model.body === 'henryHatch' ? 5 : 6.5;
  run(car, 2.5, () => idle, () => {
    if (car.wheels.every((w) => !w.contact)) air += DT;
    load = Math.max(load, car.wheels.reduce((sum, w) => sum + w.fz, 0) / (car.params.mass * 9.81));
    car.wheels.forEach((w, i) => {
      extension = Math.max(extension, (w.length - lengths[i]!) / DT);
      lengths[i] = w.length;
      const { x, y, z } = w.contactW;
      sink = Math.max(sink, road.heightAt(x, z) - y);
    });
  });
  check(
    car.params.name + label + ' medium jump: controlled droop and landing',
    air > 0.4 && extension < 2 && sink < 0.005 && load < maxLoad && car.wheels.every((w) => w.fz > 0),
    `${air.toFixed(2)} s airborne, extension ${extension.toFixed(2)} m/s, sink ${(sink * 1000).toFixed(2)} mm, peak load ${load.toFixed(2)} times weight`,
  );
}

for (const model of CARS) {
  checkLanding(model, model.make(), '');
  if (model.body === 'soraTurbo') checkLanding(model, applyUpgrades(model.make(), { roughsuspension: 1 }), ' rough suspension');
}

// 6. Test track: washboard, jump and landing without falling apart.
{
  const world = new World();
  const car = makeCar(world, 'gravel');
  car.reset(0, 100, 0, 22);
  let maxAir = 0;
  let air = 0;
  let maxSpeed = 0;
  run(car, 6, (_t, c) => ({ ...idle, throttle: c.forwardSpeed < 22 ? 0.6 : 0.1 }), () => {
    const inAir = car.wheels.every((w) => !w.contact);
    air = inAir ? air + DT : 0;
    maxAir = Math.max(maxAir, air);
    maxSpeed = Math.max(maxSpeed, car.speed);
  });
  check('washboard + jump', maxSpeed < 40 && car.pos.y < 6 && Math.abs(car.pos.x) < 20, `max speed ${maxSpeed.toFixed(1)} m/s, longest airtime ${maxAir.toFixed(2)} s, z=${car.pos.z.toFixed(0)}, y=${car.pos.y.toFixed(2)}`);
  check('jump: car is on its wheels afterwards', car.wheels.filter((w) => w.contact).length >= 3 || car.pos.z < 185, `contact ${car.wheels.filter((w) => w.contact).length}/4`);
}

// 7. Crash test against the concrete wall at z=260
{
  const world = new World();
  const car = makeCar(world, 'gravel');
  car.reset(0, 235, 0, 20);
  let maxJ = 0;
  let events = 0;
  run(car, 4, () => idle, () => {
    for (const e of car.damageEvents) {
      maxJ = Math.max(maxJ, e.impulse);
      events++;
    }
    car.damageEvents.length = 0;
  });
  check('crash: the wall stops the car', car.pos.z < 261 && car.speed < 3, `z=${car.pos.z.toFixed(2)} speed ${car.speed.toFixed(2)}`);
  check('crash: damage registered', car.damage.front > 0.1 && events > 3, `front damage ${car.damage.front.toFixed(2)}, ${events} contact events, largest ${maxJ.toFixed(0)} Ns`);
  check('crash: the windscreen breaks, the rear window stays', car.glass[0]! >= GLASS_BROKEN && car.glass[1] === 0, car.glass.map((g) => g.toFixed(2)).join('/'));
  check('crash: power reduced', car.drivetrain.powerFactor < 1, `power factor ${car.drivetrain.powerFactor.toFixed(2)}`);
  // Protection (career parts): a sump guard halves what a ground hit does, reinforced rims what any hit does to a wheel.
  const struck = (protection?: { ground?: number; wheels?: number }) => {
    const c = new Car({ ...kvarn240(), protection }, world);
    c.registerDamage(new Vector3(0.5, -0.2, 0), 6000, 'ground');
    const ground = { body: c.damage.left, wheel: Math.max(...c.wheels.map((w) => w.damage)) };
    c.registerDamage(new Vector3(-0.5, 0, 0), 6000, 'object');
    return { ground, object: c.damage.right };
  };
  const [bare, guarded, rimmed] = [struck(), struck({ ground: 0.5 }), struck({ wheels: 0.5 })];
  const half = (a: number, b: number) => Math.abs(a - 2 * b) < 1e-9 && b > 0;
  check(
    'protection: sump guard and reinforced rims',
    half(bare.ground.body, guarded.ground.body) && half(bare.ground.wheel, guarded.ground.wheel) && guarded.object === bare.object &&
      half(bare.ground.wheel, rimmed.ground.wheel) && rimmed.ground.body === bare.ground.body,
    `ground hit: body ${bare.ground.body.toFixed(3)} → ${guarded.ground.body.toFixed(3)}, wheel ${bare.ground.wheel.toFixed(3)} → ${rimmed.ground.wheel.toFixed(3)}`,
  );
}

// 8. Stage: geometry and surface per control point.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  const pts = STAGE_SKOGSBERG.points;
  const onPoints = pts.slice(1, -1).every((p) => {
    const hit = stage.project(p.x, p.z);
    return hit.d < 0.5 && Math.abs(stage.heightAt(p.x, p.z) - p.y) < 0.3;
  });
  check('stage: road passes through the control points', onPoints, `length ${stage.length} m`);
  const seen = new Set(stage.surfaces);
  const wanted = new Set(pts.slice(0, -1).map((p) => p.surface));
  check('stage: surface per point', [...wanted].every((x) => seen.has(x)), [...seen].join(', '));
  const p = stage.poseAt(START_S);
  const lx = Math.cos(p.heading);
  const lz = -Math.sin(p.heading);
  const verge = stage.surfaceAt(p.x + lx * 6, p.z + lz * 6);
  check('stage: road edge is mud', verge === 'mud', verge);
}

// 8b. The barriers give way to a hard hit: the car loses a little speed, takes a small hit and the pieces fly off. A
// slow one shoves the barrier along whole. The low barriers and the tall ones with arrows alike.
for (const arrow of [0, 1] as const) {
  const stage = new Stage(STAGE_SKOGSBERG);
  for (const r of stage.barriers) r.arrow = arrow;
  withoutForest(stage); // the barriers only: past one, the crossing road bends away into the forest
  withoutBales(stage);
  const barriers = new Barriers(stage);
  const hit = (k: number, speed: number) => {
    const r = stage.barriers[k]!;
    barriers.reset();
    const car = makeCar(stage, 'gravel');
    // Out along the crossing road, as a car overshooting into it: the barrier stands square to the stage, at an angle to it.
    const yaw = r.heading;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    car.reset(r.x - fx * 6, r.z - fz * 6, yaw, speed);
    let before = 0;
    let after = 0;
    run(car, 2, () => idle, (t) => {
      barriers.update(car, DT);
      const along = (car.pos.x - r.x) * fx + (car.pos.z - r.z) * fz;
      if (along < -4) before = car.forwardSpeed;
      if (t < 0.9) after = car.forwardSpeed;
    });
    const past = (car.pos.x - r.x) * fx + (car.pos.z - r.z) * fz > 2;
    const flown = barriers.parts.filter((p) => p.pos.distanceTo(p.home.pos) > 3).length;
    const own = barriers.parts.filter((p) => Math.hypot(p.home.pos.x - r.x, p.home.pos.z - r.z) < r.halfWidth + 0.1);
    const moved = Math.min(...own.map((p) => p.pos.distanceTo(p.home.pos)));
    // The two posts' distance stays as built while the barrier is whole.
    const [a, b] = own.filter((p) => p.color === 'post');
    const apart = Math.abs(a!.pos.distanceTo(b!.pos) - a!.home.pos.distanceTo(b!.home.pos));
    // Broken in two or three pieces (which way they fly is random, so the posts can land as far apart as built).
    const broken = barriers.groups[k]!.pieces.length >= 2;
    // Let the parts land: air drag and ground friction stop them within a few car lengths.
    for (let t = 0; t < 8; t += DT) barriers.update(car, DT);
    const spread = Math.max(...barriers.parts.map((p) => Math.hypot(p.pos.x - p.home.pos.x, p.pos.z - p.home.pos.z)));
    const settled = barriers.parts.every((p) => p.resting);
    // How far the lowest corner of any part has sunk below the ground under it (a broken piece must lie on it, not stand in it).
    let buried = 0;
    for (const p of barriers.parts)
      for (let s = 0; s < 8; s++) {
        const c = new Vector3(s & 1 ? 0.5 : -0.5, s & 2 ? 0.5 : -0.5, s & 4 ? 0.5 : -0.5).multiply(p.size).applyQuaternion(p.quat).add(p.pos);
        buried = Math.max(buried, stage.heightAt(c.x, c.z) - c.y);
      }
    return { past, loss: 1 - after / before, flown, moved, apart, broken, front: car.damage.front, spread, settled, buried };
  };
  // A piece rests on the ground under its middle, so on a slope the tall ones' far corners dip in more.
  const sunk = arrow ? 0.2 : 0.1;
  const results = stage.barriers.map((_, k) => hit(k, 15));
  const slow = stage.barriers.map((_, k) => hit(k, 3));
  const ok =
    results.every((x) => x.past && x.loss > 0.01 && x.loss < 0.15 && x.flown >= 4 && x.broken && x.front < 0.1 && x.spread < 25 && x.settled && x.buried < sunk) &&
    slow.every((x) => x.moved > 0.3 && !x.broken && x.apart < 0.01 && x.front === 0 && x.settled && x.buried < sunk);
  const r0 = results[0]!;
  check(`stage: ${arrow ? 'arrow barriers' : 'barriers'} give way to a hard hit only`, ok, `${results.filter((x) => x.past).length}/${results.length} through, speed loss ${(r0.loss * 100).toFixed(1)} %, ${r0.flown} parts flown, furthest ${Math.max(...results.map((x) => x.spread)).toFixed(1)} m, deepest sunk ${(Math.max(...results.map((x) => x.buried)) * 100).toFixed(0)} cm, front damage ${(r0.front * 100).toFixed(0)} % · at 3 m/s shoved ${Math.min(...slow.map((x) => x.moved)).toFixed(1)}–${Math.max(...slow.map((x) => x.moved)).toFixed(1)} m, posts ${Math.max(...slow.map((x) => x.apart)).toFixed(3)} m off`);
}

// 8c. The edge posts give way: the car hardly notices one, it lands nearby, and a car on the centre line leaves them be.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  withoutBales(stage); // a pole beside a junction's bales knocks one too
  const barriers = new Barriers(stage);
  const results = stage.poles.filter((_, i) => i % 40 === 7).map((pole) => {
    barriers.reset();
    const car = makeCar(stage, 'gravel');
    const { heading } = stage.poseAt(pole.s);
    car.reset(pole.x - Math.sin(heading) * 8, pole.z - Math.cos(heading) * 8, heading, 15);
    // The speed in the step before and after the hit.
    let before = 0;
    let loss = 0;
    run(car, 1, () => idle, () => {
      const v = car.forwardSpeed;
      const down = barriers.fallen.length;
      barriers.update(car, DT);
      if (barriers.fallen.length > down) before = v;
      else if (before && !loss) loss = 1 - v / before;
    });
    const hit = barriers.fallen.length === 1;
    for (let t = 0; t < 8; t += DT) barriers.update(car, DT);
    const p = barriers.fallen[0];
    const spread = p ? Math.hypot(p.pos.x - pole.x, p.pos.z - pole.z) : Infinity;
    return { hit, loss, spread, settled: !!p?.resting, damage: car.damage.front };
  });
  barriers.reset();
  const car = makeCar(stage, 'gravel');
  for (let s = 0; s < stage.length; s += 2) {
    const p = stage.poseAt(s);
    car.reset(p.x, p.z, p.heading, 0);
    barriers.update(car, DT);
  }
  const clean = barriers.fallen.length;
  const ok = results.length >= 3 && results.every((x) => x.hit && x.loss < 0.05 && x.spread < 25 && x.settled && x.damage === 0) && clean === 0;
  const r0 = results[0]!;
  check('stage: edge posts give way', ok, `${results.filter((x) => x.hit).length}/${results.length} hit, speed loss ${(r0.loss * 100).toFixed(1)} %, furthest ${Math.max(...results.map((x) => x.spread)).toFixed(1)} m, ${clean} knocked from the centre line`);
}

// 8c2. The sponsor signs at the start and finish give way: a fast car sends one flying, a slow one shoves it along
// standing, and a car on the centre line leaves them be.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  withoutForest(stage);
  withoutBales(stage);
  const barriers = new Barriers(stage);
  const hit = (k: number, speed: number) => {
    const sign = stage.signs[k]!;
    barriers.reset();
    const car = makeCar(stage, 'gravel');
    // Straight at its front.
    const h = sign.yaw + Math.PI;
    car.reset(sign.x - Math.sin(h) * 3, sign.z - Math.cos(h) * 3, h, speed);
    let before = 0;
    let after = 0;
    run(car, speed > 5 ? 0.6 : 2, () => idle, () => {
      const v = car.vel.length();
      const down = barriers.signs[k]!.down;
      barriers.update(car, DT);
      if (!down && barriers.signs[k]!.down) [before, after] = [v, car.vel.length()];
    });
    const s = barriers.signs[k]!;
    // A long board can rock for over 13 s after the hit with the new suspension.
    for (let t = 0; t < 15 && !s.resting; t += DT) barriers.update(car, DT);
    const upright = new Vector3(0, 1, 0).applyQuaternion(s.quat).y;
    return { down: s.down, loss: before ? 1 - after / before : 0, moved: Math.hypot(s.pos.x - sign.x, s.pos.z - sign.z), upright, settled: s.resting, damage: car.damage.front };
  };
  const fast = stage.signs.map((_, k) => hit(k, 15));
  const slow = stage.signs.map((_, k) => hit(k, 3));
  barriers.reset();
  const car = makeCar(stage, 'gravel');
  for (let s = 0; s < stage.length; s += 2) {
    const p = stage.poseAt(s);
    car.reset(p.x, p.z, p.heading, 0);
    barriers.update(car, DT);
  }
  const clean = barriers.signs.every((s) => s.resting && !s.down);
  const ok =
    new Set(stage.signs.map((s) => s.format)).size >= 2 && clean &&
    fast.every((x) => x.down && x.loss > 0.005 && x.loss < 0.1 && x.moved > 2 && x.moved < 25 && Math.abs(x.upright) < 0.5 && x.settled && x.damage < 0.15) &&
    slow.every((x) => !x.down && x.moved > 0.2 && x.upright > 0.99 && x.settled && x.damage < 0.03);
  const span = (v: number[], d: number) => `${Math.min(...v).toFixed(d)}–${Math.max(...v).toFixed(d)}`;
  check('stage: sponsor signs give way', ok, `${stage.signs.length} signs (${[...new Set(stage.signs.map((s) => s.format))].join(', ')}), 15 m/s: ${fast.filter((x) => x.down).length} down, speed loss ${span(fast.map((x) => x.loss * 100), 1)} %, ${span(fast.map((x) => x.moved), 1)} m away, upright ${span(fast.map((x) => x.upright), 2)}, ${fast.filter((x) => x.settled).length} settled, damage ${span(fast.map((x) => x.damage), 2)} · 3 m/s: shoved ${span(slow.map((x) => x.moved), 1)} m, upright ${span(slow.map((x) => x.upright), 2)}, ${slow.filter((x) => x.settled).length} settled, ${slow.filter((x) => x.down).length} down, damage ${span(slow.map((x) => x.damage), 3)} · centre line ${clean ? 'clear' : 'hits one'}`);
}

// 8d. A fence on a field breaks on a hard, steep hit; a glancing or slow one still slides along or stops the car.
{
  const stage = new Stage({ ...STAGE_SKOGSBERG, landmarks: [{ kind: 'field', side: 1, from: 200, to: 400 }] });
  const barriers = new Barriers(stage);
  const fences = stage.props.filter((p) => p.kind === 'fence');
  const post = fences[Math.floor(fences.length / 2)]!;
  // The fence's normal, pointing away from the road (the field is on the left).
  const nx = Math.cos(post.yaw);
  const nz = -Math.sin(post.yaw);
  const hitFence = (deg: number, speed: number) => {
    barriers.reset();
    const car = makeCar(stage, 'gravel');
    const h = post.yaw + (deg * Math.PI) / 180;
    car.reset(post.x - Math.sin(h) * 6, post.z - Math.cos(h) * 6, h, speed);
    run(car, 1.5, () => idle, () => barriers.update(car, DT));
    const through = (car.pos.x - post.x) * nx + (car.pos.z - post.z) * nz > 1;
    const broken = barriers.fallen.length;
    for (let t = 0; t < 8; t += DT) barriers.update(car, DT);
    const spread = Math.max(0, ...barriers.fallen.map((p) => Math.hypot(p.pos.x - post.x, p.pos.z - post.z)));
    return { through, broken, speed: car.speed, spread, settled: barriers.fallen.every((p) => p.resting) };
  };
  const steep = hitFence(70, 20);
  const glance = hitFence(12, 20);
  const slow = hitFence(70, 5);
  const ok = fences.length > 20 && steep.through && steep.broken >= 2 && steep.speed > 12 && steep.spread < 25 && steep.settled && !glance.broken && glance.speed > 14 && !slow.broken && !slow.through;
  check('fence: breaks on a hard hit only', ok, `70° at 20 m/s: ${steep.broken} parts, through at ${steep.speed.toFixed(1)} m/s, furthest ${steep.spread.toFixed(1)} m · 12°: ${glance.broken} parts, ${glance.speed.toFixed(1)} m/s · 70° at 5 m/s: ${slow.broken} parts, ${slow.through ? 'through' : 'stopped'}`);
}

// 8e. A silage bale is shoved away: a fast hit dents the car and sends the bale sliding, a slow one just pushes it.
{
  // A harvested field (210 is not a meadow, see isMeadow); the one from 200 is a meadow and gets no bales.
  const stage = new Stage({ ...STAGE_SKOGSBERG, landmarks: [{ kind: 'field', side: 1, from: 210, to: 600 }] });
  const meadow = new Stage({ ...STAGE_SKOGSBERG, landmarks: [{ kind: 'field', side: 1, from: 200, to: 600 }] });
  check('meadows: tall grass, no bales', isMeadow(meadow.landmarks[0]!) && !isMeadow(stage.landmarks[0]!) && meadow.props.filter((p) => p.kind === 'bale').length === new Stage(STAGE_SKOGSBERG).props.filter((p) => p.kind === 'bale').length, '');
  const barriers = new Barriers(stage);
  const bales = stage.props.filter((p) => p.kind === 'bale');
  const bale = bales[0]!;
  const road = stage.poseAt(stage.project(bale.x, bale.z).s);
  const h = Math.atan2(bale.x - road.x, bale.z - road.z);
  const shove = (speed: number, from: number) => {
    barriers.reset();
    const car = makeCar(stage, 'gravel');
    car.reset(bale.x - Math.sin(h) * from, bale.z - Math.cos(h) * from, h, speed);
    let before = 0;
    let after = 0;
    let n = 0;
    // Only the hit: then the car stands still (past the bale lie more fields and the forest) while the bale settles.
    run(car, 1.2, () => idle, () => {
      const v = car.speed;
      barriers.update(car, DT);
      if (barriers.fallen.length && !before) before = v;
      if (before && ++n === 24) after = car.speed;
    });
    const damage = car.damage.front + car.damage.left + car.damage.right;
    for (let t = 0; t < 8; t += DT) barriers.update(car, DT);
    const b = barriers.fallen.find((p) => p.kind === 'bale' && p.id === stage.props.indexOf(bale));
    const moved = b ? Math.hypot(b.pos.x - bale.x, b.pos.z - bale.z) : 0;
    const lying = b ? b.pos.y - stage.heightAt(b.pos.x, b.pos.z) : 0;
    return { loss: before ? 1 - after / before : 0, moved, lying, settled: barriers.fallen.every((p) => p.resting), damage };
  };
  const fast = shove(15, 8);
  const slow = shove(3, 3);
  const ok = bales.length > 0 && fast.loss > 0.15 && fast.loss < 0.5 && fast.moved > 5 && fast.moved < 30 && fast.damage > 0.05 && fast.damage < 0.6 && Math.abs(fast.lying - 0.75) < 0.05 && fast.settled && slow.moved > 0.2 && slow.moved < 4 && slow.damage === 0;
  check('bale: shoved away, dents the car', ok, `15 m/s: speed loss ${(fast.loss * 100).toFixed(0)} %, bale ${fast.moved.toFixed(1)} m away, damage ${(fast.damage * 100).toFixed(0)} % · 3 m/s: bale ${slow.moved.toFixed(1)} m, damage ${(slow.damage * 100).toFixed(0)} %`);
}

// 7b. A fence along the road: a glancing hit slides along it, a steep one stops the car.
{
  const fenceRun = (deg: number) => {
    const world = new World();
    for (let z = 0; z < 80; z += 2.5) world.trunks.push({ x: 3, z, y: world.heightAt(3, z), r: 0.12, scale: 0, hidden: true, line: 0 });
    const car = makeCar(world, 'gravel');
    const h = (deg * Math.PI) / 180;
    car.reset(3 - Math.sin(h) * 6, 20 - Math.cos(h) * 6, h, 20);
    run(car, 2, () => idle);
    return { speed: car.speed, damage: car.damage.front + car.damage.left + car.damage.right };
  };
  const glance = fenceRun(12);
  const steep = fenceRun(70);
  check('fence: glancing hit slides along', glance.speed > 14 && steep.speed < glance.speed * 0.6, `12°: ${glance.speed.toFixed(1)} m/s, damage ${(glance.damage * 100).toFixed(0)} % · 70°: ${steep.speed.toFixed(1)} m/s, damage ${(steep.damage * 100).toFixed(0)} %`);
}

// 8f. A young tree snaps when the car comes at it fast, and holds when it comes slowly; a grown one always holds.
{
  const hitTree = (scale: number, speed: number) => {
    // A lone tree on the road, the car coming at it along the road.
    const stage = new Stage(STAGE_SKOGSBERG);
    withoutForest(stage);
    const p = stage.poseAt(START_S + 30);
    const t = { x: p.x, z: p.z, y: stage.heightAt(p.x, p.z), r: 0.33 * scale, scale };
    stage.trunks.push(t);
    const barriers = new Barriers(stage);
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const car = makeCar(stage, 'gravel');
    car.reset(t.x - fx * 10, t.z - fz * 10, p.heading, speed);
    // The speed just before the snap, and a tenth of a second after it.
    let before = 0;
    let after = 0;
    let snapped = -1;
    run(car, 1.5, () => idle, (time) => {
      barriers.update(car, DT);
      if (!barriers.fallen.length) before = car.forwardSpeed;
      else if (snapped < 0) snapped = time;
      else if (!after && time > snapped + 0.1) after = car.forwardSpeed;
    });
    for (let s = 0; s < 4; s += DT) barriers.update(car, DT);
    const past = (car.pos.x - t.x) * fx + (car.pos.z - t.z) * fz > 1;
    const felled = barriers.fallen.length === 1 && barriers.fallen[0]!.resting;
    return { past, felled, loss: after ? 1 - after / before : 1, damage: car.damage.front };
  };
  const young = hitTree(0.4, 15);
  const slow = hitTree(0.4, 5);
  const sapling = hitTree(0.6, 20);
  const saplingSlow = hitTree(0.6, 12);
  const grown = hitTree(1.2, 20);
  const ok =
    young.past && young.felled && young.loss < 0.1 && !slow.past && !slow.felled &&
    sapling.past && sapling.felled && sapling.loss > young.loss && sapling.loss < 0.3 && !saplingSlow.past && !grown.past && !grown.felled;
  const held = (x: { felled: boolean }) => (x.felled ? 'snapped' : 'held');
  check(
    'stage: young trees snap in a fast hit',
    ok,
    `14 cm at 54 km/h: ${held(young)}, speed loss ${(young.loss * 100).toFixed(0)} %, front damage ${(young.damage * 100).toFixed(0)} % · at 18 km/h: ${held(slow)} · ` +
      `22 cm at 72 km/h: ${held(sapling)}, speed loss ${(sapling.loss * 100).toFixed(0)} %, front damage ${(sapling.damage * 100).toFixed(0)} % · at 43 km/h: ${held(saplingSlow)} · grown at 72 km/h: ${held(grown)}`,
  );
}

// 8f2. A sapling falls the way the car drives without slowing it, and stands again after a reset; a parked car lets it be.
{
  const runDown = (planted: boolean, speed: number) => {
    const stage = new Stage(STAGE_SKOGSBERG);
    withoutForest(stage);
    const p = stage.poseAt(START_S + 30);
    const barriers = new Barriers(stage);
    if (planted) barriers.plant([{ x: p.x, y: stage.heightAt(p.x, p.z), z: p.z, height: 1.5 }]);
    const [fx, fz] = [Math.sin(p.heading), Math.cos(p.heading)];
    const car = makeCar(stage, 'gravel');
    const back = speed ? 10 : 0;
    car.reset(p.x - fx * back, p.z - fz * back, p.heading, speed);
    run(car, 2, () => idle, () => barriers.update(car, DT));
    const down = barriers.flattened.get(0);
    const top = down && new Vector3(0, 1, 0).applyQuaternion(down.quat);
    const lies = !!down?.resting && top!.x * fx + top!.z * fz > 0.9;
    barriers.reset();
    return { lies, stands: !barriers.flattened.size, at: [car.pos.x, car.pos.z, car.speed, car.damage.front].join() };
  };
  const hit = runDown(true, 15);
  const free = runDown(false, 15);
  const parked = runDown(true, 0);
  check('stage: saplings fall without slowing the car', hit.lies && hit.stands && hit.at === free.at && !parked.lies, `${hit.lies ? 'lies' : 'stands'} after 54 km/h, the car ${hit.at === free.at ? 'the same' : 'slowed'}, ${parked.lies ? 'fell' : 'stands'} at a parked car`);
}

// 8c. The trees stay put: the car stops against the trunk and takes damage, even when the trunk hits
// between the collision points.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  const results = [0, 0.4, -0.7].map((offset) => {
    const t = stage.trunks[0]!;
    // Drive at the trunk from the road, offset sideways.
    const hit = stage.project(t.x, t.z);
    const p = stage.poseAt(hit.s);
    const heading = Math.atan2(t.x - p.x, t.z - p.z);
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const car = makeCar(stage, 'gravel');
    car.reset(t.x - fx * 8 - fz * offset, t.z - fz * 8 + fx * offset, heading, 15);
    run(car, 2, () => idle);
    const past = (car.pos.x - t.x) * fx + (car.pos.z - t.z) * fz;
    return { past, damage: car.damage.front };
  });
  const ok = results.every((x) => x.past < 0 && x.damage > 0.2);
  check('stage: trees do not give way', ok && stage.trunks.length > 1000, results.map((x) => `${x.past.toFixed(1)} m, front damage ${(x.damage * 100).toFixed(0)} %`).join(' · '));
}

// 8d. A rock beside the road: a wheel or the underbody that hits it stops the car hard and takes damage; the car
// doesn't climb over it. One flying over it passes.
{
  const hit = (offset: number, airborne = false) => {
    const world = new FlatWorld('gravel');
    world.trunks.push({ x: offset, z: 20, y: 0, r: 0.55, scale: 0, hidden: true, top: 0.5 });
    const car = makeCar(world, 'gravel');
    car.reset(0, airborne ? 16 : 0, 0, 15);
    if (airborne) car.pos.y += 1.5;
    let high = 0;
    run(car, 2, () => idle, () => (high = Math.max(high, car.pos.y)));
    const damage = Object.values(car.damage).reduce((a, b) => a + b, 0);
    return { past: car.pos.z - 20, speed: car.speed, damage, climb: high - car.params.cgHeight };
  };
  const results = [0, 0.75, -0.75].map((o) => hit(o));
  const over = hit(0, true);
  const ok = results.every((x) => x.past < 0 && x.speed < 5 && x.damage > 0.1 && x.climb < 0.3) && over.past > 0 && over.damage === 0;
  check('rock: stops the car, no climbing over it', ok, [...results, over].map((x) => `${x.past.toFixed(1)} m, ${x.speed.toFixed(1)} m/s, damage ${(x.damage * 100).toFixed(0)} %, rose ${x.climb.toFixed(2)} m`).join(' · '));
}

// 8e. Hand-drawn rocks and stumps (real/hazards.ts) stand where they are drawn, as big as hazardSize says, and collide.
{
  const p = new Stage(STAGE_SKOGSBERG).poseAt(300);
  const drawn: Hazard[] = [
    [p.x + 6, p.z, 0],
    [p.x - 6, p.z, 1],
    [p.x - 9, p.z, 2],
  ];
  const stage = new Stage({ ...STAGE_SKOGSBERG, hazards: drawn });
  const props = stage.props.filter((x) => x.kind === 'rock' || x.kind === 'stump' || x.drawn);
  const ok =
    props.length === 3 &&
    props.every((x, i) => x.kind === ['rock', 'stump', 'bale'][drawn[i]![2]] && x.x === drawn[i]![0]) &&
    props.slice(0, 2).every((x, i) => x.trunk?.top === hazardSize(drawn[i]!).top && stage.trunks.includes(x.trunk)) &&
    !props[2]!.trunk;
  check('rocks: drawn ones stand where drawn', ok, props.map((x) => (x.trunk ? `${x.kind} r ${x.trunk.r.toFixed(2)} m, ${x.trunk.top!.toFixed(2)} m tall` : `${x.kind}, pushed aside`)).join(' · '));
}

// 9. Stage: a simple driver drives the whole way without ending up in the ditch.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  const car = makeCar(stage, 'gravel');
  const p0 = stage.poseAt(START_S - 8);
  car.reset(p0.x, p0.z, p0.heading, 0);
  const finish = stage.finish;
  const timer = new StageTimer(START_S, finish);
  const recorder = new GhostRecorder();
  const caller = new NoteCaller(generateNotes(stage, START_S, finish));
  caller.seek(START_S - 8);
  const calls: [PaceNote, number][] = [];
  const checkpoints: [number, Vector3, Quaternion][] = [];
  let startT = NaN;
  let s = START_S - 8;
  let maxOver = 0;
  let time = NaN;
  run(car, 200, (_t, c) => {
    const hit = stage.project(c.pos.x, c.pos.z);
    if (!Number.isNaN(time)) return { ...idle, brake: 1 };
    s = hit.s;
    maxOver = Math.max(maxOver, hit.d - hit.width / 2);
    const look = stage.poseAt(s + 6 + c.speed * 0.6);
    const fwd = new Vector3(0, 0, 1).applyQuaternion(c.quat);
    const err = Math.atan2(look.x - c.pos.x, look.z - c.pos.z) - Math.atan2(fwd.x, fwd.z);
    const a = stage.poseAt(s + 10).heading;
    const b = stage.poseAt(s + 40).heading;
    const target = Math.max(9, 24 - Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * 18);
    return {
      ...idle,
      steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4)),
      throttle: c.forwardSpeed < target ? 1 : 0,
      brake: c.forwardSpeed > target + 2 ? 0.6 : 0,
    };
  }, (t) => {
    timer.update(stage.project(car.pos.x, car.pos.z).s, DT);
    for (const n of caller.update(stage.project(car.pos.x, car.pos.z).s, car.speed)) calls.push([n, stage.project(car.pos.x, car.pos.z).s]);
    if (Number.isNaN(startT) && timer.state === 'running') startT = t;
    if (timer.state === 'running') {
      recorder.record(timer.time, car.pos, car.quat);
      // Store the car's pose now and then, midway between two ghost frames, to compare with playback.
      if (Math.abs((timer.time % 7.025) - 7) < DT / 2) checkpoints.push([timer.time, car.pos.clone(), car.quat.clone()]);
    }
    if (Number.isNaN(time) && s >= finish) time = t;
  });
  check('stage: driver reaches the finish', time > 60 && time < 150, `${Number.isNaN(time) ? 'not reached' : time.toFixed(1) + ' s'}, got ${s.toFixed(0)} of ${finish.toFixed(0)} m`);
  check('stage: stays on the road', maxOver < 1, `at most ${maxOver.toFixed(2)} m past the edge`);
  const expected = time - startT;
  check('timing: start to finish', timer.state === 'finished' && Math.abs(timer.time - expected) < 0.05, `${timer.time.toFixed(2)} s (driver ${expected.toFixed(2)} s), state ${timer.state}`);
  const ghost = recorder.data();
  const gp = new Vector3();
  const gq = new Quaternion();
  let worstPos = 0;
  let worstAng = 0;
  for (const [t, p, q] of checkpoints) {
    sampleGhost(ghost, t, gp, gq);
    worstPos = Math.max(worstPos, gp.distanceTo(p));
    worstAng = Math.max(worstAng, gq.angleTo(q));
  }
  const ended = !sampleGhost(ghost, timer.time + 1, gp, gq);
  const kb = JSON.stringify(ghost).length / 1024;
  check('ghost: follows the car', checkpoints.length > 8 && worstPos < 0.25 && worstAng < 0.02 && ended, `${checkpoints.length} points, max ${(worstPos * 100).toFixed(1)} cm / ${((worstAng * 180) / Math.PI).toFixed(2)}°, ends after the finish ${ended}`);
  const inOrder = calls.every(([n], i) => n === caller.notes[i]);
  const early = Math.min(...calls.map(([n, at]) => n.s - at));
  check('pacenotes: called once, in order, before the corner', calls.length === caller.notes.length && inOrder && early > 20, `${calls.length}/${caller.notes.length} notes, at least ${early.toFixed(0)} m ahead`);
  check('ghost: save size', kb < 200, `${kb.toFixed(0)} kB for ${timer.time.toFixed(0)} s`);
  check('timing: splits', timer.splits.length === 2 && timer.splits[0]! < timer.splits[1]! && timer.splits[1]! < timer.time, timer.splits.map((x) => x.toFixed(1)).join(', '));
}

// 10. Timing: a teleport across the line doesn't count, and after the finish the clock stops.
{
  const timer = new StageTimer(20, 1000);
  timer.update(0, DT);
  timer.update(500, DT);
  const teleportIgnored = timer.state === 'ready';
  timer.reset();
  for (let s = 10; s <= 1010; s += 0.1) timer.update(s, DT);
  const frozen = timer.time;
  timer.update(1011, DT);
  check('timing: teleport and finish', teleportIgnored && timer.state === 'finished' && timer.time === frozen, `teleport ignored ${teleportIgnored}, ${timer.state} ${frozen.toFixed(2)} s`);
}

// 11. Pace notes from the geometry.
{
  const stage = new Stage(STAGE_SKOGSBERG);
  const notes = generateNotes(stage, START_S, stage.finish);
  const corners = notes.filter((n) => n.kind === 'corner');
  const sorted = notes.every((n, i) => i === 0 || notes[i - 1]!.s <= n.s);
  // The tight corner onto the asphalt (control points 285,334 → 309,368) turns right.
  const tight = corners.find((n) => n.grade! <= 2 && n.dir === -1 && n.s < 700);
  check('pacenotes: corners and order', sorted && corners.length >= 8 && !!tight, `${corners.length} corners, tight: ${tight?.label.sv ?? 'missing'}`);
  const surfaces = notes.filter((n) => n.kind === 'surface').map((n) => n.label.sv.split(' · ')[0]);
  // Where the stage turns at a junction, the turn says so, not the surface change after it.
  const turns = corners.filter((n) => n.speech.sv.includes('korsning, ')).map((n) => n.label.sv);
  check('pacenotes: surface changes at junctions and the finish', surfaces.join(', ') === 'asfalt, grus, lera, korsning grus' && notes[notes.length - 1]!.kind === 'finish', surfaces.join(', '));
  check('pacenotes: turns at junctions are called on their own', turns.join(', ') === '» korsning H1, korsning V2, » korsning V3', turns.join(', '));
  const english = notes.map((n) => n.speech.en).join(' | ');
  check('pacenotes: English when no Swedish voice is available', notes.every((n) => n.speech.sv && n.speech.en && !/undefined/.test(n.speech.sv + n.speech.en)) && /junction, right one/.test(english), notes[0]!.speech.en);
  const caller = new NoteCaller(notes);
  caller.seek(1000);
  const firstAfter = caller.update(1000, 50)[0];
  check('pacenotes: skips ahead on teleport', !!firstAfter && firstAfter.s > 1000, `first ${firstAfter?.s.toFixed(0)} m`);
  // A tight corner is called five seconds ahead, and the note before it comes along so the order holds.
  const note = (kind: PaceNote['kind'], at: number, grade?: number): PaceNote => ({ kind, s: at, end: at, speech: { sv: '', en: '' }, label: { sv: '', en: '' }, grade });
  const early = new NoteCaller([note('crest', 280), note('corner', 300, 2), note('corner', 400, 4)]).update(110, 40);
  check('pacenotes: tight corners are called early', early.map((n) => n.s).join() === '280,300', `at 110 m at 40 m/s: ${early.map((n) => n.s).join(', ')}`);
  const corner = { ...note('corner', 300, 3), radius: 40, speech: { sv: 'höger tre', en: 'right three' } };
  const adaptive = new NoteCaller([corner], () => 0.5);
  const firstCall = adaptive.update(100, 35);
  check('pacenotes: advance with speed and braking distance', firstCall.length === 1 &&
    new NoteCaller([corner], () => 1).update(100, 35).length === 0 &&
    new NoteCaller([corner], () => 0.5).update(100, 20).length === 0, '200 m to a 40 m bend');
  check('pacenotes: spoken approach distance is local to the call', firstCall[0]?.speech.sv === 'Om 200 meter. Höger tre' &&
    firstCall[0].speech.en === 'In 200 metres. Right three' && corner.speech.sv === 'höger tre' && adaptive.update(130, 35).length === 0, 'sv/en');
  const sequence = new NoteCaller([note('corner', 180, 7), { ...corner, linked: true }], () => 0.5);
  const called = sequence.update(60, 35);
  check('pacenotes: distance refers to the first feature', called.length === 2 && called[0]?.speech.sv.startsWith('Om 120 meter.') &&
    called[1]?.s === 300 && called[1].speech.sv === 'höger tre', 'linked approach');
  // At 108 km/h the junction needs 71 m of braking. The last word has to
  // arrive before that, even with a distance, a crest and a placement call.
  const approach = { ...note('corner', 260, 7), speech: { sv: 'lätt vänster', en: 'slight left' } };
  const crest = { ...note('crest', 280), speech: { sv: 'krön, håll höger', en: 'crest, keep right' }, linked: true };
  const junction = { ...note('corner', 300, 1), radius: 12, linked: true,
    speech: { sv: 'in i korsning, höger ett', en: 'into junction, right one' } };
  const chain = new NoteCaller([approach, crest, junction], () => 0.7);
  const start = Array.from({ length: 301 }, (_, s) => s).find(s => chain.update(s, 30).length === 3)!;
  const margin = (300 - start - 71) / 30 - 5;
  check('pacenotes: reaction time after a long linked call', start > 0 && margin >= 1.5 &&
    new NoteCaller([junction], () => 0.7).update(start, 30).length === 0 &&
    chain.update(200, 30).length === 0, `five seconds of speech, ${margin.toFixed(2)} s to react`);
  const fastChain = new NoteCaller([approach, crest, junction], () => 0.7);
  check('pacenotes: linked braking point beyond the usual search distance',
    !fastChain.update(-150, 40).length && fastChain.update(-90, 40).length === 3, '390 m to junction');
  check('pacenotes: queued speech advances the next call',
    new NoteCaller([corner], () => 1).update(100, 35, 1).length === 1, 'one second still playing');
  const pending = new NoteCaller([note('crest', 135), corner], () => 0.5);
  pending.update(30, 35);
  check('pacenotes: no separate distance while a crest is ahead', pending.update(100, 35)[0]?.speech.sv === 'höger tre', 'crest before corner');
}

{
  const stage = { ...STAGE_SKOGSBERG, version: '2.3.1', recordsSince: '2.2.0' };
  const cases: [string | undefined, boolean][] = [[undefined, false], ['1.9.0', false], ['2.1.5', false], ['2.2.0', true], ['2.3.0', true], ['2.3.1', true], ['3.0.0', false]];
  const wrong = cases.filter(([v, want]) => recordValid(v, stage) !== want);
  check('records: stage version', wrong.length === 0, wrong.length ? `wrong for ${wrong.map(([v]) => v).join(', ')}` : `${cases.length} cases`);
}

// The crowds: one at the crest, which cheers loudest in the middle of it; the others off the road, apart from each other and none on a loop.
{
  const byName = (n: string) => new Stage(STAGES.find((d) => d.name === n)!);
  const [crest, plain] = [byName('Stor-Jangen'), byName('Åsterud')];
  const at = crest.landmarks.find((lm) => lm.kind === 'crest')!.from + 10;
  // Its place is the top of the road, whichever way it is driven.
  for (const name of ['Stor-Jangen', 'Stor-Jangen baklänges']) {
    const stage = byName(name);
    const top = Math.round(stage.landmarks.find((lm) => lm.kind === 'crest')!.from);
    const highest = Math.max(...stage.ys.slice(top - 40, top + 41));
    check(`${name}: the crest is the top of the road`, highest - stage.ys[top]! < 0.05, `${(highest - stage.ys[top]!).toFixed(3)} m under it`);
  }
  const spots = crowdSpots(crest);
  const levels = [at, at - 60, at + 200].map((s) => crowdNear(spots, s).loud);
  check('crowd: cheers near the crest', levels.join() === '1,0.5,0', levels.join(' · '));
  const others = crowdSpots(plain);
  const kinds = others.map((o) => o.kind);
  const apart = others.every((a) => others.every((b) => a === b || a.to < b.from || b.to < a.from));
  const corners = others.filter((o) => o.kind === 'corner');
  // The nearest corner ahead of a corner crowd turns towards it: they stand on the inside.
  const notes = generateNotes(plain, START_S, plain.finish).filter((n) => n.kind === 'corner');
  const inside = corners.every((o) => notes.find((n) => n.s > o.to)!.dir === o.sides[0]);
  check('crowd: at the start, the finish and inside corners', kinds.includes('start') && kinds.includes('finish') && corners.length > 0 && inside && apart, kinds.join(', '));
  const loop = crowdSpots(new Stage(TEST_TRACK));
  check('crowd: none on the test track', loop.length === 0, `${loop.length}`);
}

// A corner that tightens is called by its entry grade, but keeps the tightest grade for when it is called; bridges are called.
{
  const notesOn = (n: string) => {
    const stage = new Stage(STAGES.find((d) => d.name === n)!);
    return generateNotes(stage, START_S, stage.finish);
  };
  // Placement is relative to the approach. A bend under the car takes
  // priority over the setup for a later bend. Sighted crests stay short.
  const callLine = (speed: number, blind: boolean, turn: number, start: number, width = 6, topAt = 100) => {
    const road = {
      finish: 200,
      xs: Float64Array.from({ length: 201 }, (_, i) => turn * Math.max(0, i - start) ** 2 / 160),
      zs: Float64Array.from({ length: 201 }, (_, i) => i),
      ys: Float64Array.from({ length: 201 }, (_, i) => {
        if (!blind) return 0;
        const climb = topAt > 100 ? 0.10 * Math.min(i - 100, topAt - 100) : 0;
        return climb - 0.07 * Math.max(0, i - 100);
      }),
      widths: new Float64Array(201).fill(width),
    };
    const summit: PaceNote = {
      kind: 'crest', s: 95, end: 105, takeoff: { at: 100, speed2: 900 },
      speech: { sv: 'krön, femtio', en: 'crest, fifty' }, label: { sv: 'krön · 50', en: 'crest · 50' },
    };
    const caller = new NoteCaller([summit], undefined, road);
    const [called] = caller.update(50, speed);
    if (!called || caller.active(55)[0] !== called) throw new Error('Placement differs between voice and HUD');
    return called;
  };
  const landing = callLine(35, true, 1, 100);
  check('pacenotes: position for the landing before reading the distance',
    landing.speech.sv === 'hopp, håll vänster, femtio' && landing.label.en === 'jump · keep left · 50' &&
    callLine(35, true, -1, 100).speech.en === 'jump, keep right, fifty', landing.speech.sv);
  // At 35 m/s the car lands at 118 m. The bend starts 3 m later and
  // moves the road just 0.31 m sideways in the first 10 m after landing.
  check('pacenotes: follow a bend starting just after touchdown in either direction',
    callLine(35, true, 1, 121).speech.sv === 'hopp, håll vänster, femtio' &&
    callLine(35, true, -1, 121).label.en === 'jump · keep right · 50', 'after touchdown');
  const jumpCall = (name: string, from: number, kmh: number) => {
    const road = new Stage(STAGES.find((d) => d.name === name)!);
    const run = new NoteCaller(generateNotes(road, START_S, road.finish, true), () => 0.66, road);
    run.seek(START_S + from);
    return run.update(START_S + from, kmh / 3.6).find(n => n.kind === 'jump')?.speech.sv;
  };
  const trollberget = jumpCall('Trollberget baklänges', 590, 105);
  const grinsbolJump = jumpCall('Grinsbol', 2055, 130);
  check('pacenotes: follow the right at Trollberget and stay central on narrow Grinsbol',
    trollberget === 'hopp, håll höger' && grinsbolJump === 'hopp, håll mitten', `${trollberget}, ${grinsbolJump}`);
  check('pacenotes: prepare for a later left bend on the right, stay central on narrow roads',
    callLine(35, true, 1, 130).label.sv === 'hopp · håll höger · 50' &&
    callLine(35, true, 1, 130, 3.5).label.sv === 'hopp · håll mitten · 50', 'after landing');
  check('pacenotes: only a blind crest needs placement',
    callLine(20, false, 1, 100).speech.sv === 'krön, femtio' &&
    callLine(20, true, 1, 100).speech.sv === 'krön, håll vänster, femtio' &&
    callLine(20, true, 0, 100).speech.sv === 'krön, håll mitten, femtio', 'sight line');
  check('pacenotes: follow a bend over a rising crest, set up outside only for a later bend',
    callLine(20, true, 1, 125, 6, 145).label.en === 'crest · keep left · 50' &&
    callLine(20, true, -1, 125, 6, 145).label.en === 'crest · keep right · 50' &&
    callLine(20, true, 1, 125).label.en === 'crest · keep right · 50', 'summit position');
  const lindas = new Stage(STAGES.find((d) => d.name === 'Lindås')!);
  const caller = new NoteCaller(generateNotes(lindas, START_S, lindas.finish, true), undefined, lindas);
  caller.seek(1150);
  const overCrest = caller.update(1165, 22).map(n => n.speech.sv).join(', ');
  check('pacenotes: Lindås turns left before the summit', overCrest === 'krön, håll vänster, lätt vänster', overCrest);
  // Åsjön: the first crest and the stronger lip 32 m later share one call.
  const asjon = new Stage(STAGE_ASJON);
  const closures = asjon.barriers.filter((b) => Math.abs(b.s - 5057) < 5);
  check('Åsjön: one barrier without bales after the last jump',
    closures.length === 1 && !asjon.props.some((p) => p.kind === 'bale' && Math.hypot(p.x - closures[0]!.x, p.z - closures[0]!.z) < 9),
    '5057 m');
  const live = generateNotes(asjon, START_S, asjon.finish, true);
  const run = new NoteCaller(live, () => 0.66);
  run.seek(1350);
  const slow = run.update(1410, 100 / 3.6);
  run.seek(1350);
  run.update(1362, 100.4 / 3.6);
  run.update(1385, 108.1 / 3.6);
  const fast = run.update(1393, 111 / 3.6);
  check('pacenotes: accelerate into the Åsjön jump, preserve distance and translation',
    slow.length === 1 && slow[0]?.kind === 'crest' && fast.length === 1 && fast[0]?.kind === 'jump' &&
    fast[0].speech.sv === 'hopp, trehundra' && fast[0].label.en === 'jump · 300',
    slow[0]?.speech.sv + ' / ' + fast[0]?.speech.sv);
  check('pacenotes: one call, HUD keeps the decision even after braking',
    run.update(1430, 20).length === 0 && run.active(1430)[0] === fast[0] && run.update(1480, 35).length === 0, 'Åsjön');
  run.seek(1350);
  run.update(1360, 140 / 3.6);
  const braking = run.update(1385, 122 / 3.6);
  check('pacenotes: braking before the crest changes the forecast after restart',
    braking[0]?.kind === 'crest' && run.active(1385)[0]?.label.sv === 'krön · 300', braking[0]?.speech.sv ?? 'missing');
  const ripple = live.find(n => n.jumpOnly && n.s === 3899)!;
  const optional = new NoteCaller([ripple]);
  check('pacenotes: a minor ripple stays silent on the road and HUD at low speed',
    !optional.update(3860, 25).length && !optional.active(3860).length, 'Åsjön');
  optional.seek(3800);
  check('pacenotes: the same ripple is announced at launch speed',
    optional.update(3800, 46)[0]?.kind === 'jump', 'Åsjön');
  const larssater = notesOn('Larssäter');
  const approachBend = new NoteCaller(larssater, () => 0.85);
  approachBend.seek(1900);
  check('pacenotes: a bend tightening beyond the lip does not suppress the jump',
    approachBend.update(1940, 100 / 3.6).some(n => n.kind === 'jump'), 'Larssäter');
  const hosjo = notesOn('Hösjöälven').find(n => n.kind === 'jump')!;
  const jumpCaller = new NoteCaller([hosjo]);
  const low = jumpCaller.update(hosjo.s - 50, 20);
  jumpCaller.seek(hosjo.s - 100);
  check('pacenotes: a reference jump can become a crest, then a jump again',
    low[0]?.kind === 'crest' && jumpCaller.update(hosjo.s - 80, 35)[0]?.kind === 'jump' && hosjo.kind === 'jump', 'Hösjöälven');
  // The ripples before the Hösjöälven jump should not drown out the takeoff or the bridge.
  const approachNotes = notesOn('Hösjöälven').filter((n) => n.s > 3050 && n.s < 3520);
  const vertical = approachNotes.filter((n) => n.kind === 'crest' || n.kind === 'jump' || n.kind === 'bridge');
  const jump = vertical[0];
  check('pacenotes: Hösjöälven jump then bridge without extra crests',
    vertical.length === 2 && jump?.kind === 'jump' && Math.abs(jump.s - 3347) < 10 &&
    jump.speech.sv.startsWith('hopp') && jump.label.en.startsWith('jump') && vertical[1]?.kind === 'bridge',
    vertical.map((n) => n.speech.sv).join(', '));
  const nas = notesOn('Näs');
  const warnings = nas.filter((n) => n.kind === 'warning');
  const approach = new NoteCaller(nas);
  approach.seek(950);
  const bend = approach.update(970, 15);
  check('pacenotes: timber on the correct side once per landing', warnings.length === 3 && warnings.every((n, i) =>
    n.speech.sv.startsWith('Varning, hinder till ' + (i < 2 ? 'vänster' : 'höger')) && n.speech.en.includes(i < 2 ? 'left' : 'right')),
    warnings.map((n) => n.speech.sv).join(', '));
  check('pacenotes: timber warning with the bend, preserving the next turn', bend[0]?.dir === -1 && bend[1] === warnings[0] &&
    bend[2]?.speech.sv.startsWith('in i vänster') && !approach.update(1000, 15).length, bend.map((n) => n.speech.sv).join(', '));
  approach.seek(1042);
  check('pacenotes: start in the bend before the first stack', approach.update(1042, 0)[0] === warnings[0], 'warning after teleport');
  const tightens = notesOn('Grinsbol').filter((n) => / nyper till /.test(n.speech.sv));
  const consistent = tightens.every((n) => Number(new RegExp(`^(?:» )?(?:korsning )?[VH](\\d)›${n.grade}`).exec(n.label.sv)?.[1]) > n.grade! && / tightens into /.test(n.speech.en));
  const bridges = notesOn('Larssäter').filter((n) => n.kind === 'bridge');
  check('pacenotes: tightens and bridges', tightens.length > 0 && consistent && bridges.length === 1 && bridges[0]!.speech.en.startsWith('over bridge'), `${tightens.map((n) => n.label.sv).join(', ')} · ${bridges.map((n) => n.speech.sv).join(', ')}`);
  // A corner straight after a corner comes "into" it and is called in the same breath, also when it alone is not due yet.
  const into = notesOn('Grinsbol').findIndex((n) => n.linked && n.speech.sv.startsWith('in i '));
  const linked = notesOn('Grinsbol');
  const pair = new NoteCaller(linked);
  pair.seek(linked[into - 1]!.s - 200);
  const called = pair.update(linked[into - 1]!.s - 39, 10);
  check('pacenotes: into', into > 0 && linked[into - 1]!.kind === 'corner' && linked[into]!.speech.sv.startsWith('in i ') && called.includes(linked[into]!) && called.includes(linked[into - 1]!), `${linked[into - 1]?.speech.sv}, ${linked[into]?.speech.sv} · called ${called.length} at once`);
  // Lindås backwards at 2662 m: right 26° and left 63° within 65 m are one call; Valsfäboda's 100° junction turn stays a corner.
  const chicane = notesOn('Lindås baklänges').find((n) => n.s === 2662);
  const chicanes = notesOn('Valsfäboda').filter((n) => /chikan/.test(n.speech.sv));
  check('pacenotes: chicane', chicane?.speech.sv === 'korsning, chikan höger' && chicane.speech.en === 'junction, chicane right' && chicane.grade === 1 && chicane.end === 2727 && chicanes.length === 0, `${chicane?.speech.sv} · ${chicane?.label.sv}`);
  // Over a crest: the short right bend just past Grinsbol's crest at 656 m (radius 130–200 m, 17°) is called, with the crest.
  const crestNotes = notesOn('Grinsbol');
  const crestAt = crestNotes.findIndex((n) => n.kind === 'crest' && Math.abs(n.s + 5 - 656) < 3);
  const over = crestNotes[crestAt + 1];
  const overCaller = new NoteCaller(crestNotes);
  overCaller.seek(crestNotes[crestAt]!.s - 200);
  const overCalled = overCaller.update(crestNotes[crestAt]!.s - 39, 10);
  check('pacenotes: a bend just over a crest is called with it', crestAt >= 0 && over?.kind === 'corner' && over.dir === -1 && !!over.linked && overCalled.includes(over), `${crestNotes[crestAt]?.speech.sv}, ${over?.speech.sv} · called ${overCalled.length} at once`);
  // A slight bend with a short part tighter than a corner's radius is still called: Vikmanstorp's 21° right bend after its crest at 2688 m.
  const hidden = notesOn('Vikmanstorp').find((n) => n.kind === 'corner' && n.s <= 2688 + 80 && n.end >= 2688);
  check('pacenotes: a slight bend with a short tight part is called', hidden?.dir === -1, hidden ? `${hidden.speech.sv} at ${hidden.s}–${hidden.end} m` : 'missing');
}

// Real forest: the same spot in the world gets the same density, tree height and species shares driven forwards, backwards and as part of the whole stage.
{
  const byName = (n: string) => new Stage([...STAGES, ...FULL_STAGES].find((d) => d.name === n)!);
  const fwd = byName('Trollberget');
  const others = [byName('Trollberget baklänges'), byName('Åsjön–Trollberget')];
  // The reversed stage shares the part's origin; the stitched one starts at the first part's start, and both end on the same point.
  const [end, last] = [others[1]!.def.points[others[1]!.def.points.length - 1]!, fwd.def.points[fwd.def.points.length - 1]!];
  const shift = [{ x: 0, z: 0 }, { x: end.x - last.x, z: end.z - last.z }];
  const diffs = others.map(() => [] as number[]);
  const heightDiffs = others.map(() => [] as number[]);
  const speciesDiffs = others.map(() => [] as number[]);
  for (let s = 200; s < fwd.length - 200; s += 37) {
    const p = fwd.poseAt(s);
    for (const off of [-120, -40, 25, 90]) {
      const x = p.x + Math.cos(p.heading) * off;
      const z = p.z - Math.sin(p.heading) * off;
      const a = fwd.forestAt(x, z, s, Math.abs(off));
      const h = fwd.treeHeightAt(x, z, s)!;
      const b = fwd.broadleafAt(x, z, s)!;
      const pine = fwd.pineAt(x, z, s)!;
      others.forEach((o, k) => {
        const [ox, oz] = [x + shift[k]!.x, z + shift[k]!.z];
        const os = o.project(ox, oz).s;
        diffs[k]!.push(Math.abs(o.forestAt(ox, oz, os, Math.abs(off)) - a));
        heightDiffs[k]!.push(Math.abs(o.treeHeightAt(ox, oz, os)! - h));
        speciesDiffs[k]!.push(Math.abs(o.broadleafAt(ox, oz, os)! - b) + Math.abs(o.pineAt(ox, oz, os)! - pine));
      });
    }
  }
  const mean = diffs.map((d) => d.reduce((u, v) => u + v, 0) / d.length);
  const heightMean = heightDiffs.map((d) => d.reduce((u, v) => u + v, 0) / d.length);
  const speciesMean = speciesDiffs.map((d) => d.reduce((u, v) => u + v, 0) / d.length);
  check(
    'real forest follows the stage when reversed and stitched',
    !!fwd.def.forest && mean.every((m) => m < 0.08) && heightMean.every((m) => m < 1.5) && speciesMean.every((m) => m < 0.16),
    `density ${mean.map((m) => m.toFixed(3)).join(' · ')}, height ${heightMean.map((m) => m.toFixed(2)).join(' · ')} m, species ${speciesMean.map((m) => m.toFixed(3)).join(' · ')}`,
  );
}

// 14. Tyre advice: gravel tyres on the gravel stages, studded tyres on snow and tarmac tyres where it's mostly asphalt. In
// thaw the friction tyre beats the studs on snow, and gravel stages keep their gravel tyres.
{
  const advice = STAGES.map((d) => `${d.name}: ${bestTyre(d)}`);
  const ok = STAGES.every((d) => bestTyre(d) === (d.winter ? 'studded' : (surfaceShares(d).asphalt ?? 0) > 0.7 ? 'tarmac' : 'gravel'));
  check('tyre advice per stage', ok, advice.join(', '));
  const thaw = STAGES.every((d) => bestTyre(d, 'thaw') === (d.winter ? 'snow' : bestTyre(d)));
  check('tyre advice in thaw', thaw && bestTyre(STAGE_ASJON) === 'studded' && bestTyre(STAGE_ASJON, 'thaw') === 'snow', `${STAGE_ASJON.name}: ${bestTyre(STAGE_ASJON)} clear, ${bestTyre(STAGE_ASJON, 'thaw')} thaw`);
}

// Packed snow changes grip only for winter tyres on the packed road. A shallow graze
// should leave the car in control, without kicking it across the narrow lane.
{
  const trial = new Stage(STAGE_NAS);
  const original = new FlatWorld('snow');
  for (const tyre of ['studded', 'snow', 'gravel', 'tarmac'] as const) {
    const car = makeCar(trial, tyre);
    const base = makeCar(original, tyre);
    const ratio = car.surfaceGrip('snow') / base.surfaceGrip('snow');
    const winter = tyre === 'studded' || tyre === 'snow';
    check(`Näs grip: ${tyre}`, (winter ? ratio > 1.15 && ratio < 1.35 : ratio === 1) &&
      car.surfaceGrip('snowbank') === base.surfaceGrip('snowbank'), String(ratio));
  }
  const warnings = generateNotes(trial, START_S, trial.finish).filter(n => n.kind === 'warning');
  check('Näs keeps the timber landings', trial.timberStacks.length === 12 && warnings.length === 3,
    `${trial.timberStacks.length} stacks, ${warnings.length} warnings`);
  const sora = (world: World) => {
    const c = new Car(CARS.find(m => m.body === 'soraRally')!.make(), world);
    c.params.tyre = 'studded';
    c.assists.steerAssist = 0;
    c.assists.tc = false;
    return c;
  };
  const pose = trial.poseAt(435);
  const pull = sora(trial);
  pull.reset(pose.x, pose.z, pose.heading, 25);
  run(pull, 0.15, () => ({ ...idle, keySteer: true, handbrake: 1 }));
  const tap = pull.appliedHandbrake;
  run(pull, 0.4, () => ({ ...idle, keySteer: true, handbrake: 1 }));
  const held = pull.appliedHandbrake;
  pull.reset(pose.x, pose.z, pose.heading, 25);
  pull.step(DT, { ...idle, handbrake: 1 });
  check('Packed snow softens a keyboard tap and preserves a held or analogue handbrake',
    tap === 0.4 && held === 1 && pull.appliedHandbrake === 1, `${tap} / ${held} / ${pull.appliedHandbrake}`);
  const braking = sora(trial);
  const straight = pose;
  braking.reset(straight.x, straight.z, straight.heading, 140 / 3.6);
  let distance = Infinity;
  run(braking, 3, () => ({ ...idle, brake: 1 }), () => {
    if (braking.forwardSpeed <= 80 / 3.6 && distance === Infinity)
      distance = Math.hypot(braking.pos.x - straight.x, braking.pos.z - straight.z);
  });
  check('Näs braking from 140 to 80 km/h', distance > 53 && distance < 60, `${distance.toFixed(1)} m`);
  // Drive parallel to a straight bank so the depth, not the bend, sets the drag.
  const exitSpeed = (depth: number) => {
    const lane = new FlatWorld('snow');
    Object.assign(lane, { packedSnow: true });
    lane.bankWall = (x, _z, normal) => {
      normal.set(-1, 0, 0);
      return Math.max(0, x - 2.4);
    };
    const c = sora(lane);
    c.reset(2.7 - c.params.trackFront / 2 + depth, 0, 0, 120 / 3.6);
    run(c, 1, () => idle);
    return c.speed * 3.6;
  };
  const skim = exitSpeed(0.2);
  const middle = exitSpeed(0.45);
  const deep = exitSpeed(0.8);
  const core = exitSpeed(1);
  check('Näs powder skims, deep snow still slows',
    skim > 111 && skim < 115 && middle > 98 && middle < 103 && deep > 73 && deep < 80 && core > 66 && core < 70,
    `${skim} / ${middle} / ${deep} / ${core} km/h`);
  const widths = trial.widths.slice(START_S, trial.finish).sort();
  const median = widths[Math.floor(widths.length / 2)]!;
  check('Näs ploughed width on the 5 m platform', Math.abs(median - 4.75) < 0.05, String(median));
  const car = makeCar(trial, 'studded');
  const p = pose;
  car.reset(p.x, p.z, p.heading + 0.06, 22);
  let touched = false;
  let crossed = false;
  run(car, 2, () => idle, () => {
    const h = trial.project(car.pos.x, car.pos.z);
    if (car.wheels.some(w => w.plough > 0)) touched = true;
    if (touched && h.side < 0 && h.d > 1) crossed = true;
  });
  check('Näs graze stays on the same side', touched && !crossed && car.speed > 10, `contact ${touched}, crossed ${crossed}, speed ${car.speed}`);
}

// 15. Snowbanks: a ploughed bank lets a car in easily, but the further in it gets the more it ploughs. A graze slides along it and
// nothing rolls; a hit at 11° is slowed and one that hits it hard goes through into the deep snow and is slowed hard, as does
// one straight in at 50 km/h. A tail sliding out into it meets the hard outer half like a fence: back onto the road, dented.
// The bank only holds: a car standing with its nose deep in it is not pushed back out onto the road.
{
  const stage = new Stage(STAGE_ASJON);
  withoutForest(stage); // the banks only: the forest stands 3 m beyond the road edge, in the deep snow
  const hit = (v0: number, angle: number) => {
    const car = makeCar(stage, 'snow');
    const p = stage.poseAt(START_S + 30);
    // `angle` out towards the left road edge from the middle of the road.
    car.reset(p.x, p.z, p.heading + angle, v0);
    let rolled = false;
    run(car, 2, () => idle, () => {
      if (new Vector3(0, 1, 0).applyQuaternion(car.quat).y < 0.3) rolled = true;
    });
    const dmg = Object.values(car.damage).reduce((a, b) => a + b, 0);
    const at = stage.project(car.pos.x, car.pos.z);
    return { v0, out: car.speed, dmg, rolled, off: at.d - at.width / 2 };
  };
  const results = [hit(15, 0.2), hit(25, 0.1)];
  const hard = hit(30, 0.6);
  const straight = hit(14, Math.PI / 2);
  // At 25 m/s along the road near its left edge, drifting 8 m/s towards the bank with the tail swinging out.
  const tail = (() => {
    const car = makeCar(stage, 'snow');
    const p = stage.poseAt(START_S + 30);
    const lx = Math.cos(p.heading);
    const lz = -Math.sin(p.heading);
    const o = stage.project(p.x, p.z).width / 2 - 1.3;
    car.reset(p.x + lx * o, p.z + lz * o, p.heading - 0.4, 25);
    car.vel.set(Math.sin(p.heading) * 25 + lx * 8, car.vel.y, Math.cos(p.heading) * 25 + lz * 8);
    car.angVel.set(0, -1.5, 0);
    // On a narrow road the car can reach the opposite bank within two
    // seconds. Check the return from the first impact before that happens.
    let entered = false, returned = false;
    run(car, 2, () => idle, () => {
      const h = stage.project(car.pos.x, car.pos.z);
      if (h.side === 1 && h.d > h.width / 2) entered = true;
      if (entered && h.d < h.width / 2 - 1) returned = true;
    });
    const at = stage.project(car.pos.x, car.pos.z);
    return { returned, v0: 25, out: car.speed, dmg: Object.values(car.damage).reduce((a, b) => a + b, 0), rolled: false, off: at.d - at.width / 2 };
  })();
  // Standing still facing out from the road, front wheels in the hard half, in neutral.
  const parked = (() => {
    const car = makeCar(stage, 'snow');
    const p = stage.poseAt(START_S + 30);
    const o = stage.project(p.x, p.z).width / 2 + 1.5;
    car.reset(p.x + Math.cos(p.heading) * o, p.z - Math.sin(p.heading) * o, p.heading + Math.PI / 2, 0);
    // After it has dropped onto the ground from the reset: the fastest it rolls along it.
    let fastest = 0;
    run(car, 3, () => idle, (t) => {
      if (t > 1) fastest = Math.max(fastest, Math.hypot(car.vel.x, car.vel.z));
    });
    return fastest;
  })();
  const ok =
    results.every((r) => !r.rolled && r.off < 1) &&
    results[0]!.out < results[0]!.v0 * 0.9 && // a hit at 11° is slowed
    results[1]!.out > results[1]!.v0 * 0.8 && // a graze slides along it, like along a fence

    results.every((r) => r.dmg < 0.25) &&
    hard.off > 3 &&
    hard.out < hard.v0 * 0.6 &&
    straight.off > 3 &&
    tail.returned &&
    tail.dmg > 0.03 &&
    tail.dmg < 0.25 &&
    parked < 0.5;
  check(
    'snowbanks slow a car that ploughs into them',
    ok,
    [...results, hard, straight, tail].map((r) => `${r.v0} m/s → ${r.out.toFixed(1)} m/s after 2 s, damage ${(r.dmg * 100).toFixed(0)} %, ${r.off.toFixed(1)} m off${r.rolled ? ', ROLLED' : ''}`).join(' · ') + `, parked in it rolls back at most ${parked.toFixed(2)} m/s`,
  );
}

// 15a. The corridor's edge is a wall: a car driving straight out from the road at full throttle stops there instead of
// cutting across country, both into the forest and out over open land (fields, farms, bogs), where the wall is not seen.
{
  type Land = 'forest' | 'open';
  // A spot well into a stage with that land on one side, with the corridor's edge further than 75 m from any other part.
  const find = (land: Land) => {
    for (const def of STAGES.filter((d) => !d.winter)) {
      const stage = new Stage(def);
      for (let s = 300; s < stage.length - 300; s += 25) {
        for (const side of [1, -1]) {
          const p = stage.poseAt(s);
          const out = (d: number) => ({ x: p.x + Math.cos(p.heading) * d * side, z: p.z - Math.sin(p.heading) * d * side });
          const far = out(CORRIDOR_WALL + 40);
          if (stage.project(far.x, far.z).d < CORRIDOR_WALL + 30) continue;
          const area = stage.areaAt(s, side);
          const ok = land === 'forest' ? stage.wooded(s, side, CORRIDOR_WALL) : !!area && area.lm.kind !== 'lake' && area.t > 0.99;
          if (ok) return { stage, s, out, heading: p.heading + (side * Math.PI) / 2 };
        }
      }
    }
    return null;
  };
  const drive = (land: Land, wall = true) => {
    const spot = find(land);
    if (!spot) return null;
    const { stage, s, out, heading } = spot;
    // Without the trees and props that collide, so only the wall can stop the car.
    stage.trunks.length = 0;
    stage.boxes.length = 0;
    const start = out(15);
    const car = makeCar(stage, 'gravel');
    if (!wall) car.world = Object.assign(Object.create(stage) as Stage, { corridorWall: () => 0 });
    car.reset(start.x, start.z, heading, 25);
    run(car, 6, () => ({ ...idle, throttle: 1 }));
    return { land, wall, where: `${stage.def.name} ${s} m`, d: stage.project(car.pos.x, car.pos.z).d };
  };
  const hits = [drive('forest'), drive('open')];
  // The same runs without the wall, so it is the wall and not the terrain that stops the car.
  const free = [drive('forest', false), drive('open', false)];
  check(
    'the corridor wall stops a car cutting across country',
    hits.every((h) => h && h.d < CORRIDOR_WALL + 1) && free.every((h) => h && h.d > CORRIDOR_WALL + 20),
    [...hits, ...free].map((h) => (h ? `${h.land}${h.wall ? '' : ' without the wall'} (${h.where}): ${h.d.toFixed(1)} m from the road` : 'no spot')).join(' · '),
  );
}

// 16. Headlights: a light nudge from the front damages the lamp slightly, a hard hit on the left corner
// breaks the left one but not the right.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  const nose = new Vector3(0.6, 0, car.params.body.halfZ);
  car.registerDamage(nose, car.params.mass * 14 * 0.03, 'object');
  const light = [...car.lamps];
  car.registerDamage(nose, car.params.mass * 14 * 0.2, 'object');
  const ok = light[0]! > 0 && light[0]! < LAMP_BROKEN && car.lamps[0]! >= LAMP_BROKEN && car.lamps[1]! < LAMP_BROKEN;
  check('headlights break', ok, `nudge ${light.map((l) => l.toFixed(2)).join('/')}, hit ${car.lamps.map((l) => l.toFixed(2)).join('/')}`);
  car.reset(0, 0, 0, 0);
  check('headlights are repaired on restart', car.lamps.every((l) => l === 0), car.lamps.join('/'));
}

// 16-engine. The front crumples before the engine is reached: bumps that add up to half the front leave the power
// whole, a crushed front takes all 40 % of it.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  const nose = new Vector3(0.3, 0, car.params.body.halfZ);
  for (let i = 0; i < 4; i++) car.registerDamage(nose, car.params.mass * 14 * 0.1, 'object');
  const bumped = car.drivetrain.powerFactor;
  car.registerDamage(nose, car.params.mass * 14 * 0.3, 'object');
  const hit = car.drivetrain.powerFactor;
  car.registerDamage(nose, car.params.mass * 14, 'object');
  check('engine: the front crumples first', bumped === 1 && Math.abs(hit - 0.84) < 1e-9 && Math.abs(car.drivetrain.powerFactor - 0.6) < 1e-9, `${bumped} → ${hit.toFixed(2)} → ${car.drivetrain.powerFactor.toFixed(2)}`);
}

// 16-glass. Windows: a bump leaves them whole, a 20 m/s wall hit cracks the screen and breaks it, a hard side hit
// breaks that side window only, and a restart repairs them.
{
  const car = makeCar(new FlatWorld('gravel'), 'gravel');
  const m = car.params.mass;
  const b = car.params.body;
  car.registerDamage(new Vector3(0.6, 0, b.halfZ), m * 0.8, 'object');
  car.registerDamage(new Vector3(0.9, 0.5, 0), m * 5, 'ground');
  check('glass: bumps and ground hits leave it whole', car.glass.every((g) => g === 0), car.glass.join('/'));
  for (let i = 0; i < 2; i++) car.registerDamage(new Vector3(0.3, 0.2, b.halfZ), m * 3, 'object');
  const nose = car.glass[0]!;
  for (let i = 0; i < 2; i++) car.registerDamage(new Vector3(0.3, 0.2, b.halfZ), m * 3, 'object');
  check('glass: the screen cracks, then breaks', nose > 0 && nose < GLASS_BROKEN && car.glass[0]! >= GLASS_BROKEN && car.glass[1] === 0, `${nose.toFixed(2)} → ${car.glass[0]!.toFixed(2)}`);
  car.reset(0, 0, 0, 0);
  car.registerDamage(new Vector3(b.halfX, 0.5, b.centerZ ?? 0), m * 5, 'object');
  check('glass: a side hit breaks that side only', car.glass[2]! >= GLASS_BROKEN && car.glass[3] === 0 && car.glass[0] === 0, car.glass.map((g) => g.toFixed(2)).join('/'));
  car.reset(0, 0, 0, 0);
  check('glass is repaired on restart', car.glass.every((g) => g === 0), car.glass.join('/'));
}

// In a jump the driven wheels spin up with nothing to drive: the automatic holds its gear, and the revs run free.
{
  const stage = new Stage(TEST_TRACK);
  for (const make of [kvarn240, ljung1600]) {
    const car = new Car({ ...make(), tyre: 'gravel' }, stage);
    // Up to the large jump, on the way back to the start.
    const p = stage.poseAt(stage.length - 365);
    car.reset(p.x, p.z, p.heading, 85 / 3.6);
    let [air, longest, from, revs, shifted, cut, longestCut] = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 4 * 240; i++) {
      const gear = car.drivetrain.gear;
      car.step(DT, { ...driveAlongRoad(stage, car), throttle: 1, brake: 0 });
      if (car.wheels.some((w) => w.contact)) {
        air = 0;
        continue;
      }
      if (!air++) from = car.drivetrain.rpm;
      else if (car.drivetrain.gear > gear) shifted++;
      cut = car.drivetrain.limiterCut ? cut + 1 : 0;
      longestCut = Math.max(longestCut, cut);
      if (air > longest) [longest, revs] = [air, car.drivetrain.rpm - from];
    }
    check(`${car.params.name}: holds its gear in the air`, longest > 0.4 * 240 && !shifted && revs > 300 && longestCut < 0.1 * 240, `${(longest / 240).toFixed(2)} s in the air, revs +${revs.toFixed(0)}, ${shifted} upshifts, the limiter cuts for at most ${((longestCut / 240) * 1000).toFixed(0)} ms`);
  }
}

// 16a. Kickdown: flooring the throttle at low rpm shifts down, but not while the throttle has been held floored since the upshift.
{
  const p = kvarn240();
  const d = new Drivetrain(p.engine, p.gearbox);
  d.gear = 4;
  d.rpm = 2700;
  const omega = (2700 / d.totalRatio(4)) * (2 * Math.PI / 60);
  d.update(DT, 0.3, omega, 0.3);
  const held = d.gear;
  d.update(DT, 1, omega, 1);
  const kicked = d.gear;
  d.kickdownArmed = false;
  d.gear = 4;
  d.shiftTimer = 0;
  d.update(DT, 1, omega, 1);
  check('kickdown', held === 4 && kicked === 3 && d.gear === 4, `part throttle ${held}, floored ${kicked}, without lift ${d.gear}`);
}

// When the front tyres regain grip, the Kaze can fall just under the
// downshift threshold as third engages. A real loss of speed must still shift.
{
  const p = kaze18r();
  const afterShift = (dip: number, pedal: number, seconds: number) => {
    const d = new Drivetrain(p.engine, p.gearbox);
    d.gear = 2;
    d.shiftUp();
    const omega = (d.downshiftRpm(3) - dip) * Math.PI / (30 * d.totalRatio(3));
    for (let t = 0; t < p.gearbox.shiftTime + seconds; t += DT) d.update(DT, pedal, omega, pedal);
    return d.gear;
  };
  check('automatic tolerates only a brief, shallow dip under power',
    afterShift(150, 1, 0.1) === 3 && afterShift(150, 1, 0.5) === 2 &&
    afterShift(400, 1, 0.1) === 2 && afterShift(150, 0, 0.1) === 2,
    'downshift on sustained low revs, a deep dip or a lift');
}

// Full throttle from rest, then half a second on a steering key. Compare with
// the same steering trace from a stick while keeping the throttle key down.
{
  const corner = (p: CarParams, speed: number, keySteer: boolean) => {
    const car = new Car(p, new FlatWorld('gravel'));
    Object.assign(car.assists, { steerAssist: 0, tc: false, spinLimit: keySpinLimit(p.frontShare) });
    let steer = 0;
    let down = 0;
    let frame = -1;
    for (let i = 0; i < 1800 && frame < 210; i++) {
      if (frame < 0 && car.speed >= speed / 3.6) frame = 0;
      steer = frame >= 0 && frame < 30 ? Math.min(1, steer + 5 / (1 + car.speed / 20) / 60) : Math.max(0, steer - 7 / 60);
      for (let j = 0; j < 4; j++) {
        const gear = car.drivetrain.gear;
        car.step(DT, { ...idle, throttle: Math.min(1, (i + 1) / 15), steer, keySteer });
        if (car.drivetrain.gear < gear) down++;
      }
      if (frame >= 0) frame++;
    }
    return { course: Math.atan2(car.vel.x, car.vel.z) * 180 / Math.PI, speed: car.speed * 3.6, down };
  };
  for (const make of [ljung1600, corbeauGt, kaze18r]) {
    const a = corner(make(), 60, false);
    const b = corner(make(), 60, true);
    check(make().name + ' saves front grip with keys', b.course > a.course && b.speed > a.speed - 1,
      `${a.course.toFixed(2)}° → ${b.course.toFixed(2)}°, ${b.speed.toFixed(1)} km/h`);
  }
  for (const [make, speeds] of [[corbeauGt, [40, 42]], [kaze18r, [50, 52, 79, 80, 81]]] as const) {
    check(make().name + ' no shift hunting in corners', speeds.every((s) => !corner(make(), s, true).down), speeds.join(', ') + ' km/h');
  }
  check('no corner lift in a hairpin, slide, small correction or without spin',
    !cornerLift(1, 10, 0, 2) && !cornerLift(1, 20, 0.3, 2) && !cornerLift(0.1, 20, 0, 2) && !cornerLift(1, 20, 0, 0),
    'keep drive available');
}

// 16a2. Launch on snow with the wrong tyres: wheelspin must not make the gearbox hunt between first and second.
{
  const car = makeCar(new FlatWorld('snow'), 'tarmac');
  let last = car.drivetrain.gear;
  let shifts = 0;
  run(car, 4, () => ({ ...idle, throttle: 1 }), () => {
    if (car.drivetrain.gear !== last) shifts++;
    last = car.drivetrain.gear;
  });
  check('snow launch: no gear hunting', shifts <= 1, `${shifts} shifts in 4 s, ${(car.forwardSpeed * 3.6).toFixed(0)} km/h`);
}

// 16a3. A badly damaged engine at full throttle: no car may fall back a gear right after an upshift (the Henry Mesa
// 2.0 Turbo's long first-to-second gap made it hunt).
for (const { make } of CARS) {
  const p = make();
  p.tyre = 'gravel';
  const car = new Car(p, new FlatWorld('gravel'));
  car.drivetrain.powerFactor = 0.6;
  let downshifts = 0;
  let last = car.drivetrain.gear;
  run(car, 8, () => ({ ...idle, throttle: 1 }), () => {
    if (car.drivetrain.gear < last) downshifts++;
    last = car.drivetrain.gear;
  });
  check(`damaged engine: no gear hunting, ${p.name}`, downshifts === 0, `${downshifts} downshifts in 8 s, gear ${last}`);
}

// 16b. Turbo: boost builds after applying throttle, drops when lifting, and anti-lag holds it.
{
  const p = henryGrpA();
  const torqueAfter = (antilag: number, offFor: number) => {
    const d = new Drivetrain({ ...p.engine, turbo: { ...p.engine.turbo!, antilag } }, p.gearbox);
    d.autoShift = false;
    d.gear = 3;
    const omega = (4500 / d.totalRatio(3)) * (2 * Math.PI / 60);
    for (let t = 0; t < 3; t += DT) d.update(DT, 1, omega, 1);
    for (let t = 0; t < offFor; t += DT) d.update(DT, 0, omega, 0);
    const first = d.update(DT, 1, omega, 1);
    for (let t = 0; t < 0.1; t += DT) d.update(DT, 1, omega, 1);
    return { first, full: (() => { for (let t = 0; t < 3; t += DT) d.update(DT, 1, omega, 1); return d.update(DT, 1, omega, 1); })() };
  };
  const plain = torqueAfter(0, 1);
  const al = torqueAfter(0.8, 1);
  check('turbo: turbo lag after lift', plain.first < plain.full * 0.7 && al.first > plain.first * 1.25 && Math.abs(al.full - plain.full) < plain.full * 0.01, `${Math.round(plain.first)} → ${Math.round(plain.full)} Nm, antilag ${Math.round(al.first)} Nm`);

  // Boost follows the revs: none far below the boost rpm however long you wait, and it spools faster high up.
  const boostAt = (rpm: number, secs: number) => {
    const d = new Drivetrain(p.engine, p.gearbox);
    d.autoShift = false;
    d.gear = 3;
    const omega = (rpm / d.totalRatio(3)) * (2 * Math.PI / 60);
    for (let t = 0; t < secs; t += DT) d.update(DT, 1, omega, 1);
    return d.boost;
  };
  const low = boostAt(2200, 3), mid = boostAt(4000, 0.3), high = boostAt(6500, 0.3);
  check('turbo: boost follows the revs', low < 0.05 && high > mid * 1.3, `2,200 rpm after 3 s ${low.toFixed(2)}, after 0.3 s: 4,000 rpm ${mid.toFixed(2)}, 6,500 rpm ${high.toFixed(2)}`);
  // A shift closes the throttle: the boost drops, less with a quicker box, and anti-lag holds it.
  const afterShift = (shiftTime: number, antilag: number) => {
    const d = new Drivetrain({ ...p.engine, turbo: { ...p.engine.turbo!, antilag } }, { ...p.gearbox, shiftTime });
    d.autoShift = false;
    d.gear = 2;
    const omega = (6000 / d.totalRatio(2)) * (2 * Math.PI / 60);
    for (let t = 0; t < 3; t += DT) d.update(DT, 1, omega, 1);
    d.shiftUp();
    while (d.shiftTimer > 0) d.update(DT, 1, omega, 1);
    return d.boost;
  };
  const stock = afterShift(0.22, 0), quick = afterShift(0.11, 0), held = afterShift(0.22, 0.8);
  check('turbo: shifts lose boost', stock < 0.35 && quick > stock * 1.5 && held > 0.75, `left after a shift: 0.22 s ${stock.toFixed(2)}, 0.11 s ${quick.toFixed(2)}, anti-lag ${held.toFixed(2)}`);
  // Anti-lag needs the revs: idling on the start line it builds no boost.
  const idling = new Drivetrain({ ...p.engine, turbo: { ...p.engine.turbo!, antilag: 0.8 } }, p.gearbox);
  for (let t = 0; t < 5; t += DT) idling.update(DT, 0, 0, 0);
  check('turbo: no anti-lag boost at idle', idling.boost < 0.05, `boost after 5 s at ${Math.round(idling.rpm)} rpm: ${idling.boost.toFixed(2)}`);
}

// 17. Main menu autopilot: every car drives through Myrkulla's gravel corner (s ≈ 1750) without leaving the road.
{
  const stage = new Stage(STAGE_MYRKULLA);
  const runs = CARS.map((m) => {
    const car = new Car(m.make(), stage);
    const p = stage.poseAt(1600);
    car.reset(p.x, p.z, p.heading, 20);
    let off = 0;
    let t = 0;
    for (; t < 40 && stage.project(car.pos.x, car.pos.z).s < 1970; t += 1 / 240) {
      car.step(1 / 240, driveAlongRoad(stage, car));
      const h = stage.project(car.pos.x, car.pos.z);
      off = Math.max(off, h.d - h.width / 2);
    }
    return { t, off };
  });
  check('menu autopilot stays on the road', runs.every((r) => r.t < 40 && r.off < 1), runs.map((r) => `${r.t.toFixed(1)} s, ${r.off.toFixed(1)} m off`).join(' · '));
}

// 17. Weather: rain clearly lengthens the braking distance on asphalt, fog changes nothing, and about three
// in four stages are dry. Snowfall only on winter stages, rain only on the others.
{
  const brakeDist = (weather: Weather) => {
    const world = new FlatWorld('asphalt');
    world.weather = weather;
    const car = makeCar(world, 'tarmac');
    car.reset(0, 0, 0, 100 / 3.6);
    let dist = 0;
    let stopped = false;
    run(car, 12, () => ({ ...idle, brake: stopped ? 0 : 1 }), () => {
      if (!stopped && car.forwardSpeed < 0.3) {
        stopped = true;
        dist = car.pos.z;
      }
    });
    return dist;
  };
  const dry = brakeDist('clear');
  const wet = brakeDist('rain');
  const foggy = brakeDist('fog');
  check('weather: rain gives a longer braking distance', wet > dry * 1.2 && Math.abs(foggy - dry) < 0.01, `dry ${dry.toFixed(1)} m, rain ${wet.toFixed(1)} m, fog ${foggy.toFixed(1)} m`);
  const damp = brakeDist('wetClear');
  check('weather: wet roads brake between dry and rain', damp > dry * 1.05 && damp < wet * 0.95 && brakeDist('wetOvercast') === damp, `${damp.toFixed(1)} m`);
  const rolls = (def: (typeof STAGES)[number]) => Array.from({ length: 1000 }, (_, i) => rollWeather(def, (i + 0.5) / 1000));
  const summer = rolls(STAGE_SKOGSBERG);
  const winter = rolls(STAGE_ASJON);
  const share = (list: Weather[], w: Weather) => list.filter((x) => x === w).length / list.length;
  const dryShare = 1 - share(summer, 'rain') - share(summer, 'fog');
  const ok = dryShare > 0.7 && dryShare < 0.85 && share(summer, 'snowfall') === 0 && share(winter, 'rain') === 0 && share(winter, 'snowfall') > 0.05 && share(summer, 'thaw') === 0 && Math.abs(share(winter, 'thaw') - 1 / 6) < 0.02;
  const dusk = rolls({ ...STAGE_ASJON, light: 'dusk' });
  check('weather: overcast in summer and on winter days', share(winter, 'overcast') > 0.2 && share(winter, 'clear') > 0.2 && share(dusk, 'overcast') === 0 && share(summer, 'overcast') > 0.2 && share(winter, 'wetClear') + share(winter, 'wetOvercast') === 0 && brakeDist('overcast') === dry, `${(share(winter, 'overcast') * 100).toFixed(0)} % overcast, ${(share(winter, 'clear') * 100).toFixed(0)} % clear`);
  check('weather: usually dry', ok, `summer: neither rain nor fog ${(dryShare * 100).toFixed(0)} %, rain ${(share(summer, 'rain') * 100).toFixed(0)} %, fog ${(share(summer, 'fog') * 100).toFixed(0)} % · winter: snowfall ${(share(winter, 'snowfall') * 100).toFixed(0)} %, thaw ${(share(winter, 'thaw') * 100).toFixed(0)} %`);
}

{
  // A road that climbs 100 m over 4 km with a 10 m dip every 400 m: the fog follows the dips, not the low end.
  const heights = Array.from({ length: 4001 }, (_, s) => s / 40 + 5 * Math.cos((s / 400) * 2 * Math.PI));
  const dips = fogLayer(heights, 0.375);
  const fogged = (s: number) => dips.level(s) > heights[s]!;
  const share = heights.filter((_, s) => fogged(s)).length / heights.length;
  // A dip at 1000 and 3000 m, a crest 200 m on.
  const ok = [1000, 3000].every((at) => fogged(at) && !fogged(at + 200));
  check('weather: fog lies in every dip', ok && Math.abs(share - 0.375) < 0.03, `${(share * 100).toFixed(0)} % of the road in the dips' fog`);
}

{
  // Must hold in both UTC and Swedish time.
  const at = (iso: string) => lightAt(new Date(iso));
  const got = [at('2026-11-27T01:27Z'), at('2026-06-21T11:00Z'), at('2026-11-27T14:30Z'), at('2026-11-27T07:50Z')];
  check('light: follows the clock and the season', got.join() === 'night,day,dusk,dawn', got.join());
}

// 17b. A map road's line is smoothed: straight stays straight, a 4 m kink in a straight road irons out, the ends stay put.
{
  const flat = smoothLine([{ x: 0, z: 0 }, { x: 0, z: 100 }], 2, 25);
  const kinked = smoothLine([{ x: 0, z: 0 }, { x: 0, z: 50 }, { x: 4, z: 60 }, { x: 0, z: 70 }, { x: 0, z: 150 }], 2, 25);
  const bump = Math.max(...kinked.map((p) => p.x));
  check(
    "map roads: a map road's zig-zag is smoothed out",
    flat.every((p) => Math.abs(p.x) < 1e-9) && bump < 1 && kinked[0]!.z === 0 && kinked.at(-1)!.z === 150,
    `${bump.toFixed(2)} m left of a 4 m kink`,
  );
}

// 18. The map's roads come first and the stage runs over them. Grinsbol starts on S 668 and turns off it after about
// 150 m onto a gravel road: the main road runs on whole through the junction, tarmac all the way across and without a
// step; the gravel road starts at its edge; and the road straight on is closed across, with bales, off the stage's road.
{
  const stage = new Stage(STAGE_GRINSBOL);
  const n = stage.ways.findIndex((w, k) => w.surface === 'asphalt' && w.rank === 3 && stage.wayAlong[k]!.some(([a, b]) => a <= 100 && b >= 100));
  const way = stage.ways[n]!;
  const closure = stage.barriers.find((r) => r.way === n && r.s > 120 && r.s < 200);
  // Along the main road from 50 m before the junction to 50 m past the closure: its middle and near both edges.
  const p = way.points;
  const from = p.findIndex((q) => Math.hypot(q.x - stage.xs[100]!, q.z - stage.zs[100]!) < 3);
  const to = closure ? p.findIndex((q, i) => i > from && Math.hypot(q.x - closure.x, q.z - closure.z) > 50 && Math.hypot(q.x - stage.xs[100]!, q.z - stage.zs[100]!) > 100) : -1;
  let paved = 0, all = 0, step = 0;
  for (let i = from; from >= 0 && i < to; i++) {
    const [dx, dz] = [p[i + 1]!.x - p[i]!.x, p[i + 1]!.z - p[i]!.z];
    const l = Math.hypot(dx, dz);
    for (const o of [0, way.width / 2 - 0.7, -(way.width / 2 - 0.7)]) {
      all++;
      if (stage.surfaceAt(p[i]!.x + (dz / l) * o, p[i]!.z - (dx / l) * o) === 'asphalt') paved++;
    }
    step = Math.max(step, Math.abs(stage.heightAt(p[i + 1]!.x, p[i + 1]!.z) - stage.heightAt(p[i]!.x, p[i]!.z)) / l);
  }
  // Where the stage's surface turns to gravel past the junction: about the main road's half width from its middle.
  let edge = Infinity;
  for (let s = 120; s < 220; s++)
    if (stage.surfaceAt(stage.xs[s]!, stage.zs[s]!) === 'gravel') {
      edge = Math.min(...p.map((q) => Math.hypot(q.x - stage.xs[s]!, q.z - stage.zs[s]!)));
      break;
    }
  const bales = closure ? stage.props.filter((q) => q.kind === 'bale' && Math.hypot(q.x - closure.x, q.z - closure.z) < 6).length : 0;
  const ends = closure ? [-1, 1].map((k) => stage.project(closure.x + Math.cos(closure.yaw) * closure.halfWidth * k, closure.z - Math.sin(closure.yaw) * closure.halfWidth * k)).map((h) => h.d - h.width / 2) : [];
  check(
    "map roads: S 668 runs on through Grinsbol's junction",
    n >= 0 && to > from && paved === all && step < 0.12 && Math.abs(edge - way.width / 2) < 1.5 && bales >= 4 && ends.every((d) => d > 0),
    `${paved} of ${all} points tarmac, steepest ${(step * 100).toFixed(1)} % between points, gravel from ${edge.toFixed(1)} m off its middle (${way.width / 2} m half width), closed ${closure ? Math.round(closure.s) : '-'} m in with ${bales} bales, its ends ${ends.map((d) => d.toFixed(1)).join(' and ')} m off the stage's road`,
  );
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll physics tests passed');
