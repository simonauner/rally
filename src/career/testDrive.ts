/** A dealer drive lives only in the current navigation. It never enters a race. */
import type { SelectorView } from '../carSelect';
import type { CareerState } from '../account/protocol';
import { CARS, type CarModel } from '../physics/params';
import { applyUpgrades, fittedLevels, levelsOf, UPGRADES, type Levels, type Tier } from './career';
import { carUnlocked } from './championship';

export type DealerOrigin = { page: 'dealer' } | { page: 'ladder'; car: string } | { page: 'champ'; id: string; tier: Tier };
export interface DealerReturn extends SelectorView {
  car: string;
  origin: DealerOrigin;
}

/** An invitation can take this factory specification after checking its own eligibility.
 * Keep the course, target and awards entirely outside the test track. */
export function factoryLoan(factory: CarModel) {
  const car = factory.make().name;
  const parts = levelsOf(car, { fitted: {} });
  const model = { ...factory, make: () => applyUpgrades(factory.make(), parts) };
  return { car, parts, model };
}

/** The catalogue names go through tn() at display time. */
export function equipment(career: CareerState, car: string) {
  const parts = career.garage[car] ? fittedLevels(career, car) : levelsOf(car, { fitted: {} });
  return UPGRADES.filter((part) => parts[part.id]).map((part) => part.name);
}

/** Recheck access after browsing or a sync. A works car gets the same built-in equipment as a new purchase. */
export function loanModel(career: CareerState, car: string): CarModel | null {
  const factory = CARS.find((m) => m.make().name === car);
  if (!factory || career.garage[car] || !carUnlocked(career, car)) return null;
  return factoryLoan(factory).model;
}

type DealerDrive = { model: CarModel; garage: false } | { model: CarModel; garage: true; parts: Levels };

/** A change of ownership invalidates a comparison.
 * The showroom supplies the look of a garage car from the same career snapshot. */
export function dealerDrive(career: CareerState, view: DealerReturn): DealerDrive | null {
  const candidate = loanModel(career, view.car);
  if (!candidate) return null;
  if (!view.driveReference) return { model: candidate, garage: false };
  const car = view.compare;
  if (!car || car === view.car || !!career.garage[car] !== view.compareOwned) return null;
  if (view.compareOwned) {
    const model = CARS.find((m) => m.make().name === car);
    return model ? { model, garage: true, parts: fittedLevels(career, car) } : null;
  }
  const model = loanModel(career, car);
  return model ? { model, garage: false } : null;
}

/** Navigation stores only the showroom view. A return from an invitation may also reopen this page. */
export function rememberDealer(view: DealerReturn, url: string) {
  history.replaceState({ dealer: view }, '', url);
}

export function takeDealerReturn(): DealerReturn | undefined {
  const view = history.state?.dealer;
  if (view) history.replaceState(null, '');
  return view;
}
