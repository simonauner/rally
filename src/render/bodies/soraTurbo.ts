import type { BodyShape } from './shape';

/**
 * Sora 2.0 Turbo: rounded two-door coupé from the late 90s. The body is drawn by the model (blender/soraTurbo/), so
 * the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const soraTurbo: BodyShape = {
  halfX: 0.894,
  bottom: -0.33,
  nose: 1.99,
  tail: -2.35,
  belt: 0.43,
  roof: 0.931,
  screen: [0.77, 0.09],
  backlight: [-1.86, -1.45],
  cabinHalfX: 0.77,
  archY: -0.14,
  archR: [0.375, 0.375],
  doorSeams: [-0.7],
  tailY: [0.195, 0.333],
  tailX: 0.385,
  tailOuterX: 0.782,
  bumperY: [-0.13, -0.12],
  hoodScoopZ: [0.85, 1.32], // the scoop moulded into the bonnet
};
