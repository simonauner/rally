import type { BodyShape } from './shape';

/**
 * Sora 2.0 Turbo: rounded two-door coupé from the late 90s. The body is drawn by the model (blender/soraTurbo/), so
 * the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const soraTurbo: BodyShape = {
  halfX: 0.916,
  bottom: -0.33,
  nose: 2.008,
  tail: -2.351,
  belt: 0.43,
  roof: 0.93,
  screen: [0.858, -0.05],
  backlight: [-1.877, -1.3],
  cabinHalfX: 0.79,
  archY: -0.153,
  archR: [0.36, 0.36],
  doorSeams: [-0.63],
  tailY: [0.197, 0.32],
  tailX: 0.34,
  tailOuterX: 0.815,
  bumperY: [-0.13, -0.12],
  hoodScoopZ: [1.1, 1.36], // the scoop moulded into the bonnet
  modelUnderbody: true, // blender/soraTurbo/underbody.py
};
