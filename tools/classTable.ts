/**
 * What the competition class (src/career/carClass.ts) is calibrated on, docs/garage/04b.md:
 *
 *   npx tsx tools/classTable.ts --measure   drives the builds in tests/classBuilds.ts that tools/classTimes.json has no times for
 *   npx tsx tools/classTable.ts             compares the index with the saved times and prints the tables
 *
 * After a change to the physics, the cars or a test build, delete the file and measure again (some minutes). The game itself never simulates a class.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CLASS_LIMITS, classPoints, powerToWeight } from '../src/career/carClass';
import { TIER_PACE, type Tier } from '../src/career/career';
import { ProfileDriver, SORA_PROFILES } from '../src/physics/autopilot';
import { Car, keySpinLimit } from '../src/physics/car';
import { loadGround } from '../src/physics/loadGround';
import type { CarParams } from '../src/physics/params';
import { FlatWorld } from '../src/physics/specs';
import { bestTyre, Stage, START_S } from '../src/physics/stage';
import { stageByName } from '../src/physics/stages';
import { World } from '../src/physics/world';
import { testBuilds } from '../tests/classBuilds';

const DT = 1 / 240;
const FILE = new URL('./classTimes.json', import.meta.url);
/**
 * The stages the index is fitted on, those its terms were chosen by, those that checked version 1 of the rules, and those
 * driven only once version 2 was done. Each group has gravel and snow.
 */
const CALIBRATION = ['Vikmanstorp', 'Nya Larsbo', 'Näs'];
const VALIDATION = ['Vinsätter', 'Klickesta', 'Rickleån'];
const UNSEEN = ['Hemlinge', 'Valsfäboda'];
const FRESH = ['Flarkån', 'Önskanäs', 'Högforsen', 'Stocksjö', 'Rönnäs'];
/** What a build's pace is the average of. */
const ALL = [...CALIBRATION, ...VALIDATION, ...UNSEEN];

interface Measured {
  /** Stage → seconds on the fastest clean run; null if there was none. */
  times: Record<string, number | null>;
  /** The same as a player's car is set up for a throttle key: no traction control or steering help, only the key's spin limit. */
  keys: Record<string, number | null>;
  /** Seconds at full throttle on flat gravel, and the highest speed (km/h) held round a 40 m radius there. */
  to100: number | null;
  from60to120: number | null;
  cornerKmh: number;
}

/**
 * A stage's road with its real line, heights and surfaces, but nothing beside it, as it is some five times quicker to
 * simulate. Times are up to 4 % shorter than on the whole stage, but the gaps between cars are the same (docs/garage/04a.md).
 */
class Road extends World {
  private at = 0;
  constructor(readonly stage: Stage) {
    super();
    this.boxes.length = 0;
  }
  start(s: number) {
    this.at = s;
  }
  private dist(k: number, x: number, z: number) {
    const { xs, zs } = this.stage;
    return k < 0 || k >= xs.length ? Infinity : (xs[k]! - x) ** 2 + (zs[k]! - z) ** 2;
  }
  /** The nearest point of the road, from where the last one was. No inner functions here: tsx wraps each in a call that takes most of the time. */
  near(x: number, z: number) {
    const { xs, ys, zs } = this.stage;
    let i = this.at;
    while (this.dist(i + 1, x, z) < this.dist(i, x, z)) i++;
    while (this.dist(i - 1, x, z) < this.dist(i, x, z)) i--;
    this.at = i;
    const a = this.dist(i + 1, x, z) < this.dist(i - 1, x, z) ? i : i - 1;
    const vx = xs[a + 1]! - xs[a]!;
    const vz = zs[a + 1]! - zs[a]!;
    const along = Math.max(0, Math.min(1, ((x - xs[a]!) * vx + (z - zs[a]!) * vz) / (vx * vx + vz * vz)));
    return { s: a + along, d: Math.hypot(x - xs[a]! - vx * along, z - zs[a]! - vz * along), y: ys[a]! + (ys[a + 1]! - ys[a]!) * along };
  }
  override heightAt(x: number, z: number) {
    return this.near(x, z).y;
  }
  override surfaceAt(x: number, z: number) {
    return this.stage.surfaces[Math.round(this.near(x, z).s)]!;
  }
}

/** Seconds to the finish at a pace (1 = the Sora's limit on Grinsbol), or null if the car leaves the road. */
function lap(road: Road, params: CarParams, pace: number, keys: boolean): number | null {
  const { stage } = road;
  const from = START_S - 8;
  road.start(from);
  const car = new Car({ ...params, tyre: bestTyre(stage.def) }, road);
  if (keys) Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: keySpinLimit(car.params.frontShare) });
  const p = stage.poseAt(from);
  car.reset(p.x, p.z, p.heading, 0);
  const sora = SORA_PROFILES.Grinsbol!;
  // The driver only needs the road's line, which `road` finds faster than the stage does.
  const line = Object.create(stage, { project: { value: (x: number, z: number) => road.near(x, z) } }) as Stage;
  const driver = new ProfileDriver(line, car, { ...sora, mu: sora.mu * pace, brake: sora.brake * pace });
  for (let t = 0; t < stage.finish / 9; t += DT) {
    const { s, d } = road.near(car.pos.x, car.pos.z);
    if (s >= stage.finish) return t;
    if (d > stage.widths[Math.round(s)]! / 2 + 1) return null;
    car.step(DT, driver.input(car));
  }
  return null;
}

/** The fastest clean run: each car is driven at the highest pace it holds, since the driver knows nothing of its grip or drive. */
function stageTime(road: Road, params: CarParams, keys: boolean): number | null {
  const runs = new Map<number, number | null>();
  const run = (k: number) => runs.get(k) ?? (runs.set(k, lap(road, params, k * 0.03, keys)), runs.get(k)!);
  let k = 30;
  if (run(k) !== null) while (k < 40 && run(k + 1) !== null) k++;
  else while (k > 15 && run(k) === null) k--;
  run(k - 1);
  const clean = [...runs.values()].filter((t) => t !== null);
  return clean.length ? Math.round(Math.min(...clean) * 100) / 100 : null;
}

function pull(p: CarParams, from: number, to: number): number | null {
  const car = new Car(p, new FlatWorld('gravel'));
  let start = from ? NaN : 0;
  for (let t = 0; t < 45; t += DT) {
    car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    if (Number.isNaN(start) && car.forwardSpeed >= from / 3.6) start = t;
    if (car.forwardSpeed >= to / 3.6) return Math.round((t - start) * 100) / 100;
  }
  return null;
}

/** The highest speed (km/h) the car holds for six seconds round a 40 m radius on gravel. */
function corner(p: CarParams): number {
  const R = 40;
  const holds = (v: number) => {
    const car = new Car(p, new FlatWorld('gravel'));
    // Round the origin, turning left: at angle a the car is at (−R cos a, R sin a), facing +z at a = 0.
    car.reset(-R, 0, 0, v);
    for (let t = 0; t < 6; t += DT) {
      const a = Math.atan2(car.pos.z, -car.pos.x) + (4 + car.speed * 0.4) / R;
      const want = Math.atan2(-R * Math.cos(a) - car.pos.x, R * Math.sin(a) - car.pos.z);
      const err = want - 2 * Math.atan2(car.quat.y, car.quat.w);
      car.step(DT, { throttle: Math.max(0, Math.min(1, v - car.speed)), brake: 0, handbrake: 0, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4)) });
      if (Math.abs(Math.hypot(car.pos.x, car.pos.z) - R) > 3) return false;
    }
    return car.speed > v - 1.5;
  };
  let [lo, hi] = [30, 110];
  while (hi - lo > 0.5) holds((lo + hi) / 7.2) ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
  return Math.round(lo * 10) / 10;
}

type Job = { stage: string | null; by: 'times' | 'keys'; builds: number[] };
type Result = { build: number; value: Partial<Measured> };

async function work({ stage: name, by, builds }: Job): Promise<Result[]> {
  const all = testBuilds();
  if (!name) return builds.map((build) => ({ build, value: { to100: pull(all[build]!.params, 0, 100), from60to120: pull(all[build]!.params, 60, 120), cornerKmh: corner(all[build]!.params) } }));
  const def = stageByName(name)!;
  await loadGround(def.ground);
  const road = new Road(new Stage(def));
  return builds.map((build) => ({ build, value: { [by]: { [name]: stageTime(road, all[build]!.params, by === 'keys') } } }));
}

const saved = (): Record<string, Measured> => (existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, Measured>) : {});

async function measure() {
  const all = testBuilds();
  const before = saved();
  const out = all.map((b) => ({ key: `${b.car} | ${b.build}`, m: before[`${b.car} | ${b.build}`] }));
  // A few builds a job: each job builds its stage anew.
  const jobs: Job[] = (['times', 'keys'] as const).flatMap((by) =>
    [...(by === 'times' ? [null] : []), ...ALL, ...FRESH].flatMap((stage) => {
      const missing = out.flatMap(({ m }, i) => ((stage ? m?.[by]?.[stage] : m) === undefined ? [i] : []));
      return Array.from({ length: Math.ceil(missing.length / 12) }, (_, k) => ({ stage, by, builds: missing.slice(12 * k, 12 * (k + 1)) }));
    }),
  );
  const thread = async () => {
    for (let job; (job = jobs.shift()); ) {
      const results = await new Promise<Result[]>((resolve, reject) => new Worker(new URL(import.meta.url), { workerData: job }).once('message', resolve).once('error', reject));
      for (const { build, value } of results) out[build]!.m = { ...out[build]!.m!, ...value, times: { ...out[build]!.m?.times, ...value.times }, keys: { ...out[build]!.m?.keys, ...value.keys } };
    }
  };
  // Not every core: other work on the computer should not stop.
  await Promise.all(Array.from({ length: Math.max(1, Math.min(10, availableParallelism() - 4)) }, thread));
  writeFileSync(FILE, `{\n${out.map(({ key, m }) => `  ${JSON.stringify(key)}: ${JSON.stringify(m)}`).join(',\n')}\n}\n`);
}

/** Least squares: the weights of the columns of X (and a constant, first) that come closest to y. */
function fit(X: number[][], y: number[]): number[] {
  const rows = X.map((r) => [1, ...r]);
  const n = rows[0]!.length;
  const A = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => rows.reduce((sum, r) => sum + r[i]! * r[j]!, 0)), rows.reduce((sum, r, k) => sum + r[i]! * y[k]!, 0)]);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = A[k]![i]! / A[i]![i]!;
      for (let j = i; j <= n; j++) A[k]![j]! -= f * A[i]![j]!;
    }
  return A.map((r, i) => r[n]! / r[i]!);
}

function report() {
  const times = saved();
  const all = testBuilds().map((b) => ({ ...b, m: times[`${b.car} | ${b.build}`]!, points: classPoints(b.params) }));
  const missing = all.filter((b) => !b.m || [...ALL, ...FRESH].some((s) => !b.m.times[s] || b.m.keys?.[s] === undefined));
  if (missing.length) throw new Error(`No times for ${missing.map((b) => `${b.car}, ${b.build}`).join('; ')}: run with --measure`);
  const ref = all.find((b) => b.car === 'Kvarn 240 GL' && b.build === 'as sold')!.m;
  /** Per cent quicker (negative) than the 240 GL as sold, on average over the stages the build held the road on. */
  const pace = (b: (typeof all)[number], stages = ALL, by: 'times' | 'keys' = 'times') => {
    const held = stages.filter((s) => b.m[by][s]);
    return (held.reduce((sum, s) => sum + Math.log(b.m[by][s]! / ref[by][s]!), 0) / held.length) * 100;
  };
  type Terms = (b: (typeof all)[number]) => number[];
  const power: Terms = (b) => [Math.log(powerToWeight(b.params))];
  const points: Terms = (b) => [Math.log(b.points)];
  const models: [string, Terms][] = [
    ['Power per tonne', power],
    ['+ four-wheel drive', (b) => [...power(b), b.params.centerDiff ? 1 : 0]],
    ['+ four-wheel drive, tyre grip', (b) => [...power(b), b.params.centerDiff ? 1 : 0, Math.log(b.params.gripScale)]],
    ['**Points** (usable power, grip)', points],
    ['Points + shift time', (b) => [...points(b), b.params.gearbox.shiftTime]],
    ['Points + turbo lag', (b) => [...points(b), b.params.engine.turbo ? b.params.engine.turbo.spool * (1 - b.params.engine.turbo.antilag) : 0]],
  ];
  const groups = [CALIBRATION, VALIDATION, UNSEEN, FRESH];
  for (const by of ['times', 'keys'] as const) {
    console.log(`${by === 'keys' ? '\nThrottle key' : 'Test driver'}\n\n| Index | ${groups.map((g) => g.join(', ')).join(' | ')} |\n| --- | --- | --- | --- | --- |`);
    for (const [name, terms] of models) {
      const [c = 0, ...w] = fit(all.map(terms), all.map((b) => pace(b, CALIBRATION, by)));
      const error = (stages: string[]) => {
        const e = all.map((b) => pace(b, stages, by) - c - terms(b).reduce((sum, x, i) => sum + x * w[i]!, 0));
        const mean = e.reduce((a, x) => a + x, 0) / e.length;
        return Math.sqrt(e.reduce((a, x) => a + (x - mean) ** 2, 0) / e.length).toFixed(2);
      };
      console.log(`| ${name} | ${groups.map(error).join(' | ')} |`);
    }
  }
  /** How closely two columns follow each other: 1 or −1 is on a line. */
  const correlation = (xs: number[], ys: number[]) => {
    const [mx, my] = [xs, ys].map((v) => v.reduce((a, b) => a + b, 0) / v.length) as [number, number];
    const sum = (f: (i: number) => number) => xs.reduce((a, _, i) => a + f(i), 0);
    return sum((i) => (xs[i]! - mx) * (ys[i]! - my)) / Math.sqrt(sum((i) => (xs[i]! - mx) ** 2) * sum((i) => (ys[i]! - my) ** 2));
  };
  console.log('\n| Correlation with | Stage pace | 0–100 | 60–120 | 40 m corner |\n| --- | --- | --- | --- | --- |');
  for (const [name, terms] of [['Power per tonne', power], ['Points', points]] as const) {
    const measures = [pace, (b) => Math.log(b.m.to100!), (b) => Math.log(b.m.from60to120!), (b) => b.m.cornerKmh] satisfies ((b: (typeof all)[number]) => number)[];
    console.log(`| ${name} | ${measures.map((f) => correlation(all.map((b) => terms(b)[0]!), all.map((b) => f(b))).toFixed(2)).join(' | ')} |`);
  }
  const pointsAt = (by: 'times' | 'keys', percent: number) => {
    const [c = 0, w = 0] = fit(all.map(points), all.map((b) => pace(b, ALL, by)));
    return Math.exp((percent - c) / w).toFixed(0);
  };
  console.log('\n| Class | Its pace in the game (%) | Points at that pace, test driver | Throttle key | Limit |\n| --- | --- | --- | --- | --- |');
  for (const k of [2, 3, 4] as const) console.log(`| ${k} | ${(Math.log(TIER_PACE[k]) * 100).toFixed(1)} | ${(['times', 'keys'] as const).map((by) => pointsAt(by, Math.log(TIER_PACE[k]) * 100)).join(' | ')} | ${CLASS_LIMITS[k]} |`);
  console.log('\n| Points | Class | Model\'s class | Car | Build | hp per tonne | Drive | Pace (%) | Pace, throttle key (%) | 0–100 (s) | 60–120 (s) | 40 m corner (km/h) |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const b of [...all].sort((x, y) => x.points - y.points || pace(y) - pace(x))) {
    const tier = Math.max(b.base, ...([2, 3, 4] as Tier[]).filter((k) => b.points >= CLASS_LIMITS[k as 2 | 3 | 4]));
    const p = b.params;
    console.log(`| ${b.points} | ${tier} | ${b.base} | ${b.car} | ${b.build}${b.madeUp ? ' *' : ''} | ${powerToWeight(p).toFixed(0)} | ${p.centerDiff ? '4WD' : p.frontShare ? 'front' : 'rear'} | ${pace(b).toFixed(1)} | ${pace(b, ALL, 'keys').toFixed(1)} | ${b.m.to100 ?? '–'} | ${b.m.from60to120 ?? '–'} | ${b.m.cornerKmh} |`);
  }
}

if (!isMainThread) void work(workerData as Job).then((r) => parentPort!.postMessage(r));
else if (process.argv.includes('--measure')) await measure();
else report();
