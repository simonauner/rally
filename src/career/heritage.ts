import type { CareerState } from '../account/protocol';
import type { Livery } from '../physics/params';
import { LJUNG } from './cupDefs';
import { setLook } from './garage';

export const HERITAGE = 'ljung-heritage';

/** Cream, twin offset roof stripes and a rising two-tone belt on the doors. */
const LIVERY: Livery = {
  paint: 0xffefcb,
  bands: [
    { color: '#b72923', top: 0.53, bottom: 0.73, rise: 0.32 },
    { color: '#e18a1c', top: 0.76, bottom: 0.85, rise: 0.32 },
  ],
  stripes: [{ color: '#b72923', x: 0.22, w: 0.14 }, { color: '#e18a1c', x: 0.33, w: 0.045 }],
  sponsor: { name: 'LJUNG', fg: '#ffefcb', bg: '#b72923' },
};

export const hasHeritage = (c: CareerState, car: string) => car === LJUNG &&
  (c.cupResults?.['ljung-cup']?.place === 1 || !!c.garage[car]?.cosmetics?.includes(HERITAGE));

export const heritageLivery = (c: CareerState, car: string) =>
  hasHeritage(c, car) && c.garage[car]?.look?.items?.livery === HERITAGE ? LIVERY : undefined;

/** The trophy survives a sale. Restore just its cosmetic entitlement on repurchase. */
export function toggleHeritage(c: CareerState, car: string) {
  const owned = c.garage[car];
  if (!owned || !hasHeritage(c, car)) return 'unknown';
  const cosmetics = [...new Set([...(owned.cosmetics ?? []), HERITAGE])];
  const next = { ...c, garage: { ...c.garage, [car]: { ...owned, cosmetics } } };
  return setLook(next, car, { items: { livery: heritageLivery(c, car) ? null : HERITAGE } });
}
