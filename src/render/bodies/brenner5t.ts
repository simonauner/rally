import type { BodyShape } from './shape';

/**
 * Brenner 5T Coupé: angular two-door coupé from the early 80s with flared arches. The body is drawn by the model
 * (blender/brenner5t/cast_body.py), so this shape is only used for the damage zones, the decals and the tail lamp
 * glow, and follows the model's measurements.
 */
export const brenner5t: BodyShape = {
  halfX: 0.902,
  bottom: -0.3,
  nose: 1.998,
  tail: -2.406,
  belt: 0.41,
  roof: 0.881,
  screen: [0.61, 0.01],
  hoodSponsorZ: 0.86, // behind the black bar across the bonnet at z = 0.81-0.84, measured on the model
  backlight: [-2.18, -1.36],
  cabinHalfX: 0.77,
  archY: -0.2,
  archR: [0.35, 0.35],
  doorSeams: [-0.565],
  fenderTop: [[0.8, 0.262], [1.7, 0.219]], // keep the sponsor on the upright face under the pressed shelf
  tailY: [0.157, 0.245], // the lamps' lit fields, outside the boot lid's side seams
  tailX: 0.67,
  tailOuterX: 0.76,
  bumperY: [-0.1, -0.02],
  modelUnderbody: true, // blender/brenner5t/cast_body.py hangs it under the car
  lampWarmth: 0.3, // 80s rectangular halogen lamps
};
