import { decimal, t } from '../i18n';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { stageByName, type StageDef } from '../physics/stage';
import type { Weather } from '../physics/weather';
import type { CarDamage, ChampionshipDef } from './championship';
import type { Standing } from './rivals';

export interface EventRules {
  readonly version: 1;
  readonly eligibility: 'class' | 'masters' | 'ljung' | 'stock' | 'rwd' | 'turbo-2wd' | 'small' | 'vintage' | 'works' | '2wd';
  readonly scoring: 'total' | 'power';
  readonly weather: 'seeded' | 'demanding' | readonly Weather[];
  readonly service: 'between' | 'alternate' | 'none';
  readonly light?: 'night';
}

type Variants = Partial<Omit<EventRules, 'eligibility' | 'version'>>;
export const eventRules = (eligibility: EventRules['eligibility'], variants: Variants = {}): EventRules =>
  ({ version: 1, eligibility, scoring: 'total', weather: 'seeded', service: 'between', ...variants });

const standard = eventRules('class');
export const rulesOf = (def: ChampionshipDef) => def.rules ?? standard;

/** Only known configurations can be restored. Keep these v1 rules when adding a new version.
 * The calendar and the first two cups predate snapshots. */
export function validRules(def: ChampionshipDef, saved?: EventRules) {
  const rules = rulesOf(def);
  if (saved === undefined) return ['class', 'ljung', 'stock'].includes(rules.eligibility);
  if (!saved) return false;
  const weatherMatches = typeof rules.weather === 'string' ? saved.weather === rules.weather :
    Array.isArray(saved.weather) && saved.weather.length === rules.weather.length &&
    rules.weather.every((w, i) => saved.weather[i] === w);
  return weatherMatches && saved.version === rules.version && saved.eligibility === rules.eligibility &&
    saved.service === rules.service &&
    saved.scoring === rules.scoring && saved.light === rules.light;
}

/** Never change the road used by the regular calendar, the weekly challenge and free drive. */
export function eventStage(def: ChampionshipDef, leg: number): StageDef {
  const stage = stageByName(def.legs[leg]!)!;
  return rulesOf(def).light === 'night' ? { ...stage, light: 'night' } : stage;
}

/** Whether this is the championship's first stage at dusk, dawn or night. */
export const isFirstDark = (def: ChampionshipDef, leg: number) =>
  def.legs.findIndex((_, i) => (eventStage(def, i).light ?? 'day') !== 'day') === leg;

export function hasServiceBefore(def: ChampionshipDef, leg: number) {
  if (leg <= 0 || leg >= def.legs.length) return false;
  const service = rulesOf(def).service;
  return service === 'between' || (service === 'alternate' && leg % 2 === 0);
}

/** Distance from this start to the next service or finish, excluding today's stop. */
export function nextService(def: ChampionshipDef, leg: number) {
  let metres = 0;
  let end = leg;
  do {
    metres += STAGE_LENGTHS[def.legs[end]!]!;
    end++;
  } while (end < def.legs.length && !hasServiceBefore(def, end));
  return { km: metres / 1000, end, finish: end === def.legs.length };
}

const BONUS = 5;
const powerRule = () => t(
  `Snabbast på sista etappen får −${BONUS} s, även vid delad seger. Vid lika sluttid avgör sista etappen.`,
  `Fastest on the final stage earns −${BONUS} s, including ties. Final stage time breaks overall ties.`);

function conditions(def: ChampionshipDef) {
  const rules = rulesOf(def);
  const stages = rules.weather === 'demanding' ? def.legs.map((_, i) => eventStage(def, i)) : [];
  return [
    rules.light === 'night' && t('Natt på alla etapper', 'All stages at night'),
    stages.some(s => s.winter) && t('Snöfall och tö', 'Snowfall and thaw'),
    stages.some(s => !s.winter) && t('Regn och våta vägar', 'Rain and wet roads'),
  ].filter(Boolean);
}

export function rulesSummary(def: ChampionshipDef) {
  const rules = rulesOf(def);
  const service = rules.service === 'none' ? t('Ingen service', 'No service')
    : rules.service === 'alternate' ? t('Service efter varannan etapp', 'Service after every other stage')
    : t('Service mellan etapperna', 'Service between stages');
  return [...conditions(def), service, rules.scoring === 'power' ? powerRule() : t('Totaltid', 'Total time')].join(' · ');
}

/** Shown before the next start and again in the tent, while repairs are still possible. */
export function legBrief(def: ChampionshipDef, leg: number, damage?: CarDamage) {
  const rules = rulesOf(def);
  if (rules.service === 'between' && rules.scoring === 'total' && !rules.light && rules.weather === 'seeded') return '';
  const next = nextService(def, leg);
  const lastStop = hasServiceBefore(def, leg) && next.finish;
  const km = decimal(next.km);
  const damaged = damage?.lamps?.some(x => x > 0) || damage?.lightBar === 1;
  return [
    ...conditions(def),
    rules.eligibility === 'masters' && hasServiceBefore(def, leg) && eventStage(def, leg).light === 'night' &&
      t('Två nattetapper kvar. Kontrollera lyktorna!', 'Two night stages left. Check your lights!'),
    eventStage(def, leg).light === 'night' && damaged && t('Skadad belysning', 'Damaged lights'),
    rules.service !== 'between' && (lastStop ? t(`Sista service nu · ${km} km kvar`, `Last service now · ${km} km left`) : next.finish
      ? t(`${km} km till mål utan service`, `${km} km to the finish without service`)
      : t(`Nästa service efter etapp ${next.end} om ${km} km`, `Next service after stage ${next.end} in ${km} km`)),
    rules.scoring === 'power' && powerRule(),
  ].filter(Boolean).join(' · ');
}

export type EventStanding = Standing & { bonus?: number; place?: number };

/** Standings are ordinary elapsed times until the bonus stage is complete.
 * Compare the hundredths shown by the timing board. Equal totals and final stages share a place. */
export function scoreEvent(def: ChampionshipDef, completed: number, table: Standing[]): EventStanding[] {
  if (rulesOf(def).scoring !== 'power' || completed !== def.legs.length) return table;
  const fastest = Math.min(...table.map(s => Math.round(s.last * 100)));
  const ranked: EventStanding[] = table.map(s => {
    const last = Math.round(s.last * 100);
    const bonus = last === fastest ? BONUS : 0;
    return { ...s, last: last / 100, bonus, total: (Math.round(s.total * 100) - bonus * 100) / 100 };
  }).sort((a, b) => a.total - b.total || a.last - b.last);
  ranked.forEach((s, i) => {
    const prev = ranked[i - 1];
    s.place = prev && prev.total === s.total && prev.last === s.last ? prev.place : i + 1;
  });
  return ranked;
}
