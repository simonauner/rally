import type { CupId } from '../account/cupResults';
import { CARS } from '../physics/params';
import { peakHp } from './carClass';
import type { ChampionshipDef } from './championship';
import { applyUpgrades, levelsOf } from './career';
import { eventRules, rulesOf } from './eventRules';
import type { RaceSpec } from './garage';

export const LJUNG = 'Ljung 1600 S';
export type Cup = ChampionshipDef & { id: CupId };

export const CUP_DEFS: Cup[] = [
  { id: 'ljung-cup', name: 'Ljungpokalen', legs: ['Grinsbol', 'Åsterud baklänges'], pace: 0.985, rules: eventRules('ljung') },
  { id: 'stock-cup', name: 'Originalcupen', legs: ['Rannsjön', 'Stor-Jangen'], pace: 1, rules: eventRules('stock') },
  { id: 'rwd-cup', name: 'Bakvagnscupen', legs: ['Näs', 'Rickleån', 'Valsfäboda', 'Valsfäboda baklänges'], pace: 0.95, rules: eventRules('rwd', { service: 'alternate' }) },
  { id: 'turbo-cup', name: 'Turbopokalen', legs: ['Sundstorp', 'Niklasdamm', 'Broby'], pace: 0.97, rules: eventRules('turbo-2wd', { scoring: 'power' }) },
  { id: 'small-cup', name: 'Lättviktscupen', legs: ['Kärrsätter', 'Stora-Åsa'], pace: 0.985, rules: eventRules('small') },
  { id: 'vintage-cup', name: 'Veteranpokalen', legs: ['Håknäs', 'Västerbäck', 'Holmbäck'], pace: 0.95, rules: eventRules('vintage', { weather: 'demanding' }) },
  { id: 'works-cup', name: 'Fabriksmästarna', legs: ['Grinsbol–Åsterud', 'Larssäter–Stor-Jangen'], pace: 0.96, rules: eventRules('works', { service: 'none' }) },
  { id: 'midnight-cup', name: 'Midnattsjakten', legs: ['Södra Hulteby', 'Ämten', 'Lindås'], pace: 0.95, rules: eventRules('2wd', { service: 'none', light: 'night' }) },
];
export const cupById = (id: string) => CUP_DEFS.find(d => d.id === id);
export const isCup = (id: string): id is CupId => !!cupById(id);

const VINTAGE = new Set([LJUNG, 'Kvarn 240 GL', 'Kvarn 240 Turbo', 'Corbeau 5 1.6 GTi', 'Bayern 3 Sport']);
const WORKS = new Set([
  'Henry Mesa 2.0 4x4 Rally', 'Hoshi 2.0 4WD Rally', 'Volpe 2.0 Turbo 16V Rally', 'Brenner 5T Coupé Rally',
  'Sora II 2.0 Rally', 'Henry Lens 2.0 Rally', 'Corbeau 6 2.0 Rally',
]);
const models = new Map(CARS.map(m => [m.make().name, m]));
export const SMALL_MAX_KG = 1000;
export const SMALL_MAX_HP = 130;

export function cupSpecs({ car, parts }: RaceSpec) {
  const p = applyUpgrades(models.get(car)!.make(), parts);
  const drive = p.centerDiff ? 'awd' : p.frontShare === 1 ? 'fwd' : p.frontShare === 0 ? 'rwd' : 'awd';
  return { drive, turbo: !!p.engine.turbo, kg: Math.round(p.mass), hp: Math.round(peakHp(p)) };
}

export const smallRestriction = ({ kg, hp }: { kg: number; hp: number }) =>
  kg > SMALL_MAX_KG ? 'mass' : hp > SMALL_MAX_HP ? 'power' : null;

/** Judge the actual entered build, using the same whole kg and hp displayed at entry. */
export function cupRestriction(cup: Cup, spec: RaceSpec) {
  const { car, parts } = spec;
  if (!models.has(car)) return 'model';
  switch (rulesOf(cup).eligibility) {
    case 'ljung': return car === LJUNG ? null : 'model';
    case 'vintage': return VINTAGE.has(car) ? null : 'model';
    case 'works': return WORKS.has(car) ? null : 'model';
    case 'stock': {
      const factory = levelsOf(car, { fitted: {} });
      return Object.keys(parts).length === Object.keys(factory).length &&
        Object.entries(factory).every(([id, level]) => parts[id] === level) ? null : 'parts';
    }
    case 'rwd': return cupSpecs(spec).drive === 'rwd' ? null : 'rwd';
    case '2wd': return cupSpecs(spec).drive === 'awd' ? 'awd' : null;
    case 'turbo-2wd': {
      const { drive, turbo } = cupSpecs(spec);
      return drive === 'awd' ? 'awd' : turbo ? null : 'turbo';
    }
    case 'small': return smallRestriction(cupSpecs(spec));
    default: return 'model';
  }
}
