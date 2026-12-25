import type { SurfaceId, TyreType } from './surfaces';
import type { Weather } from './weather';

// When the car travels almost sideways, the small forward speed inflates the
// measured wheel slip. Keep up to half the requested throttle on matching tyres.
// The normal 10% minimum still applies in shallow slides.
export function slideThrottleFloor(beta: number, tyre: TyreType, weather: Weather, left: SurfaceId, right: SurfaceId) {
  const angle = Math.abs(beta);
  if (angle <= 0.5 || left !== right) return 0;
  const winterTyre = weather === 'thaw' ? 'snow' : 'studded';
  if ((left === 'snow' && tyre === winterTyre) || (left === 'gravel' && tyre === 'gravel')) {
    return 0.5 * Math.min(1, (angle - 0.5) / 0.4);
  }
  return 0;
}
