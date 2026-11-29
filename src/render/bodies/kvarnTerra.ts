import type { BodyShape } from './shape';

/**
 * Kvarn Terra 2.0T AWD: tall modern family SUV with a sloping tailgate. The body is drawn by the model
 * (blender/kvarnTerra/), so the shape here is only used for the damage zones, the decals and the tail-light glow, and
 * follows the model's dimensions.
 */
export const kvarnTerra: BodyShape = {
  halfX: 0.96,
  bottom: -0.39,
  nose: 2.235,
  tail: -2.54,
  belt: 0.52,
  roof: 1.007,
  screen: [0.85, 0.07],
  backlight: [-2.4, -2.05],
  cabinHalfX: 0.74,
  archY: -0.25,
  archR: [0.4, 0.4],
  doorSeams: [-0.3125, -1.3],
  tailY: [0.37, 0.4],
  tailX: 0.5,
  tailOuterX: 0.874,
  bumperY: [-0.15, 0.0],
  hiddenExhaust: true,
};
