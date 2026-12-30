import type { ChampionshipDef } from './championship';

/** The original championship format. A cup can narrow eligibility while keeping the route,
 * weather, damage, service and total-time rules. Missing on all existing championships. */
export interface EventRules {
  readonly version: 1;
  readonly eligibility: 'class' | 'ljung' | 'stock';
  readonly scoring: 'total';
  readonly weather: 'seeded';
  readonly service: 'between';
}

export const eventRules = (eligibility: EventRules['eligibility']): EventRules =>
  ({ version: 1, eligibility, scoring: 'total', weather: 'seeded', service: 'between' });

const standard = eventRules('class');
export const rulesOf = (def: ChampionshipDef) => def.rules ?? standard;

/** The first stage starts with a fresh car. The last stage ends at the finish. */
export const hasServiceBefore = (def: ChampionshipDef, leg: number) =>
  rulesOf(def).service === 'between' && leg > 0 && leg < def.legs.length;
