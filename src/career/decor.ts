/**
 * The player's decor (docs/garage/10.md): what is sold, how it is saved in the car's look (Look in account/protocol.ts),
 * and what of it the car wears. Only looks: nothing here reaches the physics or the class. Pure logic without DOM.
 */

import type { CareerState } from '../account/protocol';
import type { CrewMember, Decor } from '../physics/params';
import { isWorks } from './career';
import type { Cosmetic } from './garage';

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
export type DecorSlot = keyof typeof DECOR;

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

/** The colour now on the stripes, the flaps or the strip. */
export const decorColor = (career: CareerState, car: string, slot: ColorSlot) => career.garage[car]?.look?.colors?.[slot] ?? DECOR_DEFAULTS[slot];

/** What the car wears (CarModel.decor). In a main sponsor's livery (`sponsored`) the sponsor decides the paint, so the player's finish and stripes wait until the deal ends. */
export function wornDecor(career: CareerState, car: string, sponsored = false): Decor {
  const look = career.garage[car]?.look;
  if (!look || isWorks(car)) return {};
  const on = (slot: DecorSlot) => DECOR[slot].find((item) => item.id === look.items?.[slot])?.id;
  const decor: Decor = {};
  const { number, driver, codriver, 'driver-flag': flag, 'codriver-flag': coflag } = look.texts ?? {};
  // Not isText's to say: a save can hold any text there.
  if (number && isStartNumber(number)) decor.number = number;
  const member = (name?: string, code?: string): CrewMember => ({ ...(name && { name }), ...(code && { flag: code }) });
  if (driver || codriver || flag || coflag) decor.crew = { driver: member(driver, flag), codriver: member(codriver, coflag) };
  const finish = on('finish');
  if (finish && !sponsored) decor.finish = finish === 'finish-matte' ? 'matte' : 'metallic';
  const stripes = on('stripes');
  if (stripes && !sponsored) decor.stripes = { kind: stripes.slice('stripes-'.length) as 'single' | 'double' | 'side', color: decorColor(career, car, 'stripes') };
  if (on('mudflaps')) decor.mudflaps = decorColor(career, car, 'mudflaps');
  if (on('windscreen')) decor.windscreen = decorColor(career, car, 'windscreen');
  if (on('towhooks')) decor.towHooks = true;
  if (on('bonnetpins')) decor.bonnetPins = true;
  if (on('headtape')) decor.headTape = true;
  return decor;
}
