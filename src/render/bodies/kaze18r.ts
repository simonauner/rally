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
  fenderSponsorZ: 1.45, // in front of it the flank turns round the nose
  fenderTop: [[0.7, 0.35], [1.4, 0.232]], // the bonnet's shut line, measured on the model
  doorNumberZ: -0.17, // the middle of the door: the windscreen's base lies over the wing, ahead of it
  tailY: [0.218, 0.324], // the red lens of each lamp
  tailX: 0.184,
  tailOuterX: 0.768,
  bumperY: [-0.214, 0.108],
  modelUnderbody: true, // blender/kaze18r/cast_body.py hangs it under the car
};
