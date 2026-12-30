import type { CupId } from '../account/cupResults';
import type { CareerState } from '../account/protocol';

export const MIDNIGHT_PRIZE = 45000;
export const STOCK_PRIZE = 5000;

type CupPrize = { kind: 'cash'; cash: number } | { kind: 'heritage' } | { kind: 'paint' | 'rims'; name: string; color: number };

/** A claimed colour stays available for every compatible car, including later purchases. */
export const CUP_PRIZES: Record<CupId, CupPrize> = {
  'ljung-cup': { kind: 'heritage' },
  'stock-cup': { kind: 'cash', cash: STOCK_PRIZE },
  'rwd-cup': { kind: 'paint', name: 'Sladdorange', color: 0xff5b19 },
  'turbo-cup': { kind: 'rims', name: 'Turboröda fälgar', color: 0xd0182a },
  'small-cup': { kind: 'rims', name: 'Mintgröna fälgar', color: 0x66e4bc },
  'vintage-cup': { kind: 'paint', name: 'Rallyockra', color: 0xe9a33b },
  'works-cup': { kind: 'rims', name: 'Isblå fälgar', color: 0x99dbf9 },
  'midnight-cup': { kind: 'cash', cash: MIDNIGHT_PRIZE },
};

export function cupColours(c: CareerState, kind: 'paint' | 'rims') {
  return Object.entries(CUP_PRIZES).flatMap(([id, reward]) => reward.kind === kind && c.specialClaims?.includes(id)
    ? [{ name: reward.name, color: reward.color, level: 1 }] : []);
}
