import type { BodyShape } from './shape';

/**
 * Bayern 3 Sport: German two-door sports saloon from the late 80s with flared arches, four round headlamps and a wing
 * on the boot lid. The body is drawn by the model (blender/bayern3/), so the shape here is only used for the damage
 * zones, the decals and the tail-light glow, and follows the model's dimensions.
 */
export const bayern3: BodyShape = {
  halfX: 0.875,
  bottom: -0.32,
  nose: 2.04,
  bonnetLipY: 0.24,
  tail: -2.401,
  belt: 0.4,
  roof: 0.925,
  screen: [0.766, 0.197],
  backlight: [-1.883, -1.241],
  cabinHalfX: 0.69,
  archY: -0.18,
  archR: [0.345, 0.33],
  lidUnderWing: true, // the wing lies over the boot lid from z = -2.35 to -1.99
  numberFrontFor: 'lowRear', // behind the rear arch the bumper's dark lip cuts in
  doorSeams: [0.68, -0.52],
  doorNumberZ: 0.08, // the middle of the door: the windscreen's base lies over the wing, ahead of it
  hoodSponsorZ: 0.885, // the black cowl under the wipers reaches z = 0.875, measured on the model
  clearOf: [
    { z: [-0.49, -0.34], y: [0.215, 0.325] }, // the door handle and its lock, measured on the model
    { z: [-1.885, -1.715], y: [0.09, 0.25] }, // the fuel flap
    { z: [0.74, 0.885], y: [-0.015, 0.025] }, // the repeater on the wing
  ],
  tailY: [0.167, 0.324], // the red lens of each lamp
  tailX: 0.39,
  tailOuterX: 0.695,
  bumperY: [-0.24, 0.09],
  modelUnderbody: true, // blender/bayern3/cast_body.py hangs it under the car
  lampWarmth: 0.1, // late 80s halogen lamps with ellipsoid reflectors
};
