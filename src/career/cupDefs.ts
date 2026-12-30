import type { CupId } from '../account/cupResults';
import type { ChampionshipDef } from './championship';
import { levelsOf } from './career';
import { eventRules, rulesOf } from './eventRules';
import type { RaceSpec } from './garage';

export const LJUNG = 'Ljung 1600 S';
export type Cup = ChampionshipDef & { id: CupId };

export const CUP_DEFS: Cup[] = [
  { id: 'ljung-cup', name: 'Ljungpokalen', legs: ['Grinsbol', 'Åsterud baklänges'], pace: 0.985, rules: eventRules('ljung') },
  { id: 'stock-cup', name: 'Originalcupen', legs: ['Rannsjön', 'Stor-Jangen'], pace: 1, rules: eventRules('stock') },
];
export const cupById = (id: string) => CUP_DEFS.find(d => d.id === id);
export const isCup = (id: string): id is CupId => !!cupById(id);

/** Stock means all factory parts on the settings supplied. Paint, wheels, crew and decor are independent. */
export function cupRestriction(cup: Cup, { car, parts }: RaceSpec): 'model' | 'parts' | null {
  if (rulesOf(cup).eligibility === 'ljung') return car === LJUNG ? null : 'model';
  const factory = levelsOf(car, { fitted: {} });
  return Object.keys(parts).length === Object.keys(factory).length &&
    Object.entries(factory).every(([id, level]) => parts[id] === level) ? null : 'parts';
}
