import type { BodyShape } from './shape';

/**
 * Sora 2.0 Turbo: rounded two-door coupé from the late 90s. The body is drawn by the model (blender/soraTurbo/), so
 * the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const soraTurbo: BodyShape = {
  halfX: 0.842,
  bottom: -0.325,
  nose: 1.968,
  tail: -2.33,
  belt: 0.43,
  roof: 0.904,
  screen: [0.73, 0.02],
  backlight: [-1.79, -1.2],
  cabinHalfX: 0.7,
  archY: -0.162,
  archR: [0.35, 0.35],
  doorSeams: [-0.69],
  tailY: [0.256, 0.334], // the red upper half of each lamp
  tailX: 0.42,
  tailOuterX: 0.8,
  bumperY: [-0.08, -0.07],
  hoodScoopZ: [0.85, 1.27], // the scoop bonded onto the bonnet
  modelUnderbody: true, // blender/soraTurbo/cast_body.py hangs it under the car
};
