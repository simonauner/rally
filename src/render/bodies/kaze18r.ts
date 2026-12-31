import type { BodyShape } from './shape';

/**
 * Kaze 1.8 R: low three-door coupé from the late 90s with four round headlamps, a long glass hatch and a wing on
 * the tail. The body is drawn by the model (blender/kaze18r/), so the shape here is only used for the damage
 * zones, the decals and the tail-light glow, and follows the model's dimensions.
 */
export const kaze18r: BodyShape = {
  halfX: 0.856,
  bottom: -0.305,
  nose: 1.888,
  tail: -2.515,
  belt: 0.4,
  roof: 0.809,
  screen: [0.638, -0.182],
  backlight: [-2.072, -1.107],
  cabinHalfX: 0.68,
  archY: -0.19,
  archR: [0.33, 0.34],
  doorSeams: [0.47, -0.82],
  // The mirror, low on the door's front corner (measured on the model from y = 0.324 up), and the door under it that
  // it hides when seen from above: it stands 0.2 m out.
  clearOf: [
    { z: [0.137, 0.337], y: [0.27, 0.477] },
    { z: [-0.78, -0.6], y: [0.285, 0.35] }, // the door handle
    { z: [0.6, 0.665], y: [0.13, 0.165] }, // the repeater on the wing
    { z: [1.495, 1.745], y: [-0.13, -0.065] }, // the lamp round the front bumper's corner
  ],
  fenderSponsorZ: 1.45, // in front of it the flank turns round the nose
  lowRearSponsorY: -0.17, // the rear bumper's lower lip is black and dark plastic from y = -0.18 down
  fenderTop: [[0.7, 0.35], [1.4, 0.232]], // the bonnet's shut line, measured on the model
  doorNumberZ: -0.17, // the middle of the door: the windscreen's base lies over the wing, ahead of it
  doorNumberY: [0, 0.34], // under the window's seal
  hoodFrontHalfX: 0.39, // between the headlamps
  tailY: [0.218, 0.324], // the red lens of each lamp
  tailX: 0.184,
  tailOuterX: 0.768,
  bumperY: [-0.214, 0.108],
  modelUnderbody: true, // blender/kaze18r/cast_body.py hangs it under the car
  lampWarmth: -0.6, // late 90s lamps with a projector: a cold white beam
};
