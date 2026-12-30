/**
 * The weekly challenge: the same stage, factory car and weather for everyone during a week, with a shared
 * leaderboard on the sync server. The placing pays out to the career once the week is over. Pure logic without DOM.
 */

import type { CareerState } from '../account/protocol';
import { CARS, type CarModel } from '../physics/params';
import { hashText, mix, rng } from '../physics/rng';
import { STAGE_CORRIDOR, STAGES, type StageDef } from '../physics/stage';
import { rollWeather, type Weather } from '../physics/weather';
import type { GhostData } from '../physics/ghost';
import { currentCarName, logged, stageTargets, type Tier } from './career';

export interface WeeklyChallenge {
  week: number;
  stage: StageDef;
  /** A factory car without upgrades, so everyone drives the same; any class, owned or not. */
  model: CarModel;
  weather: Weather;
}

/**
 * From this week (2026-12-07) the stage and car are drawn by name, and the weather from a mixed seed. The weeks
 * before it were drawn by place in the lists, from a seed whose weeks followed each other in a pattern; they stay
 * as they were.
 */
const NAMED_WEEK = 2970;
/** From this week (2026-12-28) it can also be overcast or have wet roads outside winter; the weeks before keep their clear weather. */
const CLOUDED_WEEK = 2973;
/** From 2026-12-28, exclude night stages, fog and thaw. Earlier results keep their original conditions. */
const RESTRICTED_WEEK = 2973;

/**
 * The stages and cars added since 2026-12-01, by name, each with the first week it can be drawn: the week after its
 * release (weekOf), so that a release never changes a week under way. tests/career.test.ts fails for one missing here.
 */
export const JOINED: Record<string, number> = {
  Kråksten: 2970,
  Fålludden: 2970,
  Stocksjö: 2970,
  Olofslund: 2970,
  Svenstorp: 2970,
  Samuelstorp: 2970,
  'Samuelstorp baklänges': 2970,
  Kärrsätter: 2970,
  'Stora-Åsa': 2970,
  Vikmanstorp: 2970,
  Vinsätter: 2970,
  'Vinsätter baklänges': 2970,
  'Corbeau 5 1.6 GTi': 2970,
  'Henry Mesa 2.0 4x4 Rally': 2971,
  'Hoshi 2.0 4WD Rally': 2971,
  'Arashi III 2.0 Turbo': 2971,
  'Kaze 1.8 R': 2971,
  'Bayern 3 Sport': 2971,
  'Nami 1.6 Roadster': 2972,
  // Not released (see CARS): never drawn, so that the game's builds and the sync server draw the same. Give each its week then.
  'Sora II 2.0 Rally': Infinity,
  'Henry Lens 2.0 Rally': Infinity,
  'Corbeau 6 2.0 Rally': Infinity,
};

/** The cars the weeks drawn by place picked from, in their order then, so reordering the dealer never changes those weeks. */
const PLACED_CARS = [
  'Kvarn 240 GL',
  'Kvarn 240 Turbo',
  'Ljung 1600 S',
  'Ljung 2000 16V',
  'Henry 1800 RS',
  'Henry 2.0 Turbo 4x4',
  'Hoshi 2.0 4WD',
  'Volpe 2.0 Turbo 16V Rally',
  'Brenner 5T Coupé Rally',
  'Sora 2.0 Turbo',
];

/** Cars renamed after they could be drawn by name, scored under the name they had then so the weeks drawn keep their car. */
const DRAWN_AS: Record<string, string> = {
  'Volpe 2.0 Turbo 16V Rally': 'Volpe 2.0 Turbo 16V',
  'Brenner 5T Coupé Rally': 'Brenner 5T Coupé',
  'Corbeau 5 1.6 GTi': 'Corbeau 1.6 GT',
  'Henry Mesa 2.0 Turbo 4x4': 'Henry 2.0 Turbo 4x4',
  'Henry Mesa 2.0 4x4 Rally': 'Henry 2.0 4x4 Rally',
};

/** The one whose name scores lowest in the week. Another one in the list changes the draw only by scoring lower still. */
function draw<T>(list: T[], week: number, name: (x: T) => string): T {
  const score = (x: T) => hashText(`${week} ${name(x)}`);
  return list.reduce((best, x) => (score(x) < score(best) ? x : best));
}

/** The week's challenge; the week number alone decides it, so every player gets the same. */
export function weeklyChallenge(week: number): WeeklyChallenge {
  const joined = (name: string) => (JOINED[name] ?? 0) <= week;
  const restricted = week >= RESTRICTED_WEEK;
  const stages = STAGES.filter((s) => joined(s.name) && (!restricted || s.light !== 'night'));
  const cars = CARS.filter((m) => joined(m.make().name));
  const named = week >= NAMED_WEEK;
  const r = rng(named ? mix(week * 7919 + 13) : week * 7919 + 13);
  r();
  // Both taken also when the draw is by name, so the weather keeps its place in the sequence.
  const [forStage, forCar] = [r(), r()];
  const stage = named ? draw(stages, week, (s) => s.name) : stages[Math.floor(forStage * stages.length)]!;
  // The weeks drawn by place had eleven cars; the last of them has since left the game.
  const placed = PLACED_CARS[Math.floor(forCar * 11)] ?? PLACED_CARS[0];
  const model = named ? draw(cars, week, (m) => DRAWN_AS[m.make().name] ?? m.make().name) : CARS.find((m) => m.make().name === currentCarName(placed))!;
  const weather = rollWeather(stage, r());
  if (restricted && (weather === 'fog' || weather === 'thaw')) return { week, stage, model, weather: 'overcast' };
  const kept = week >= CLOUDED_WEEK || stage.winter || weather === 'rain' || weather === 'fog';
  return { week, stage, model, weather: kept ? weather : 'clear' };
}

/** What a placing pays: the podium most, the top ten something extra, and everyone who took part a little. */
export const weeklyPrize = (place: number) => [10000, 7000, 5000][place - 1] ?? (place <= 10 ? 3000 : 1500);

/**
 * The career after last week's result is settled: prize money if the player took part, and the week marked
 * as paid either way so it is only settled once.
 * shortcut: only the week just ended is settled; a player who stays away longer misses older results.
 */
export function settleWeek(career: CareerState, week: number, you: { place: number; time: number } | null, count: number, at = Date.now()): CareerState {
  const paid = { ...career, weeklyPaid: week };
  if (!you) return paid;
  const c = weeklyChallenge(week);
  const amount = weeklyPrize(you.place);
  return logged(
    { ...paid, money: paid.money + amount },
    { kind: 'stage', name: 'Veckans utmaning', car: c.model.make().name, time: you.time, medal: `${you.place}:a av ${count}`, amount },
    at,
  );
}

/** Samples per second in the run's trace: enough to follow the road, small enough to send (about 5 kB for a stage). */
export const TRACE_HZ = 4;
/** The fastest a run may be, as a share of the class's gold time; a good driver reaches about 0.7 in a factory car (the autopilot about 1.0). */
const MIN_SHARE = 0.5;
/** The most the trace may advance along the road per second (m/s), well above any car's top speed. */
const MAX_PACE = 70;

/**
 * The run's path for the server: x and z in decimetres at TRACE_HZ, each as the change from the sample before. The
 * frame nearest each sample's time is taken, so a ghost recorded at 10 Hz (a whole special stage) gives the same rate.
 */
export function traceOf(ghost: GhostData): number[] {
  const out: number[] = [];
  let px = 0;
  let pz = 0;
  for (let k = 0, i = 0; (i = Math.round((k * ghost.hz) / TRACE_HZ)) * 7 < ghost.frames.length; k++) {
    const x = Math.round(ghost.frames[i * 7]! * 10);
    const z = Math.round(ghost.frames[i * 7 + 2]! * 10);
    out.push(x - px, z - pz);
    px = x;
    pz = z;
  }
  return out;
}

export type RunVerdict = 'ok' | 'too-fast' | 'bad-trace';

/**
 * Whether a submitted run is plausible: not faster than the class allows, and a trace that lasts as long as the time,
 * stays by the road from the start to the finish and never advances faster than a car can drive. The road is the
 * stage's points (about 20 m apart), so the server does not have to build the whole stage.
 * shortcut: a trace made up from the stage's own points at a believable pace passes; validate inputs by
 * replaying the physics if that happens.
 */
export function checkRun(stage: StageDef, tier: Tier, time: number, trace: unknown): RunVerdict {
  const gold = stageTargets(stage.name, tier)?.[0];
  if (gold !== undefined && time < gold * MIN_SHARE) return 'too-fast';
  if (!Array.isArray(trace) || trace.length % 2 || !trace.every((v) => Number.isInteger(v))) return 'bad-trace';
  const n = trace.length / 2;
  if (Math.abs(n - (Math.floor(time * TRACE_HZ) + 1)) > 2) return 'bad-trace';
  const pts = stage.points;
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const finish = along.at(-1)! - (stage.runout ?? 80);
  let x = 0;
  let z = 0;
  let seg = 0;
  let reached = 0;
  for (let k = 0; k < n; k++) {
    x += (trace[2 * k] as number) / 10;
    z += (trace[2 * k + 1] as number) / 10;
    // The nearest segment near the previous one: a little back (recovering onto the road) and further ahead.
    let best = Infinity;
    let at = 0;
    const from = Math.max(0, seg - 5);
    const to = Math.min(pts.length - 1, seg + 15);
    for (let i = from; i < to; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const u = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2));
      const d = Math.hypot(x - a.x - u * dx, z - a.z - u * dz);
      if (d < best) {
        best = d;
        seg = i;
        at = along[i]! + u * Math.sqrt(len2);
      }
    }
    if (best > STAGE_CORRIDOR + 5) return 'bad-trace';
    if (k === 0 ? at > 60 : at - reached > MAX_PACE / TRACE_HZ + 20) return 'bad-trace';
    reached = Math.max(reached, at);
  }
  return reached >= finish - 60 ? 'ok' : 'bad-trace';
}
