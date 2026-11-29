import type { BodyShape } from './shape';

/**
 * Henry 1800: boxy two-door saloon from the late 70s in rally trim with arch extensions. The body is
 * drawn by the model (blender/henry1800/), so this shape is only used for the damage zones, the decals
 * and the tail lamp glow, and follows the model's measurements.
 */
export const henry1800: BodyShape = {
  halfX: 0.8,
  bottom: -0.275,
  nose: 1.888,
  tail: -2.196,
  belt: 0.45,
  roof: 0.905,
  screen: [0.68, 0.18],
  backlight: [-1.56, -1.06],
  cabinHalfX: 0.72,
  archY: -0.206,
  archR: [0.335, 0.335],
  doorSeams: [-0.54],
  tailY: [0.11, 0.225],
  tailX: 0.45,
  tailOuterX: 0.686,
  bumperY: [-0.075, 0.045],
};
