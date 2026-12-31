import type { ChampionshipDef } from './championship';
import { eventRules } from './eventRules';

/** Kept outside the regular calendar. Pairs end in a service stop or the finish. */
export const MASTERS: ChampionshipDef = {
  id: 'masters', name: 'Mästarfinalen', pace: 0.94,
  legs: [
    'Kråksten', 'Grinsbol',
    'Lindås', 'Bockhammar–Rönningen',
    'Grönlund–Backarna', 'Holmbäck',
    'Näs', 'Flarkån',
    'Trollberget', 'Trollberget baklänges',
  ],
  rules: eventRules('masters', {
    service: 'alternate',
    weather: ['overcast', 'rain', 'wetClear', 'clear', 'clear', 'rain', 'snowfall', 'overcast', 'clear', 'clear'],
  }),
};
