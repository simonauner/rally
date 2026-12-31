import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { raceSpec } from './carClass';
import { levelsOf } from './career';
import { newProgress, type ChampionshipProgress, type Difficulty } from './championship';
import { CUP_PRIZES } from './cupPrizes';
import { CUP_DEFS, cupById, cupRestriction, type Cup } from './cupDefs';
import { isRaceSpec, type RaceSpec } from './garage';
import { HERITAGE } from './heritage';
import { attemptKey, markSettled, settledAttempt } from './logbook';
import { grantReward } from './rewards';

export { STOCK_PRIZE, MIDNIGHT_PRIZE } from './cupPrizes';

const catalogue = new Set(CARS.map(m => m.make().name));

export const visibleCups = (c: CareerState) => CUP_DEFS.filter(d =>
  d.id !== 'midnight-cup' || c.specialClaims?.includes(d.id));

export const cupAvailable = (c: CareerState, cup: Cup) => cup.id !== 'midnight-cup' || c.specialClaims?.includes(cup.id) ||
  (c.challenge?.id === cup.id && ['offered', 'opened', 'accepted'].includes(c.challenge.state));

/** Dealer suggestions and AI entries must qualify in their own right. */
export const factoryEntries = (cup: Cup) => [...catalogue].filter(car =>
  !cupRestriction(cup, raceSpec(car, levelsOf(car, { fitted: {} }))));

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
  if (difficulty === 'elite' || !cupAvailable(c, cup)) return null;
  const { car, parts } = selected.spec;
  const live = cupBuilds(c, cup, car).find(b => b.source === selected.source && b.name === selected.name);
  if (!live || live.reason || Object.keys(parts).length !== Object.keys(live.spec.parts).length ||
      !Object.entries(parts).every(([id, n]) => live.spec.parts[id] === n)) return null;
  const progress = newProgress(cup, car, seed, difficulty, live.spec);
  const field = factoryEntries(cup);
  // A converted car (e.g. the 240 GL turbo kit) is also a valid model for a rival.
  if (!field.includes(car)) field.push(car);
  progress.rivals!.forEach((r, i) => {
    if (!r.car || !field.includes(r.car)) r.car = field[((seed >>> 0) + i) % field.length]!;
  });
  return { ...progress, attemptId: 'cup-' + now.toString(36) + '-' + seed };
}

/** Cups settle on their own record. No championship wins, sponsor offers, medal payouts or streaks. */
export function finishCup(c: CareerState, p: ChampionshipProgress, place: number, total: number) {
  const cup = cupById(p.id);
  if (!Number.isInteger(place) || place < 1 || place > 8 || !Number.isFinite(total) || total <= 0) return c;
  if (!cup || !cupAvailable(c, cup) || !p.attemptId || !p.spec || p.spec.car !== p.car || !isRaceSpec(p.spec) || !c.garage[p.car] || settledAttempt(c, p) || cupRestriction(cup, p.spec)) return c;
  const previous = c.cupResults?.[cup.id];
  const best = previous && previous.best <= total ? previous : { best: total, car: p.car };
  const result = { ...best, place: Math.min(place, previous?.place ?? place) };
  const next = markSettled({ ...c, cupResults: { ...c.cupResults, [cup.id]: result } }, attemptKey(p));
  if (place !== 1) return next;
  const prize = CUP_PRIZES[cup.id];
  return grantReward(next, cup.id, prize.kind === 'heritage'
    ? { cosmetics: [{ car: p.car, id: HERITAGE }] }
    : prize.kind === 'cash' ? { cash: prize.cash } : {});
}
