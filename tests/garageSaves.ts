/**
 * Careers as saved before parts could be owned without being fitted (format 4), and a car with everything the current
 * format holds. Shared by the garage's, the account's and the sync server's tests; described in docs/garage/02.md.
 */

import type { CareerState, OldCareerState } from '../src/account/protocol';
import { CAR_PAINTS } from '../src/career/paints';
import { buyUpgrade, carWith, newCareer, PAINTS, adjustUpgrade, buyPaint, fitPart } from '../src/career/career';
import { buyCosmetic, saveBuild, setLook, type Cosmetic } from '../src/career/garage';
import { CHAMPIONSHIPS, newProgress, type ChampionshipProgress } from '../src/career/championship';

export const GL = 'Kvarn 240 GL';
export const SORA = 'Sora 2.0 Turbo';
export const WORKS = 'Hoshi 2.0 4WD Rally';

export const SAVES = {
  /** Both rear diffs, a paint, and two adjustable parts away from their first setting. */
  bothDiffs: { money: 12_345, garage: { [GL]: { metres: 81_500, upgrades: { welded: 1, dampers: 3, lsd: 1, arb: 2 }, paint: PAINTS[3]!.color, rims: 0xf2f2ee } } },
  bothHandbrakes: { money: 500, garage: { [GL]: { upgrades: { handbrake1: 1, hydrohandbrake1: 1 } } } },
  /** Anti-lag with a blow-off valve, which it silences. */
  antilagAndValve: { money: 0, garage: { [SORA]: { upgrades: { bov: 1, antilag: 1, ecu: 2 } } } },
  /** A works car: only its settings are in the save, and its parts were never bought. */
  works: { money: 70_000, garage: { [WORKS]: { metres: 4000, upgrades: { centerdiff: 1, coilovers: 2 }, sponsorLivery: true } } },
} satisfies Record<string, OldCareerState>;

/** A championship in progress in the car with both diffs. It is saved beside the career (career/store.ts). */
export const ongoing = (): ChampionshipProgress => ({ ...newProgress(CHAMPIONSHIPS[0]!, GL, 7), repairs: 1500 });

/** A cosmetic as a catalogue would have it. */
export const FLAPS: Cosmetic = { id: 'mudflaps', slot: 'mudflaps', name: 'Stänkskydd', price: 700 };

/** The 240 with parts on and off it, settings, cosmetics, texts, colours and two saved builds. */
export function fullBuild(): CareerState {
  let c: CareerState = { ...newCareer(), money: 100_000, garage: { [GL]: { metres: 123_456, ...carWith(GL, ['lsd', 'exhaust']), factoryPaints: true } } };
  const then = (next: CareerState | string) => {
    if (typeof next === 'string') throw new Error(next);
    c = next;
  };
  then(buyUpgrade(c, GL, 'dampers'));
  then(adjustUpgrade(c, GL, 'dampers', 1));
  then(saveBuild(c, GL, 'Grus'));
  then(buyUpgrade(c, GL, 'welded'));
  then(adjustUpgrade(c, GL, 'dampers', 2));
  then(saveBuild(c, GL, 'Snö'));
  then(fitPart(c, GL, 'lsd'));
  then(buyPaint(c, GL, CAR_PAINTS[GL]!.own[1]!.color));
  then(buyCosmetic(c, GL, FLAPS));
  then(setLook(c, GL, { colors: { mudflaps: 0xc8141c }, texts: { number: '007', driver: 'Åsa Öberg' } }));
  // The history's times would differ from run to run.
  return { ...c, history: c.history!.map((e, i) => ({ ...e, at: i })) };
}
