/** Single wooden poles in map part coordinates. Approximate spans from roadside observations. */
export type DistributionLine = [x: number, z: number][];
export const distributionLines: Record<string, DistributionLine[]> = {
  Ämten: [[[-57.78, 126.15], [-68.27, 187.12], [-69.77, 242.51], [-73.18, 294.68], [-102.63, 340.94], [-93.84, 392.49]]],
};
