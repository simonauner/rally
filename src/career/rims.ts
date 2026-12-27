/**
 * Rims from other cars, bought once per car and only for looks: the catalogue, which car can wear which, and what the
 * garage calls to show, buy and fit them. Saved as a cosmetic (garage.ts) in the place 'rim'. The rims' colour
 * (OwnedCar.rims) and the light and reinforced rims (UPGRADES) are chosen apart from it. How to call it, and why some
 * rims are left out, is in docs/garage/08b.md.
 */

import type { CareerState } from '../account/protocol';
import { CARS, type CarModel } from '../physics/params';
import { isWorks, type BuyResult, type Quote } from './career';
import { buyCosmetic, cosmeticQuote, setLook, type Cosmetic } from './garage';
import { levelLock, saleLevel } from './levels';

type Body = CarModel['body'];

/** The place on the car (Look.items). */
const SLOT = 'rim';

/** Each rim's saved id, which never changes, and its price for a set of four, in every class. */
const RIMS: Record<Body, { id: string; price: number }> = {
  kvarn240: { id: 'rim-kvarn240', price: 800 },
  corbeauGt: { id: 'rim-corbeau-gt', price: 1200 },
  nami16: { id: 'rim-nami16', price: 1500 },
  ljung1600: { id: 'rim-ljung1600', price: 1800 },
  kvarn240Turbo: { id: 'rim-kvarn240-turbo', price: 2000 },
  henryTurbo4x4: { id: 'rim-henry-turbo4x4', price: 2200 },
  bayern3: { id: 'rim-bayern3', price: 2800 },
  kaze18r: { id: 'rim-kaze18r', price: 3000 },
  arashiTurbo: { id: 'rim-arashi-turbo', price: 3000 },
  hoshi4wd: { id: 'rim-hoshi4wd', price: 3200 },
  volpeTurbo: { id: 'rim-volpe-turbo', price: 3500 },
  soraTurbo: { id: 'rim-sora-turbo', price: 4000 },
  brenner5t: { id: 'rim-brenner5t', price: 4000 },
  henryHatch: { id: 'rim-henry-hatch', price: 4500 },
  corbeauRally: { id: 'rim-corbeau-rally', price: 4800 },
  soraRally: { id: 'rim-sora-rally', price: 5000 },
};

/** The rims each road car can wear, clear of its brakes with every brake part fitted (tests/rims.test.ts measures it). A car missing here has only its own. */
const FITS: Partial<Record<Body, readonly Body[]>> = {
  kvarn240: ['corbeauGt', 'nami16', 'ljung1600', 'kvarn240Turbo', 'henryTurbo4x4', 'bayern3', 'kaze18r', 'arashiTurbo', 'hoshi4wd', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
  kvarn240Turbo: ['kvarn240'],
  ljung1600: ['kvarn240', 'corbeauGt', 'nami16', 'kvarn240Turbo', 'henryTurbo4x4', 'bayern3', 'arashiTurbo', 'hoshi4wd', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
  corbeauGt: ['kvarn240', 'nami16', 'kvarn240Turbo', 'henryTurbo4x4', 'kaze18r', 'arashiTurbo', 'hoshi4wd', 'volpeTurbo', 'brenner5t', 'henryHatch', 'soraRally'],
  nami16: ['kvarn240', 'henryTurbo4x4', 'bayern3', 'kaze18r', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
  kaze18r: ['kvarn240', 'kvarn240Turbo', 'henryTurbo4x4', 'brenner5t'],
  bayern3: ['corbeauGt', 'nami16', 'henryTurbo4x4', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'soraRally'],
  henryTurbo4x4: ['kvarn240', 'kvarn240Turbo', 'kaze18r', 'brenner5t'],
  hoshi4wd: ['kvarn240', 'corbeauGt', 'nami16', 'ljung1600', 'kvarn240Turbo', 'henryTurbo4x4', 'bayern3', 'kaze18r', 'arashiTurbo', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
  soraTurbo: ['kvarn240', 'nami16', 'kvarn240Turbo', 'henryTurbo4x4', 'bayern3', 'hoshi4wd', 'volpeTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
  arashiTurbo: ['kvarn240', 'corbeauGt', 'nami16', 'kvarn240Turbo', 'henryTurbo4x4', 'kaze18r', 'hoshi4wd', 'volpeTurbo', 'soraTurbo', 'brenner5t', 'henryHatch', 'corbeauRally', 'soraRally'],
};

const bodyOf = (car: string) => CARS.find((m) => m.make().name === car)?.body;
/** The rims the car can wear besides its own. None for a works car, which can share its model with a road car. */
const fitting = (car: string): readonly Body[] => (isWorks(car) ? [] : (FITS[bodyOf(car)!] ?? []));

/** A choice in the garage's list of rims. */
export interface RimOffer {
  /** What takeRim is given; null = the car's own rims. */
  id: string | null;
  /** For CarModel.rim, to show them on the car. */
  rim: Body;
  /** The car they come from. */
  donor: string;
  /** What they cost now, after the sponsor's discount; nothing for the car's own and those bought before. */
  quote: Quote;
  owned: boolean;
  worn: boolean;
  /** The works cars' rims, until the car's level opens them. */
  locked?: ReturnType<typeof levelLock>;
}

/** The rim as a cosmetic; undefined while its car is not released. NORDGREPP's deal on tyres and wheels covers it. */
function cosmetic(rim: Body): (Cosmetic & { donor: string }) | undefined {
  const donor = CARS.find((m) => m.body === rim)?.make().name;
  const { id, price } = RIMS[rim];
  return donor === undefined ? undefined : { id, price, donor, slot: SLOT, name: `Fälgar: ${donor}`, expense: { part: { id, group: 'Däck' } } };
}

/** The other car's rims that the car wears, for CarModel.rim; undefined = its own. A saved rim that this game can't fit to the car counts as its own. */
export function wornRim(career: CareerState, car: string): Body | undefined {
  const id = career.garage[car]?.look?.items?.[SLOT];
  return id === undefined ? undefined : fitting(car).find((rim) => RIMS[rim].id === id);
}

/** Every rim for the car, its own first and then the cheapest first. Empty where there is no choice: a works car, or a car not in the garage. */
export function rimOffers(career: CareerState, car: string): RimOffer[] {
  const owned = career.garage[car];
  const own = bodyOf(car);
  const others = fitting(car).flatMap((rim) => { const item = cosmetic(rim); return item ? [{ rim, item }] : []; });
  if (!owned || !own || !others.length) return [];
  const worn = wornRim(career, car);
  return [
    { id: null, rim: own, donor: car, quote: { list: 0, price: 0 }, owned: true, worn: worn === undefined },
    ...others.map(({ rim, item }) => {
      const bought = !!owned.cosmetics?.includes(item.id);
      return { id: item.id, rim, donor: item.donor, quote: cosmeticQuote(career, car, item), owned: bought, worn: worn === rim, locked: bought ? undefined : levelLock(career, car, saleLevel(item.id)) };
    }),
  ];
}

/** Puts the rims on the car: bought at today's price the first time, free after that; null = its own, always free. 'maxed' when they are on already. */
export function takeRim(career: CareerState, car: string, id: string | null): BuyResult {
  const offer = rimOffers(career, car).find((o) => o.id === id);
  if (!offer) return 'unknown';
  if (offer.worn) return 'maxed';
  return offer.owned ? setLook(career, car, { items: { [SLOT]: id } }) : buyCosmetic(career, car, cosmetic(offer.rim)!);
}
