import type { CareerState } from '../account/protocol';
import { devUnlock } from '../dev';
import { CAR_PRICES } from './career';

/** A player can save towards a locked model. The bookmark confers no ownership or access. */
export function toggleDreamCar(career: CareerState, car: string): CareerState {
  if (!Object.hasOwn(CAR_PRICES, car) || career.garage[car]) return career;
  if (career.dreamCar !== car) return { ...career, dreamCar: car };
  const { dreamCar, ...rest } = career;
  return rest;
}

/** Never store the quote. A negative balance is the amount still to save. */
export function dealerQuote(career: CareerState, car: string) {
  const price = devUnlock ? 0 : CAR_PRICES[car]!;
  return { price, balance: career.money - price };
}
