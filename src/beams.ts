/** Which of the car's front lamps are lit while driving, and what the light key does to them. */

import type { LightBarMode } from './physics/params';
import type { Light } from './physics/stage';
import type { Weather } from './physics/weather';

/** Dipped beam, high beam, or high beam with the auxiliary lights. The tail lights are on with all of them. */
export type Beams = 'low' | 'high' | 'bar';

/** The roof bar starts lit outside daylight. Other setups use high beam at night and in twilight rain. */
export function startBeams(light: Light = 'day', weather: Weather, mount: LightBarMode): Beams {
  if (light === 'day') return 'low';
  if (mount === 'roof') return 'bar';
  if (light === 'night' || weather === 'rain') return mount === 'front' ? 'bar' : 'high';
  return 'low';
}

/** The light key's next step: high, high with the auxiliary lights (`bar`: if there are any that work), dipped. */
export const nextBeams = (beams: Beams, bar: boolean): Beams => (beams === 'low' ? 'high' : beams === 'high' && bar ? 'bar' : 'low');
