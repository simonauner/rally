/**
 * Drives builds as a player would, on whole stages with trees, banks and damage, for docs/garage/12.md:
 *
 *   npx tsx tools/buildDrives.ts <set>…     drives sets of SETS (or `all`) anew into tools/buildDrives.json, some minutes each
 *   npx tsx tools/buildDrives.ts            prints the tables from that file
 *
 * The same driver, seed, weather and tyres for every build. tools/classTable.ts measures how fast a build can go at best;
 * this one how it goes for a person: the driver misjudges the speed, reacts late, and has either keys or a trigger.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { carClass } from '../src/career/carClass';
import { applyUpgrades, carWith, levelsOf, tierOf, UPGRADES, upgradesFor, type Levels, type Tier } from '../src/career/career';
import { partCosts, repairCost } from '../src/career/championship';
import { ProfileDriver, SORA_PROFILES, turnAt } from '../src/physics/autopilot';
import { Car, keySpinLimit, type Input } from '../src/physics/car';
import { loadGround } from '../src/physics/loadGround';
import { mix, rng } from '../src/physics/rng';
import { bestTyre, Stage, START_S } from '../src/physics/stage';
import { stageByName } from '../src/physics/stages';
import { TYRE_SURFACES } from '../src/physics/surfaces';
import type { Weather } from '../src/physics/weather';
import { carSpecs } from '../src/physics/specs';
import { factory, partsOf } from '../tests/classBuilds';

const DT = 1 / 240;
/** How hard the driver steers towards the road ahead, and how far (s) it sees its own turning coming, or the late hands weave. */
const GAIN = 2.5;
const AHEAD = 0.2;
type Hands = 'keys' | 'trigger';

/**
 * A place to drive: a fast stage, a twisty and narrow one (6.1 m), a rough one, and three slippery. The last number is how
 * much of the pace a driver dares there: less on a narrow road, and as much less again as the weather takes of the grip.
 */
const PLACES = {
  fast: ['Ytterkolksele', 'clear', 1],
  twisty: ['Granlundsberget', 'clear', 0.88],
  rough: ['Vinsätter', 'clear', 1],
  wet: ['Granlundsberget', 'rain', 0.88 * 0.88],
  snow: ['Näs', 'clear', 1],
  thaw: ['Näs', 'thaw', 0.68],
} as const satisfies Record<string, readonly [string, Weather, number]>;
type Place = keyof typeof PLACES;

interface Drive {
  /** Seconds to the finish; null if the car never got there. */
  time: number | null;
  /** Times the car left the road by more than a metre. */
  offs: number;
  /** Share of the time on the throttle that a driven wheel spun past twice its peak slip, %. */
  spin: number;
  /** The repair bill (kr) in the model's own class, and the damage it is for, 0–1 of each part added up. */
  repair: number;
  damage: number;
}

/** One run at a pace (1 = the Sora's limit on Grinsbol). The seed decides what the driver gets wrong and where. */
function drive(stage: Stage, weather: Weather, car: Car, base: Tier, hands: Hands, pace: number, seed: number): Drive {
  stage.weather = weather;
  const { params: p } = car;
  Object.assign(car.assists, { tc: false, steerAssist: 0, spinLimit: hands === 'keys' ? keySpinLimit(car.params.frontShare) : 0 });
  const from = stage.poseAt(START_S - 8);
  car.reset(from.x, from.z, from.heading, 0);
  const sora = SORA_PROFILES.Grinsbol!;
  // A driver uses the grip there is: better tyres and a lighter car, as tyreForce counts them.
  const grip = p.gripScale * (p.mass / 1200) ** -0.12;
  const driver = new ProfileDriver(stage, car, { ...sora, mu: sora.mu * pace * grip, brake: sora.brake * pace * grip, gain: GAIN });
  // Misjudges the speed by a few per cent, differently every 60 m: the same places and amounts for every car.
  const r = rng(mix(seed));
  const errors = Array.from({ length: Math.ceil(stage.length / 60) + 2 }, () => (r() + r() + r() - 1.5) * 0.06);
  let s = START_S;
  const error = () => errors[Math.floor(s / 60)]! + (errors[Math.floor(s / 60) + 1]! - errors[Math.floor(s / 60)]!) * ((s / 60) % 1);
  const seen = Object.create(car, { forwardSpeed: { get: () => car.forwardSpeed * (1 + error()) } }) as Car;
  const driven = car.wheels.filter((_, i) => (p.wheels[i]!.front ? p.frontShare > 0 : p.frontShare < 1));
  const slip = () => Math.max(...driven.map((w) => w.kappa / TYRE_SURFACES[p.tyre][w.surface].peakSlipRatio));
  // What the driver decided, REACTION s ago; a hand makes about 15 new decisions a second.
  const REACTION = 0.12;
  const plans: Input[] = [];
  const now: Input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  let [offs, off, gasTime, spinTime, stuck] = [0, false, 0, 0, 0];
  const end = (time: number | null): Drive => {
    const d = { body: car.damage, wheels: car.wheels.map((w) => w.damage), powerFactor: car.drivetrain.powerFactor, lamps: car.lamps };
    return { time, offs, spin: (100 * spinTime) / Math.max(gasTime, DT), repair: repairCost(d, base), damage: Object.values(partCosts(d)).reduce((a, b) => a + b, 0) / 1000 };
  };
  for (let i = 0; i * DT < stage.finish / 6; i++) {
    if (i % 4 === 0) {
      const hit = stage.project(car.pos.x, car.pos.z);
      s = Math.max(START_S, Math.min(stage.length - 1, hit.s));
      if (hit.s >= stage.finish) return end(i * DT);
      const over = hit.d - hit.width / 2;
      if (over > 1 && !off) offs++;
      off = over > (off ? 0 : 1);
    }
    if (i % 16 === 0) {
      const plan = driver.input(seen);
      const turning = car.angVel.y - (turnAt(stage, s) / 20) * car.speed;
      plan.steer = Math.max(-1, Math.min(1, plan.steer - GAIN * AHEAD * turning));
      // A foot on a trigger eases off when it feels the wheels spin; a finger on a key can't.
      if (hands === 'trigger') plan.throttle *= 1 - Math.min(0.7, Math.max(0, (slip() - 1) * 0.5));
      plans.push(plan);
    }
    const plan = plans[Math.max(0, plans.length - 1 - Math.round(REACTION / (16 * DT)))]!;
    // As src/input.ts turns keys and triggers into pedals and steering.
    const ramp = (cur: number, to: number, up: number, down: number) => cur + Math.max(-down * DT, Math.min(up * DT, to - cur));
    const want = hands === 'trigger' ? plan.steer : Math.abs(plan.steer) < 0.08 || (plan.steer * now.steer > 0 && Math.abs(now.steer) > Math.abs(plan.steer)) ? 0 : Math.sign(plan.steer);
    const out = Math.abs(want) > Math.abs(now.steer) && want * now.steer >= 0;
    const rate = !out ? 7 : hands === 'keys' ? 5 / (1 + car.speed / 20) : 5;
    now.steer = ramp(now.steer, want, rate, rate);
    now.throttle = ramp(now.throttle, plan.throttle, 4, 9);
    now.brake = ramp(now.brake, hands === 'keys' ? (plan.brake > 0.25 ? 1 : 0) : plan.brake, 6, 12);
    car.step(DT, now);
    if (now.throttle > 0.5) {
      gasTime += DT;
      if (slip() > 2) spinTime += DT;
    }
    stuck = car.speed < 1 && i * DT > 5 ? stuck + DT : 0;
    // Against a tree or on its roof: the player would put the car back or give up.
    if (stuck > 5) return end(null);
  }
  return end(null);
}

interface Job {
  place: Place;
  car: string;
  levels: Levels;
  hands: Hands;
  paces: number[];
  seeds: number[];
}
/** By pace, then by seed. */
type Result = Drive[][];

if (!isMainThread) {
  const stages = new Map<string, Stage>();
  parentPort!.on('message', async (job: Job) => {
    const [name, weather, care] = PLACES[job.place];
    if (!stages.has(name)) {
      const def = stageByName(name)!;
      await loadGround(def.ground);
      stages.set(name, new Stage(def));
    }
    const stage = stages.get(name)!;
    const params = { ...applyUpgrades(factory(job.car), job.levels), tyre: bestTyre(stage.def) };
    parentPort!.postMessage(job.paces.map((pace) => job.seeds.map((seed) => drive(stage, weather, new Car(params, stage), tierOf(job.car), job.hands, pace * care, seed))) satisfies Result);
  });
}

/** Runs the jobs on most of the cores, the jobs of one stage together as each worker builds its stages once. */
async function driveAll(jobs: Job[]): Promise<Result[]> {
  const out: Result[] = [];
  let next = 0;
  const thread = async () => {
    const w = new Worker(new URL(import.meta.url));
    for (let i; (i = next++) < jobs.length; )
      out[i] = await new Promise<Result>((resolve, reject) => {
        w.once('error', reject);
        w.once('message', (r: Result) => (w.off('error', reject), resolve(r)));
        w.postMessage(jobs[i]);
      });
    await w.terminate();
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs.length, availableParallelism() - 4)) }, thread));
  return out;
}

const GL = 'Kvarn 240 GL';
const LJUNG = 'Ljung 1600 S';
const KAZE = 'Kaze 1.8 R';
const ARASHI = 'Arashi III 2.0 Turbo';
/** The build with these parts bought in order, as the garage fits them. */
const with_ = (car: string, ...ids: string[]): Levels => levelsOf(car, carWith(car, ids));
/** Everything a new player can buy today, so without the retired panels. */
const everything = (car: string) => partsOf(car, (_, id) => !UPGRADES.find((u) => u.id === id)!.retired);
const without = (levels: Levels, ...ids: string[]): Levels => Object.fromEntries(Object.entries(levels).filter(([id]) => !ids.includes(id)));
/** The list price of the build's parts and the steps under them. */
function price(levels: Levels): number {
  const ids = new Set<string>();
  const add = (id: string) => {
    ids.add(id);
    UPGRADES.find((u) => u.id === id)!.requires?.forEach(add);
  };
  Object.keys(levels).forEach(add);
  return [...ids].reduce((sum, id) => sum + UPGRADES.find((u) => u.id === id)!.price, 0);
}
/** The Arashi's brakes and chassis, which "Lättkörd" (easyFitted) fits when all of them are owned. */
const CHASSIS = ['calipers', 'hydrohandbrake', 'coilovers', 'pads2', 'brakeducts', 'bigdiscs2', 'arb2', 'lightbar2', 'sumpguard2', 'strongrims2'];

/** The builds compared, by car. "Suggestion" is what suggestFitted gives from the car with everything. */
const BUILDS: Record<string, Record<string, Levels>> = {
  [GL]: {
    original: {},
    'one part: rally tyres': with_(GL, 'rallytyres'),
    'budget, 10,300 kr': with_(GL, 'airfilter', 'rallytyres', 'welded', 'pads', 'drilled'),
    'club car': with_(GL, 'airfilter', 'exhaust', 'racecat', 'headers1', 'cams', 'pistons', 'gearbox', 'welded', 'bigdiscs', 'dampers', 'springs', 'arb', 'rallytyres', 'flywheel1', 'bigblock', 'quickrack', 'stripped'),
    'everything, no turbo': partsOf(GL, (_, id) => !/^turbokit/.test(id) && !UPGRADES.find((u) => u.id === id)!.retired),
    everything: everything(GL),
    'everything but tyres': without(everything(GL), 'rallytyres'),
  },
  [LJUNG]: {
    original: {},
    'one part: rally tyres': with_(LJUNG, 'rallytyres'),
    'tyres, air filter': with_(LJUNG, 'rallytyres', 'airfilter'),
    'tyres, air filter, stripped': with_(LJUNG, 'rallytyres', 'airfilter', 'stripped'),
    'budget, 13,300 kr': with_(LJUNG, 'rallytyres', 'airfilter', 'pads', 'lsd', 'drilled'),
    'suggestion, class 1': without(everything(LJUNG), 'rallytyres', 'raceexhaust', 'racecams1', 'seat-pro'),
    'suggestion, class 2': { ...without(everything(LJUNG), 'rallytyres', 'racecams1'), cams: 1 },
    'all but tyres': without(everything(LJUNG), 'rallytyres'),
    everything: everything(LJUNG),
  },
  [KAZE]: {
    original: {},
    'one part: gravel slicks': with_(KAZE, 'gravelslicks'),
    'all but tyres': without(everything(KAZE), 'gravelslicks'),
    everything: everything(KAZE),
    'chassis and tyres': with_(KAZE, 'gravelslicks', 'platelsd', ...CHASSIS),
  },
  [ARASHI]: {
    original: {},
    easy: with_(ARASHI, ...CHASSIS),
    'easy, soft': { ...with_(ARASHI, ...CHASSIS, 'reardiff2', 'centerdiff'), reardiff2: 2, coilovers: 2 },
    'suggestion, class 3': { ...without(everything(ARASHI), 'seat-pro', 'ecu', 'lightweight', 'gravelslicks', 'boost'), stripped: 1 },
    'just over, by its seats': without(everything(ARASHI), 'ecu', 'lightweight', 'gravelslicks', 'boost'),
    'just over, by its tyres': with_(ARASHI, 'gravelslicks'),
    everything: everything(ARASHI),
  },
};

interface Row extends Omit<Job, 'paces' | 'seeds' | 'levels'> {
  build: string;
  levels: Levels;
  pace: number;
  runs: Drive[];
}
type Plan = Omit<Row, 'runs'> & { seeds: number };
const BOTH: Hands[] = ['keys', 'trigger'];
const cross = (cars: string[], places: Place[], hands: Hands[], paces: number[], seeds: number, pick = (_: string) => true): Plan[] =>
  cars.flatMap((car) => Object.entries(BUILDS[car]!).filter(([b]) => pick(b)).flatMap(([build, levels]) => places.flatMap((place) => hands.flatMap((h) => paces.map((pace) => ({ car, build, levels, place, hands: h, pace, seeds }))))));

/** Each part alone, on top of the steps it needs; '' is the original car. */
const parts = (car: string): Plan[] =>
  [{ id: '', levels: {} as Levels }, ...upgradesFor(car).filter((u) => !u.retired).map((u) => ({ id: u.id, levels: with_(car, ...chain(u.id)) }))].flatMap(({ id, levels }) =>
    (['rough', 'snow'] as const).map((place) => ({ car, build: id, levels, place, hands: 'trigger' as const, pace: 0.7, seeds: 3 })),
  );
const chain = (id: string): string[] => [...(UPGRADES.find((u) => u.id === id)!.requires ?? []).flatMap(chain), id];

const SETS: Record<string, () => Plan[]> = {
  builds: () => cross([GL, LJUNG, KAZE], ['fast', 'twisty', 'rough', 'wet', 'snow'], BOTH, [0.7], 3),
  tyres: () => cross([GL, LJUNG, ARASHI], ['fast', 'twisty', 'rough', 'wet', 'snow', 'thaw'], BOTH, [0.7], 5, (b) => b === 'original' || /^(one part|just over, by its tyres)/.test(b)),
  arashi: () => cross([ARASHI], ['fast', 'twisty', 'rough', 'wet', 'snow'], BOTH, [0.62, 0.72], 3),
  parts: () => [GL, LJUNG, ARASHI].flatMap(parts),
  // What shields the car, at a pace where it gets hit.
  protection: () =>
    [
      [GL, 'sumpguard', 'strongrims'],
      [ARASHI, 'sumpguard2', 'strongrims2'],
    ].flatMap(([car, ...ids]) =>
      ['original', ...ids].flatMap((build) => (['fast', 'twisty', 'rough'] as const).map((place) => ({ car: car!, build, levels: build === 'original' ? {} : with_(car!, build), place, hands: 'trigger' as const, pace: 0.85, seeds: 8 }))),
    ),
};
const FILE = new URL('./buildDrives.json', import.meta.url);
type Saved = Record<string, Row[]>;

async function measure(names: string[]) {
  for (const name of names) {
    const plans = SETS[name]!();
    const t0 = Date.now();
    // A job a run, so that no core waits for another.
    const jobs = plans.flatMap((p, row) => Array.from({ length: p.seeds }, (_, k) => ({ row, job: { place: p.place, car: p.car, levels: p.levels, hands: p.hands, paces: [p.pace], seeds: [k + 1] } })));
    const results = await driveAll(jobs.map((j) => j.job));
    const rows = plans.map(({ seeds: _, ...p }, row): Row => ({ ...p, runs: jobs.flatMap((j, i) => (j.row === row ? results[i]!.flat() : [])).map((d) => ({ time: d.time && Math.round(d.time * 100) / 100, offs: d.offs, spin: Math.round(d.spin * 10) / 10, repair: d.repair, damage: Math.round(d.damage * 100) / 100 })) }));
    // Read again: another set may have been written meanwhile.
    const saved: Saved = { ...(existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Saved) : {}), [name]: rows };
    writeFileSync(FILE, `{\n${Object.entries(saved).map(([k, v]) => `"${k}": [\n${v.map((r) => JSON.stringify(r)).join(',\n')}\n]`).join(',\n')}\n}\n`);
    console.log(`${name}: ${jobs.length} runs in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f = (x: number, n = 1) => (Number.isFinite(x) ? x.toFixed(n) : '–');

function report() {
  const saved = JSON.parse(readFileSync(FILE, 'utf8')) as Saved;
  /** Per cent of stage time against `ref`, seed by seed where both finished, so that both made the same mistakes. */
  const gain = (r: Row, ref: Row) => r.runs.flatMap((d, i) => (d.time && ref.runs[i]?.time ? [Math.log(d.time / ref.runs[i]!.time!) * 100] : []));
  const same = (a: Row, b: Row) => a.car === b.car && a.place === b.place && a.hands === b.hands && a.pace === b.pace;

  console.log('| Car | Build | Price (kr) | Points, class | 0–100 (s) | Top (km/h) | Hard stops |\n| --- | --- | --- | --- | --- | --- | --- |');
  for (const [car, builds] of Object.entries(BUILDS))
    for (const [build, levels] of Object.entries(builds)) {
      const s = carSpecs(applyUpgrades(factory(car), levels));
      const c = carClass(car, levels);
      console.log(`| ${car} | ${build} | ${price(levels).toLocaleString('en')} | ${c.points}, class ${c.tier} | ${f(s.zeroTo100, 2)} | ${f(s.topSpeedKmh, 0)} | ${s.hardStops} |`);
    }

  for (const set of ['builds', 'arashi'] as const) {
    const rows = saved[set] ?? [];
    console.log(`\n## ${set}: by place\n\n| Car | Build | Controls | Place | Median (s) | Spread (s) | Finished | Off the road, per run | Wheelspin (%) | Repairs, median (kr) |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
    const calm = Math.min(...rows.map((r) => r.pace));
    for (const r of rows.filter((x) => x.pace === calm)) {
      const all = rows.filter((x) => same({ ...x, pace: r.pace }, r) && x.build === r.build).flatMap((x) => x.runs);
      const times = r.runs.flatMap((d) => d.time ?? []);
      console.log(`| ${r.car} | ${r.build} | ${r.hands} | ${r.place} | ${f(median(times))} | ${f(Math.max(...times) - Math.min(...times))} | ${all.filter((d) => d.time).length}/${all.length} | ${f(mean(all.map((d) => d.offs)))} | ${f(mean(all.map((d) => d.spin)))} | ${f(median(all.map((d) => d.repair)), 0)} |`);
    }
    console.log(`\n## ${set}: over all places\n\n| Car | Build | Controls | Pace | Against original (%) | Finished | Off the road, per run | Wheelspin (%) | Repairs, mean (kr) |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
    for (const r of rows.filter((x) => x.place === 'fast')) {
      const mine = rows.filter((x) => same({ ...x, place: r.place }, r) && x.build === r.build);
      const all = mine.flatMap((x) => x.runs);
      const gains = mine.flatMap((x) => gain(x, rows.find((y) => same(x, y) && y.build === 'original')!));
      console.log(`| ${r.car} | ${r.build} | ${r.hands} | ${r.pace} | ${f(mean(gains))} | ${all.filter((d) => d.time).length}/${all.length} | ${f(mean(all.map((d) => d.offs)))} | ${f(mean(all.map((d) => d.spin)))} | ${f(mean(all.map((d) => d.repair)), 0)} |`);
    }
  }

  const tyres = saved.tyres ?? [];
  console.log('\n## tyres\n\n| Car | Place | Points | Keys (%) | Trigger (%) | Finished, original → tyres |\n| --- | --- | --- | --- | --- | --- |');
  for (const r of tyres.filter((x) => x.build !== 'original' && x.hands === 'keys')) {
    const at = (hands: Hands, original = false) => tyres.find((x) => same(x, { ...r, hands }) && (x.build === 'original') === original)!;
    const done = (original: boolean) => BOTH.flatMap((h) => at(h, original).runs).filter((d) => d.time).length;
    console.log(`| ${r.car} | ${r.place} | ${carClass(r.car, {}).points} → ${carClass(r.car, r.levels).points} | ${f(mean(gain(at('keys'), at('keys', true))))} | ${f(mean(gain(at('trigger'), at('trigger', true))))} | ${done(true)} → ${done(false)} of 10 |`);
  }

  console.log('\n## protection\n\n| Car | Part | Finished | Repairs, mean (kr) | Damage, mean | Seconds against original |\n| --- | --- | --- | --- | --- | --- |');
  const hard = saved.protection ?? [];
  for (const r of hard.filter((x) => x.place === 'fast')) {
    const mine = hard.filter((x) => x.car === r.car && x.build === r.build);
    const all = mine.flatMap((x) => x.runs);
    const seconds = mine.flatMap((x) => x.runs.flatMap((d, i) => d.time && hard.find((y) => same(x, y) && y.build === 'original')!.runs[i]!.time ? [d.time - hard.find((y) => same(x, y) && y.build === 'original')!.runs[i]!.time!] : []));
    console.log(`| ${r.car} | ${r.build} | ${all.filter((d) => d.time).length}/${all.length} | ${f(mean(all.map((d) => d.repair)), 0)} | ${f(mean(all.map((d) => d.damage)), 2)} | ${f(mean(seconds), 2)} |`);
  }

  const single = saved.parts ?? [];
  console.log('\n## parts\n\n| Car | Part | Price (kr) | Points | Rough gravel (s) | Snow (s) | Seconds per 1,000 kr | Repairs (kr) |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of single.filter((x) => x.build && x.place === 'rough')) {
    const u = UPGRADES.find((x) => x.id === r.build)!;
    const before = u.requires?.at(-1) ?? '';
    const at = (place: Place, build: string) => single.find((x) => x.car === r.car && x.place === place && x.build === build)!;
    const seconds = (['rough', 'snow'] as const).map((place) => {
      const [a, b] = [at(place, r.build), at(place, before)];
      return mean(a.runs.flatMap((d, i) => (d.time && b.runs[i]!.time ? [d.time - b.runs[i]!.time!] : [])));
    });
    const repairs = (build: string) => mean((['rough', 'snow'] as const).flatMap((p) => at(p, build).runs.map((d) => d.repair)));
    const points = carClass(r.car, r.levels).points - carClass(r.car, at('rough', before).levels).points;
    console.log(`| ${r.car} | ${u.id} | ${u.price.toLocaleString('en')} | ${points > 0 ? '+' : ''}${points} | ${seconds.map((x) => f(x, 2)).join(' | ')} | ${f((-1000 * (seconds[0]! + seconds[1]!)) / 2 / u.price, 3)} | ${f(repairs(before), 0)} → ${f(repairs(r.build), 0)} |`);
  }
}

if (isMainThread) {
  const sets = process.argv.slice(2);
  if (sets.length) await measure(sets[0] === 'all' ? Object.keys(SETS) : sets);
  else report();
}
