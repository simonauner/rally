import type { BodyShape } from './shape';

/**
 * Henry 1800: boxy two-door saloon from the late 70s in rally trim with arch extensions. The body is
 * drawn by the model (blender/henry1800/), so this shape is only used for the damage zones, the decals
 * and the tail lamp glow, and follows the model's measurements.
 */
export const henry1800: BodyShape = {
  halfX: 0.8,
  bottom: -0.267,
  nose: 1.857,
  tail: -2.166,
  belt: 0.45,
  roof: 0.912,
  screen: [0.68, 0.165],
  backlight: [-1.545, -1.146],
  cabinHalfX: 0.72,
  archY: -0.206,
  archR: [0.335, 0.335],
  doorSeams: [-0.54],
  tailY: [0.106, 0.23],
  tailX: 0.447,
  tailOuterX: 0.679,
  bumperY: [-0.055, 0.031],
  modelUnderbody: true, // blender/henry1800/cast_body.py hangs it under the car
};
