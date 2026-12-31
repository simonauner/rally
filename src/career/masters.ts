import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { fittedLevels, TIERS, tierOf, type Tier } from './career';
import { raceSpec } from './carClass';
import { CHAMPIONSHIPS, finishedCount, hasWon, newProgress, type ChampionshipDef, type ChampionshipProgress, type Difficulty } from './championship';
import { validRules } from './eventRules';
import { isRaceSpec } from './garage';
import { attemptKey, markSettled, settledAttempt } from './logbook';
import { MASTERS } from './mastersDef';
import { grantReward } from './rewards';
import { RIVAL_COUNT, standings } from './rivals';

export const MASTERS_PODIUM = 25000;
export const MASTERS_TROPHY = 'masters-trophy';
export const MASTERS_QUALIFIED = 'masters-qualified';

/** Count each long route once, even across classes and difficulties. The class 4
 * win can be one of the two. Older histories may only have a model and a place. */
export function qualification(c: CareerState) {
  const wins = c.history?.filter(h => h.kind === 'championship' && h.place === 1);
  const won = (d: ChampionshipDef, tier: Tier) =>
    hasWon(c, d, tier) || finishedCount(c, d, tier).won > 0 ||
    !!wins?.some(h => h.name === d.name && (h.tier ?? (h.car && tierOf(h.car))) === tier);
  // Once confirmed, keep qualification even if a legacy win rolls out of the history.
  const confirmed = !!c.specialClaims?.includes(MASTERS_QUALIFIED);
  const class4 = confirmed || CHAMPIONSHIPS.some(d => won(d, 4));
  const long = CHAMPIONSHIPS.filter(d => d.long && TIERS.some(k => won(d, k))).length;
  return { class4, long: confirmed ? Math.max(long, 2) : long, qualified: confirmed || (class4 && long >= 2) };
}

export function celebrateQualification(c: CareerState) {
  return qualification(c).qualified ? grantReward(c, MASTERS_QUALIFIED, {}) : c;
}

/** Qualification belongs to the driver. Race whatever is in the garage against its actual class. */
export function mastersEntry(c: CareerState, car: string, difficulty: Difficulty, seed: number, now: number): ChampionshipProgress | null {
  if (difficulty === 'elite' || !qualification(c).qualified || !c.garage[car] || !CARS.some(m => m.make().name === car)) return null;
  const spec = raceSpec(car, fittedLevels(c, car));
  if (!isRaceSpec(spec)) return null;
  return { ...newProgress(MASTERS, car, seed, difficulty, spec, c.rivalHistory), attemptId: 'masters-' + now.toString(36) + '-' + seed };
}

/** The final stage has just been timed for the field. The player's previous legs are still in p.
 * No normal championships, sponsors, XP or invitation counters are credited. */
export function finishMasters(c: CareerState, p: ChampionshipProgress, last: number): CareerState {
  const n = MASTERS.legs.length;
  if (p.id !== MASTERS.id || !p.attemptId || settledAttempt(c, p) || !qualification(c).qualified ||
    !validRules(MASTERS, p.rules) || !p.spec || !isRaceSpec(p.spec) || p.spec.car !== p.car || !c.garage[p.car] ||
    p.leg !== n - 1 || p.times.length !== p.leg || p.rivals?.length !== RIVAL_COUNT ||
    p.rivals.some(r => r.times.length !== n) || !Number.isFinite(last) || last <= 0) return c;
  const table = standings(p.rivals, [...p.times, last]);
  const place = table.findIndex(row => row.player) + 1;
  const time = table[place - 1]!.total;
  const best = c.masters;
  const masters = best && (best.place < place || best.place === place && best.time <= time)
    ? best : { place, time, car: p.car, tier: p.spec.tier };
  let next = markSettled({ ...c, masters }, attemptKey(p));
  if (place === 1) next = grantReward(next, MASTERS_TROPHY, {});
  if (place <= 3) next = grantReward(next, 'masters-podium', { cash: MASTERS_PODIUM });
  return next;
}
