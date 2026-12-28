/**
 * The stage leaderboards: one per stage and car class, under the same key as the stage record (recordKey), with the
 * account's best time, its car and its ghost. Shared with the sync server, which checks every run before it counts.
 * Pure logic without DOM.
 */

import { isDriverName, isRunTime, MAX_VALUE_LENGTH, recordKey, type BoardRun } from '../account/protocol';
import { CARS } from '../physics/params';
import type { StageDef } from '../physics/stage';
import { FULL_STAGES, STAGES } from '../physics/stages';
import { carClass, previousClass } from './carClass';
import { currentCarName, tierOf, TIERS, type Tier } from './career';
import { isRaceSpec } from './garage';
import { checkRun, traceOf, type RunVerdict } from './weekly';

/** Every game stage's leaderboard key in each class; own stages have none. */
const BOARDS = new Map<string, { stage: StageDef; tier: Tier }>(
  [...STAGES, ...FULL_STAGES].flatMap((stage) => TIERS.map((tier) => [recordKey(stage, tier), { stage, tier }] as const)),
);

/** The stage and class a leaderboard key stands for in this version of the game, or null. */
export const boardStage = (key: string) => BOARDS.get(key) ?? null;

/** The leaderboard of a stage in a class, or null for an own stage. */
export const boardKey = (stage: StageDef, tier: Tier) => (stage.id ? null : recordKey(stage, tier));

// Old clients sent no version. Only allow a rule 2 board when the
// server independently reproduces that class from the submitted build.
export function boardRules(car: string, tier: Tier, run: BoardRun): number | null {
  if (!run.parts) return tierOf(car) === tier ? 0 : null;
  const current = carClass(car, run.parts);
  if (current.tier === tier) return current.rules;
  if (run.rules === undefined || run.rules === 2) {
    const old = previousClass(car, run.parts);
    if (old.tier === tier) return old.rules;
  }
  return null;
}

const CAR_NAMES = new Set(CARS.map((m) => m.make().name));
const MAX_SPLITS = 20;

/**
 * Whether a run may go on the leaderboard: its shape (a name, a car whose parts put it in the board's class, splits within the time and a
 * ghost of a sane size), then checkRun on the path its ghost drove, so the ghost others race against is the run that
 * was checked.
 */
export function checkBoardRun(stage: StageDef, tier: Tier, run: unknown): RunVerdict | 'bad-run' {
  const r = run as BoardRun;
  if (typeof r !== 'object' || r === null) return 'bad-run';
  if (!isDriverName(r.name) || !isRunTime(r.time)) return 'bad-run';
  if (typeof r.car !== 'string') return 'bad-run';
  // A game opened before a car was renamed still sends its old name.
  const car = currentCarName(r.car);
  if (!CAR_NAMES.has(car)) return 'bad-run';
  // The class is worked out here from the parts, never taken from the run. Without parts it is the model's own.
  if (r.parts !== undefined && !isRaceSpec({ rules: 0, car, tier: tierOf(car), parts: r.parts })) return 'bad-run';
  if (boardRules(car, tier, r) === null) return 'bad-run';
  if (!Array.isArray(r.splits) || r.splits.length > MAX_SPLITS || !r.splits.every((s, i) => Number.isFinite(s) && s > (r.splits[i - 1] ?? 0) && s < r.time)) return 'bad-run';
  const g = r.ghost;
  if (typeof g !== 'object' || g === null || !(Number.isFinite(g.hz) && g.hz > 0 && g.hz <= 240)) return 'bad-run';
  if (!Array.isArray(g.frames) || g.frames.length % 7 || !g.frames.every(Number.isFinite)) return 'bad-run';
  if (JSON.stringify(g).length > MAX_VALUE_LENGTH) return 'bad-run';
  return checkRun(stage, tier, r.time, traceOf(g));
}
