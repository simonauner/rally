/** A dealer loan lives only in the current navigation. It never owns parts or enters a race. */
import type { SelectorView } from '../carSelect';
import type { CareerState } from '../account/protocol';
import { CARS, type CarModel } from '../physics/params';
import { applyUpgrades, levelsOf, type Tier } from './career';
import { carUnlocked } from './championship';

export type DealerOrigin = { page: 'dealer' } | { page: 'ladder'; car: string } | { page: 'champ'; id: string; tier: Tier };
export interface DealerReturn extends SelectorView {
  car: string;
  origin: DealerOrigin;
}

/** Recheck access after browsing or a sync. A works car gets the same built-in equipment as a new purchase. */
export function loanModel(career: CareerState, car: string): CarModel | null {
  const factory = CARS.find((m) => m.make().name === car);
  if (!factory || career.garage[car] || !carUnlocked(career, car)) return null;
  const parts = levelsOf(car, { fitted: {} });
  return { ...factory, make: () => applyUpgrades(factory.make(), parts) };
}
