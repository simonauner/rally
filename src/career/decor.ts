/**
 * The player's decor (docs/garage/10.md): what is sold, how it is saved in the car's look (Look in account/protocol.ts),
 * and what of it the car wears. Only looks: nothing here reaches the physics or the class. Pure logic without DOM.
 */

import type { CareerState } from '../account/protocol';
import { CARS, type CrewMember, type Decor } from '../physics/params';
import { eligible } from './memories';
import { isWorks } from './career';
import type { Cosmetic } from './garage';
import { LEVEL_DECOR, LEVEL_KM, LEVEL_RIMS } from './levels';

const body = (id: string) => ({ part: { id, group: 'Kaross' } }) as const;

/** What is bought, by place (Look.items). The same price in every class. */
export const DECOR = {
  finish: [
    { id: 'finish-matte', slot: 'finish', name: 'Matt lack', price: 2000, expense: { paint: true } },
    { id: 'finish-metallic', slot: 'finish', name: 'Metallic', price: 2500, expense: { paint: true } },
  ],
  stripes: [
    { id: 'stripes-side', slot: 'stripes', name: 'Sidorand', price: 1200, expense: { paint: true } },
    { id: 'stripes-single', slot: 'stripes', name: 'Bred rand', price: 1500, expense: { paint: true } },
    { id: 'stripes-double', slot: 'stripes', name: 'Dubbla ränder', price: 2000, expense: { paint: true } },
  ],
  mudflaps: [{ id: 'mudflaps', slot: 'mudflaps', name: 'Stänklappar', price: 900, expense: body('mudflaps') }],
  towhooks: [{ id: 'towhooks', slot: 'towhooks', name: 'Bogseröglor', price: 400, expense: body('towhooks') }],
  bonnetpins: [{ id: 'bonnetpins', slot: 'bonnetpins', name: 'Huvlås', price: 500, expense: body('bonnetpins') }],
  windscreen: [{ id: 'windscreen-strip', slot: 'windscreen', name: 'Vindrutedekal', price: 600 }],
  headtape: [{ id: 'headtape', slot: 'headtape', name: 'Tejpade strålkastare', price: 300 }],
} satisfies Record<string, Cosmetic[]>;
export type DecorSlot = keyof typeof DECOR | 'plate';
/** What is sold for a place; the doors' plates are only earned (LEVEL_DECOR). */
export const soldIn = (slot: DecorSlot): Cosmetic[] => (slot === 'plate' ? [] : DECOR[slot]);

/** The colours of stripes, mud flaps and the windscreen's strip: free to switch once those are on. Another palette than the paints', which are bought. */
export const DECOR_COLORS = [
  { name: 'Vit', color: 0xf2f2ee },
  { name: 'Svart', color: 0x18181a },
  { name: 'Röd', color: 0xc8141c },
  { name: 'Blå', color: 0x1d4fa8 },
  { name: 'Gul', color: 0xf0c419 },
  { name: 'Orange', color: 0xe8661c },
  { name: 'Grön', color: 0x1f7a3f },
  { name: 'Grå', color: 0x8d9196 },
];
/** What has a colour of its own (Look.colors), and the one it comes in. */
export const DECOR_DEFAULTS = { stripes: 0xf2f2ee, mudflaps: 0xc8141c, windscreen: 0x18181a };
export type ColorSlot = keyof typeof DECOR_DEFAULTS;

/** The start number as the player writes it: 0–999, with leading zeros if wanted. */
export const isStartNumber = (text: string) => /^\d{1,3}$/.test(text);

/** The colours decor earned by the car's level comes in. */
const TURQUOISE = 0x17a2a6;
const GOLD = 0xc9a227;

/** The colour now on the stripes, the flaps or the strip. */
export const decorColor = (career: CareerState, car: string, slot: ColorSlot) => career.garage[car]?.look?.colors?.[slot] ?? DECOR_DEFAULTS[slot];

/** What the car wears (CarModel.decor). In a main sponsor's livery (`sponsored`) the sponsor decides the paint, so the player's finish and stripes wait until the deal ends. A works car wears only its number, crew and optional victory marks. */
export function wornDecor(career: CareerState, car: string, sponsored = false): Decor {
  const { look = {}, rims } = career.garage[car] ?? {};
  const on = (slot: DecorSlot) => [...soldIn(slot), ...LEVEL_DECOR.filter((x) => x.slot === slot)].find((item) => item.id === look.items?.[slot])?.id;
  const decor: Decor = {};
  const honours = career.logbooks?.[car]?.honours;
  if (honours?.stars && eligible(career, car, 'stars')) decor.victories = career.cars![car]!.wins;
  if (honours?.badge && eligible(career, car, 'badge')) decor.jubilee = true;
  if (honours?.plaque && eligible(career, car, 'plaque')) decor.cockpitPlaque = true;
  const { number, driver, codriver, 'driver-flag': flag, 'codriver-flag': coflag } = look.texts ?? {};
  // Not isText's to say: a save can hold any text there.
  if (number && isStartNumber(number)) decor.number = number;
  const member = (name?: string, code?: string): CrewMember => ({ ...(name && { name }), ...(code && { flag: code }) });
  if (driver || codriver || flag || coflag) decor.crew = { driver: member(driver, flag), codriver: member(codriver, coflag) };
  if (isWorks(car)) return decor;
  if (!sponsored && LEVEL_RIMS.some((r) => r.metal && r.color === rims)) decor.rimMetal = true;
  const finish = on('finish');
  if (finish && !sponsored) decor.finish = finish === 'finish-matte' ? 'matte' : 'metallic';
  const stripes = on('stripes');
  if (stripes && !sponsored) decor.stripes = { kind: stripes.slice('stripes-'.length) as NonNullable<Decor['stripes']>['kind'], color: decorColor(career, car, 'stripes') };
  const flaps = on('mudflaps');
  if (flaps) decor.mudflaps = flaps === 'mudflaps-turquoise' ? TURQUOISE : decorColor(career, car, 'mudflaps');
  const strip = on('windscreen');
  if (strip === 'windscreen-jubilee') Object.assign(decor, { windscreen: GOLD, windscreenText: `${LEVEL_KM.at(-1)} km` } satisfies Decor);
  else if (strip) decor.windscreen = decorColor(career, car, 'windscreen');
  if (on('plate')) decor.plate = { text: car, color: CARS.find((m) => m.make().name === car)!.paint };
  if (on('towhooks')) decor.towHooks = true;
  if (on('bonnetpins')) decor.bonnetPins = true;
  if (on('headtape')) decor.headTape = true;
  return decor;
}
