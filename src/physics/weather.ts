/** Weather per stage: rolled at the start, usually dry. Pure data and logic. */

import type { StageDef } from './stage';
import { TYRE_GRIP, type SurfaceId, type TyreType } from './surfaces';

export type Weather = 'clear' | 'overcast' | 'rain' | 'fog' | 'snowfall' | 'thaw';

export const WEATHER_NAMES: Record<Weather, string> = { clear: 'uppehåll', overcast: 'mulet', rain: 'regn', fog: 'dimma', snowfall: 'snöfall', thaw: 'tö' };

/** Grip is multiplied by this per surface; a missing surface is unchanged. */
const WEATHER_GRIP: Record<Weather, Partial<Record<SurfaceId, number>>> = {
  clear: {},
  // Winter days without sun: only the light differs from clear.
  overcast: {},
  // Wet asphalt loses the most; gravel and mud get stickier.
  rain: { asphalt: 0.75, gravel: 0.88, mud: 0.85 },
  fog: {},
  // Only falls on winter stages, which are already driven on snow: shorter view only, as fog.
  snowfall: {},
  // Thaw: wet slush on packed snow, winter stages only.
  thaw: { snow: 0.8, snowbank: 0.85 },
};

/** On top of WEATHER_GRIP for one tyre: in slush the studs reach no hard snow to bite, so they lose the most. */
const WEATHER_TYRE_GRIP: Partial<Record<Weather, Partial<Record<TyreType, Partial<Record<SurfaceId, number>>>>>> = {
  thaw: { studded: { snow: 0.68 } },
};

/** Peak friction of a tyre on a surface in this weather (before the car's own grip scale). */
export const gripOf = (tyre: TyreType, surface: SurfaceId, weather: Weather) =>
  TYRE_GRIP[tyre][surface] * (WEATHER_GRIP[weather][surface] ?? 1) * (WEATHER_TYRE_GRIP[weather]?.[tyre]?.[surface] ?? 1);

/** How much slower a driver goes in this weather, for the opponents' times. */
export const WEATHER_SLOWDOWN: Record<Weather, number> = { clear: 1, overcast: 1, rain: 1.05, fog: 1.03, snowfall: 1.03, thaw: 1.04 };

/** Weather for a random number r in [0, 1): about three in four stages are dry (three in five in autumn, in winter one in six thaws, and half the dry winter days are overcast). */
export function rollWeather(def: StageDef, r: number): Weather {
  if (def.winter) return r < 0.14 ? 'snowfall' : r < 0.24 ? 'fog' : r < 0.41 ? 'thaw' : r < 0.7 && (def.light ?? 'day') === 'day' ? 'overcast' : 'clear';
  if (def.autumn) return r < 0.25 ? 'rain' : r < 0.4 ? 'fog' : 'clear';
  return r < 0.13 ? 'rain' : r < 0.23 ? 'fog' : 'clear';
}
