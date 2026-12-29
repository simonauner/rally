import type { RoadUnder } from './render/roadShape';

// Relative to the existing, measured road mix. Sliding digs stones out even
// in the packed tracks. Water binds grit but adds a separate spray sound.
export function gravelDetail(road: RoadUnder | null, wet: boolean, slip: number) {
  const loose = road?.loose ?? 0.25;
  const spray = wet ? (road?.pool ? 1 : 0.32) : 0;
  const stones = road ? 0.56 + loose * 1.65 : 1;
  return {
    density: (stones + (1 - stones) * slip * 0.65) * (1 - spray * 0.65),
    roll: (road ? 0.87 + loose * 0.42 : 1) * (1 - spray * 0.12),
    spray,
  };
}

// A firmer, brighter sound in the polished tracks. Keep the existing bank
// impact and ploughing mix independent of the ruts on the road.
export function snowDetail(road: RoadUnder | null, thaw: boolean) {
  if (!road) return { roll: 1, treble: 0, spray: 0 };
  const packed = 1 - road.loose;
  return {
    roll: 1.09 - 0.2 * packed,
    treble: thaw ? -3 : 7 * packed - 3.5,
    spray: thaw ? (road.pool ? 0.85 : 0.15 + packed * 0.22) : 0,
  };
}
