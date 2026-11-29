import type { BodyShape } from './shape';

/**
 * Brenner 5T Coupé: angular two-door coupé from the early 80s with box flares. The body is drawn by the model
 * (blender/brenner5t/), so this shape is only used for the damage zones, the decals and the tail lamp glow, and
 * follows the model's measurements.
 */
export const brenner5t: BodyShape = {
  halfX: 0.885,
  bottom: -0.3,
  nose: 1.914,
  tail: -2.37,
  belt: 0.385,
  roof: 0.798,
  screen: [0.57, 0.01],
  backlight: [-2.1, -1.2],
  cabinHalfX: 0.76,
  archY: -0.225,
  archR: [0.345, 0.34],
  doorSeams: [-0.69],
  tailY: [0.135, 0.235],
  tailX: 0.23,
  tailOuterX: 0.775,
  bumperY: [-0.1, -0.05],
};
