import type { BodyShape } from './shape';

/**
 * Sora 2.0 Turbo: rounded two-door coupé from the late 90s. The body is drawn by the model (blender/soraTurbo/), so
 * the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const soraTurbo: BodyShape = {
  halfX: 0.9,
  bottom: -0.328,
  nose: 2.006,
  tail: -2.368,
  belt: 0.41,
  roof: 0.886,
  screen: [0.77, 0.07],
  backlight: [-1.79, -1.24],
  cabinHalfX: 0.75,
  archY: -0.157,
  archR: [0.35, 0.34],
  doorSeams: [-0.7],
  fenderSponsorZ: 1.6, // in front of it the flank turns round the nose
  fenderTop: [[0.8, 0.376], [1.7, 0.236]], // the bonnet's shut line, measured on the model
  clearOf: [
    { z: [-0.6, -0.455], y: [0.24, 0.3] }, // the door handle, measured on the model
    { z: [1.705, 1.885], y: [-0.095, -0.03] }, // the front bumper's indicator
  ],
  hoodFrontHalfX: 0.39, // between the headlamps
  tailY: [0.223, 0.329], // the red of each lamp, over its white strip
  tailX: 0.4,
  tailOuterX: 0.82,
  bumperY: [-0.08, -0.07],
  rearBumper: { y: [-0.005, 0.07], halfX: 0.58 }, // above the number plate, which sits in it, measured on the model
  tailPanel: { y: [0.227, 0.33], halfX: 0.36 }, // the boot lid's upright rear face between the tail lights, over its lock
  lidUnderWing: true, // the wing's low spoiler covers it; seen from above, a sponsor lay squashed on the lid's slope under the lip
  hoodScoopZ: [0.88, 1.2], // the scoop bonded onto the bonnet
  hoodSponsorZ: 0.86, // the black cowl under the wipers reaches z = 0.84, measured on the model
  modelUnderbody: true, // blender/soraTurbo/cast_body.py hangs it under the car
  lampWarmth: -0.4, // late 90s multi-reflector lamps, whiter
};
