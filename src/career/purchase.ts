import type { CareerState } from '../account/protocol';
import { devUnlock } from '../dev';
import { CAR_PRICES } from './career';

/** Never store the quote. A negative balance is the amount still to save. */
export function dealerQuote(career: CareerState, car: string) {
  const price = devUnlock ? 0 : CAR_PRICES[car]!;
  return { price, balance: career.money - price };
}
