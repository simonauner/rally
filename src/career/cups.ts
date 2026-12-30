import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { raceSpec } from './carClass';
import { levelsOf } from './career';
import { newProgress, type ChampionshipProgress, type Difficulty } from './championship';
import { cupById, cupRestriction, type Cup } from './cupDefs';
import { isRaceSpec, type RaceSpec } from './garage';
import { HERITAGE } from './heritage';
import { attemptKey, markSettled, settledAttempt } from './logbook';
import { grantReward } from './rewards';

export const STOCK_PRIZE = 5000;

const catalogue = new Set(CARS.map(m => m.make().name));

/** Selection is a projection. Never fit a build or strip the garage car for a cup. */
export function cupBuilds(c: CareerState, cup: Cup, car: string) {
  const owned = c.garage[car];
  if (!owned || !catalogue.has(car)) return [];
  const choice = (source: 'current' | 'factory' | 'saved', spec: RaceSpec, name?: string) =>
    ({ source, spec, name, reason: isRaceSpec(spec) ? cupRestriction(cup, spec) : 'invalid' as const });
  return [
    choice('current', raceSpec(car, levelsOf(car, owned))),
    ...(owned.builds ?? []).map(b => choice('saved', raceSpec(car, levelsOf(car, b)), b.name)),
    choice('factory', raceSpec(car, levelsOf(car, { fitted: {} }))),
  ];
}

/** Recheck the selected build against the current garage after the tyre menu and any sync. */
export function cupEntry(c: CareerState, cup: Cup, selected: ReturnType<typeof cupBuilds>[number], difficulty: Difficulty, seed: number, now: number) {
  const { car, parts } = selected.spec;
  const live = cupBuilds(c, cup, car).find(b => b.source === selected.source && b.name === selected.name);
  if (!live || live.reason || Object.keys(parts).length !== Object.keys(live.spec.parts).length ||
      !Object.entries(parts).every(([id, n]) => live.spec.parts[id] === n)) return null;
  return { ...newProgress(cup, car, seed, difficulty, live.spec), attemptId: 'cup-' + now.toString(36) + '-' + seed };
}

/** Cups settle on their own record. No championship wins, sponsor offers, medal payouts or streaks. */
export function finishCup(c: CareerState, p: ChampionshipProgress, place: number, total: number) {
  const cup = cupById(p.id);
  if (!Number.isInteger(place) || place < 1 || place > 8 || !Number.isFinite(total) || total <= 0) return c;
  if (!cup || !p.attemptId || !p.spec || p.spec.car !== p.car || !isRaceSpec(p.spec) || !c.garage[p.car] || settledAttempt(c, p) || cupRestriction(cup, p.spec)) return c;
  const previous = c.cupResults?.[cup.id];
  const best = previous && previous.best <= total ? previous : { best: total, car: p.car };
  const result = { ...best, place: Math.min(place, previous?.place ?? place) };
  const next = markSettled({ ...c, cupResults: { ...c.cupResults, [cup.id]: result } }, attemptKey(p));
  if (place !== 1) return next;
  return grantReward(next, cup.id, cup.id === 'ljung-cup'
    ? { cosmetics: [{ car: p.car, id: HERITAGE }] }
    : { cash: STOCK_PRIZE });
}
