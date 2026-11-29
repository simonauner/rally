/** Simple deterministic random generator (LCG), values in [0, 1). */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Scrambles a seed (murmur3's finaliser). The LCG's first values follow the seed almost linearly,
 * so seeds next to each other (seed + leg) must go through this to give unrelated sequences.
 */
export function mix(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}
