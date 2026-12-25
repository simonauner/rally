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
  fenderSponsorZ: 1.4, // in front of it the flank turns round the nose
  fenderTop: [[0.7, 0.348], [1.5, 0.236]], // the bonnet's shut line, measured on the model
  clearOf: [
    { z: [-0.5, -0.33], y: [0.255, 0.335] }, // the front door's handle, measured on the model
    { z: [-1.385, -1.17], y: [0.27, 0.365] }, // the rear door's
    { z: [-1.825, -1.65], y: [0.24, 0.37] }, // the fuel flap
  ],
  rearFenderSponsorZ: -2.15, // ahead of the tail lamp, which wraps round the corner to z = -2.174
  tailY: [0.19, 0.34], // the red lens of each lamp
  tailX: 0.305,
  tailOuterX: 0.8,
  bumperY: [-0.19, 0.13],
  lidUnderWing: true, // the wing stands over the whole boot lid, z = -2.395 to -1.95
  rearBumper: { y: [-0.14, 0.12], halfX: 0.55 }, // under the number plate, measured on the model
  // The louvres on the bonnet. The start number has no room in front of them, so it goes behind (decals.ts).
  hoodScoopZ: [1.24, 1.46],
  hoodFrontHalfX: 0.42, // between the headlamps, which reach the bonnet's front from x = 0.5 at z = 1.62 and x = 0.4 at z = 1.70
  modelUnderbody: true, // blender/arashiTurbo/cast_body.py hangs it under the car
  lampWarmth: -0.3, // mid 90s halogen lamps, whiter
};
