import type { BodyShape } from './shape';

/**
 * Arashi III 2.0 Turbo: boxy four-door saloon from the mid 90s with a big wing. The body is drawn by the model
 * (blender/arashiTurbo/), so the shape here is only used for the damage zones, the decals and the tail-light glow,
 * and follows the model's dimensions.
 */
export const arashiTurbo: BodyShape = {
  halfX: 0.878,
  bottom: -0.35,
  nose: 1.843,
  tail: -2.446,
  belt: 0.385,
  roof: 0.875,
  screen: [0.722, -0.049],
  backlight: [-1.881, -1.31],
  cabinHalfX: 0.7,
  archY: -0.207,
  archR: [0.365, 0.355],
  doorSeams: [-0.555, -1.48],
  tailY: [0.19, 0.34], // the red lens of each lamp
  tailX: 0.305,
  tailOuterX: 0.8,
  bumperY: [-0.19, 0.13],
  // The louvres on the bonnet. The start number has no room in front of them, so it goes behind (decals.ts).
  hoodScoopZ: [1.24, 1.46],
  modelUnderbody: true, // blender/arashiTurbo/cast_body.py hangs it under the car
};
