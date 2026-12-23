/**
 * The player's decor (docs/garage/10.md): how it is saved in the car's look (Look in account/protocol.ts),
 * and what of it the car wears. Only looks: nothing here reaches the physics or the class. Pure logic without DOM.
 */

import type { CareerState } from '../account/protocol';
import type { CrewMember, Decor } from '../physics/params';
import { isWorks } from './career';

/** The start number as the player writes it: 0–999, with leading zeros if wanted. */
export const isStartNumber = (text: string) => /^\d{1,3}$/.test(text);

/** What the car wears (CarModel.decor). */
export function wornDecor(career: CareerState, car: string): Decor {
  const look = career.garage[car]?.look;
  if (!look || isWorks(car)) return {};
  const decor: Decor = {};
  const { number, driver, codriver, 'driver-flag': flag, 'codriver-flag': coflag } = look.texts ?? {};
  // Not isText's to say: a save can hold any text there.
  if (number && isStartNumber(number)) decor.number = number;
  const member = (name?: string, code?: string): CrewMember => ({ ...(name && { name }), ...(code && { flag: code }) });
  if (driver || codriver || flag || coflag) decor.crew = { driver: member(driver, flag), codriver: member(codriver, coflag) };
  return decor;
}
