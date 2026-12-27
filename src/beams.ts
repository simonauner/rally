/** Which of the car's front lamps are lit while driving, and what the light key does to them. */

import type { Light } from './physics/stage';
import type { Weather } from './physics/weather';

/** Dipped beam, high beam, or high beam with the auxiliary lights. The tail lights are on with all of them. */
export type Beams = 'low' | 'high' | 'bar';

/** High beam from the start in the dark: at night, and in rain at dusk and dawn. `bar`: auxiliary lights are fitted. */
export const startBeams = (light: Light = 'day', weather: Weather, bar: boolean): Beams =>
  light === 'night' || (light !== 'day' && weather === 'rain') ? (bar ? 'bar' : 'high') : 'low';

/** The light key's next step: high, high with the auxiliary lights (`bar`: if there are any that work), dipped. */
export const nextBeams = (beams: Beams, bar: boolean): Beams => (beams === 'low' ? 'high' : beams === 'high' && bar ? 'bar' : 'low');
