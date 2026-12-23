/** Weather per stage: rolled at the start, usually dry. Pure data and logic. */

import type { Light, StageDef } from './stage';
import { TYRE_GRIP, type SurfaceId, type TyreType } from './surfaces';

export type Weather = 'clear' | 'overcast' | 'wetClear' | 'wetOvercast' | 'rain' | 'fog' | 'snowfall' | 'thaw';

export const WEATHER_NAMES: Record<Weather, string> = { clear: 'soligt', overcast: 'mulet', wetClear: 'soligt, våta vägar', wetOvercast: 'mulet, våta vägar', rain: 'regn', fog: 'dimma', snowfall: 'snöfall', thaw: 'tö' };

/** What the weather is called on a stage in this light (for tn): without daylight a clear sky is not sunny. */
export const weatherName = (weather: Weather, light: Light = 'day') => (light === 'day' ? WEATHER_NAMES[weather] : WEATHER_NAMES[weather].replace('soligt', 'klart'));

/** Water on the road: rain, the roads it leaves wet, and thaw. */
export const wetRoad = (weather: Weather) => weather === 'rain' || weather === 'wetClear' || weather === 'wetOvercast' || weather === 'thaw';

/** Grip on a road still wet after rain: halfway between dry and rain. */
const WET_ROAD = { asphalt: 0.87, gravel: 0.94, mud: 0.92 };

/** Grip is multiplied by this per surface; a missing surface is unchanged. */
const WEATHER_GRIP: Record<Weather, Partial<Record<SurfaceId, number>>> = {
  clear: {},
  // Only the light differs from clear.
  overcast: {},
  wetClear: WET_ROAD,
  wetOvercast: WET_ROAD,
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
export const WEATHER_SLOWDOWN: Record<Weather, number> = { clear: 1, overcast: 1, wetClear: 1.025, wetOvercast: 1.025, rain: 1.05, fog: 1.03, snowfall: 1.03, thaw: 1.04 };

/** Weather for a random number r in [0, 1): about three in four stages have neither rain nor fog (three in five in autumn), a third of those are overcast and a few have wet roads; in winter one in six thaws, and half the dry days are overcast. */
export function rollWeather(def: StageDef, r: number): Weather {
  if (def.winter) return r < 0.14 ? 'snowfall' : r < 0.24 ? 'fog' : r < 0.41 ? 'thaw' : r < 0.7 && (def.light ?? 'day') === 'day' ? 'overcast' : 'clear';
  if (def.autumn) return r < 0.25 ? 'rain' : r < 0.4 ? 'fog' : r < 0.43 ? 'wetOvercast' : r < 0.46 ? 'wetClear' : r < 0.66 ? 'overcast' : 'clear';
  return r < 0.13 ? 'rain' : r < 0.23 ? 'fog' : r < 0.26 ? 'wetOvercast' : r < 0.29 ? 'wetClear' : r < 0.54 ? 'overcast' : 'clear';
}

/** Fog in the dips, below its edge `level(s)` m high where the road is `s` m along the stage. */
export interface FogLayer {
  level: (s: number) => number;
}

/** How far each way (m) the road's mean height is what a dip lies below. */
const SURROUNDINGS = 300;

/**
 * A fog in the dips of a road with a height per metre (Stage.ys): its edge follows the road's mean height around, so it
 * fills every dip wherever on the stage, with `inFog` (0–1) of the road in it.
 */
export function fogLayer(heights: ArrayLike<number>, inFog: number): FogLayer {
  const n = heights.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i]! + heights[i]!;
  const around = (s: number) => {
    const i = Math.min(n - 1, Math.max(0, Math.round(s)));
    const a = Math.max(0, i - SURROUNDINGS);
    const b = Math.min(n - 1, i + SURROUNDINGS);
    return (sum[b + 1]! - sum[a]!) / (b + 1 - a);
  };
  const rise = Float64Array.from(heights, (y, i) => y - around(i)).sort();
  const edge = rise[Math.floor(inFog * (n - 1))]!;
  return { level: (s) => around(s) + edge };
}
