/** A winning car can be seen again without changing the garage or buying its parts. */
import type { Honours, WinningBuild } from '../account/logbook';
import { isText, type CareerState } from '../account/protocol';
import { carWith, currentCarName, fittedLevels, newCareer, type Levels } from './career';
import { bookOf, withBook } from './ledger';
import { NO_STATS } from './levels';

export const thresholds = { stars: 1, plaque: 5, badge: 10 } as const;

export function rename(c: CareerState, car: string, value: string): CareerState {
  const nickname = value.trim().normalize('NFC');
  if (!c.garage[car] || (nickname && !isText(nickname))) return c;
  return withBook(c, car, { ...bookOf(c, car), nickname: nickname || undefined });
}

export function eligible(c: CareerState, car: string, item: keyof Honours) {
  return (c.cars?.[car]?.wins ?? 0) >= thresholds[item];
}

export function toggleHonour(c: CareerState, car: string, item: keyof Honours): CareerState {
  const b = bookOf(c, car);
  if (!c.garage[car] || !eligible(c, car, item)) return c;
  return withBook(c, car, { ...b, honours: { ...b.honours, [item]: !b.honours?.[item] } });
}

export function captureVictory(c: CareerState, car: string, event: string, parts?: Levels): WinningBuild | undefined {
  const owned = c.garage[car];
  if (!owned) return;
  const { paint, rims, look, sponsorLivery } = owned;
  return {
    event, parts: parts ?? fittedLevels(c, car), paint, rims, look, sponsorLivery,
    sponsors: c.sponsors?.deals.map(d => d.name) ?? [],
    // The win being settled was not yet on the glass when the car raced.
    wins: Math.max(0, (c.cars?.[car]?.wins ?? 0) - 1), honours: c.logbooks?.[car]?.honours,
  };
}

/** A temporary showroom state. Resolve saved part IDs against today's catalogue and keep discontinued parts while their definitions exist. */
export function victoryPreview(model: string, v: WinningBuild): CareerState {
  const car = currentCarName(model);
  const { paint, rims, look, sponsorLivery } = v;
  const build = carWith(car, Object.keys(v.parts));
  const settings = Object.fromEntries(Object.entries(v.parts).map(([id, n]) => [id, n - 1]));
  const c: CareerState = {
    ...newCareer(),
    garage: { [car]: { ...build, settings, paint, rims, look, sponsorLivery } },
    sponsors: { deals: v.sponsors.map(name => ({ name, since: 0 })) },
    cars: { [car]: { ...NO_STATS, wins: v.wins } },
  };
  return withBook(c, car, { ...bookOf(c, car), honours: v.honours });
}
