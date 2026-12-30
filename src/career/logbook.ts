import type { CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import type { Award } from './achievements';
import { peakHp } from './carClass';
import { applyUpgrades, fittedLevels, type serviceBill } from './career';
import { championshipById, championshipKm, difficultyOf, raceTier, type ChampionshipDef, type ChampionshipProgress } from './championship';
import type { FinishStory } from './drama';
import { bookOf, withBook } from './ledger';
import { captureVictory } from './memories';
import { recordRivalMeetings } from './rivals';

const factory = new Map(CARS.map(m => { const p = m.make(); return [p.name, p]; }));

/** Read actual engine settings, including a milder choice than the one used for classification. */
export function horsepower(c: CareerState, car: string) {
  const model = factory.get(car);
  return model ? Math.round(peakHp(applyUpgrades(model, fittedLevels(c, car)))) : 0;
}

/** Called only when committing, never for a preview or a loan. Pin old history before it rolls off. */
export function rememberBuilds(c: CareerState): CareerState {
  for (const car of Object.keys(c.garage)) {
    const b = bookOf(c, car);
    const hp = horsepower(c, car);
    if (!c.logbooks?.[car] || hp > b.hp) c = withBook(c, car, { ...b, hp: Math.max(hp, b.hp) });
  }
  return c;
}

export const attemptKey = (p: ChampionshipProgress) => p.attemptId ?? (p.id + '-' + ((p.seed ?? 0) >>> 0));
export const settledAttempt = (c: CareerState, p: ChampionshipProgress) => !!c.settledAttempts?.includes(attemptKey(p));

function markSettled(c: CareerState, attempt: string): CareerState {
  return { ...c, settledAttempts: [...(c.settledAttempts ?? []), attempt].slice(-32) };
}

/** A confirmed retirement ends a run of victories without adding a classified finish. */
export function retireEntry(c: CareerState, p: ChampionshipProgress): CareerState {
  if (settledAttempt(c, p)) return c;
  const b = bookOf(c, p.car);
  return markSettled(withBook(c, p.car, { ...b, firstEvent: b.firstEvent ?? championshipById(p.id)?.name, retired: b.retired + 1, streak: 0 }), attemptKey(p));
}

/** Shared, transient facts. Save only the summaries each consumer needs. */
export function finishFacts(def: ChampionshipDef, p: ChampionshipProgress, times: number[], story: FinishStory,
  prize: number, bonus: number, bill: ReturnType<typeof serviceBill>, awards: Award[]) {
  return {
    kind: 'championship' as const, attempt: attemptKey(p), id: def.id, name: def.name, car: p.car,
    tier: raceTier(p), difficulty: difficultyOf(p), spec: p.spec, km: championshipKm(def), times, rivals: p.rivals!,
    ...story, place: story.positions.at(-1)!, prize, bonus, bill, repairs: p.repairs ?? 0, awards,
  };
}

export function recordFinish(c: CareerState, facts: ReturnType<typeof finishFacts>): CareerState {
  const { car, attempt, name: event, margin, comeback, tier, difficulty, place } = facts;
  if (c.settledAttempts?.includes(attempt)) return c;
  const b = { ...bookOf(c, car) };
  b.streak = place === 1 ? b.streak + 1 : 0;
  b.longest = Math.max(b.longest, b.streak);
  if (place === 1) {
    b.firstWin ??= event;
    if (!b.victories?.[tier]) {
      const build = captureVictory(c, car, event, facts.spec?.parts);
      if (build) b.victories = { ...b.victories, [tier]: build };
    }
    const key = tier + '-' + difficulty;
    if (!b.firstWins[key]) b.firstWins = { ...b.firstWins, [key]: event };
    const value = Math.abs(margin);
    if (!b.closest || value < b.closest.value) b.closest = { event, value };
    if (!b.widest || value > b.widest.value) b.widest = { event, value };
  }
  if (comeback > (b.comeback?.value ?? 0)) b.comeback = { event, value: comeback };
  return recordRivalMeetings(markSettled(withBook(c, car, b), attempt), facts);
}
