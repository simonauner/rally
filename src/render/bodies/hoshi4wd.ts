import type { BodyShape } from './shape';

/**
 * Hoshi 2.0 4WD: rounded three-door liftback coupé from the mid 90s with four round headlamps and a wing on the
 * hatch. The body is drawn by the model (blender/hoshi4wd/cast_body.py), so this shape is only used for the damage
 * zones, the decals and the tail lamp glow, and follows the model's measurements.
 */
export const hoshi4wd: BodyShape = {
  halfX: 0.89,
  bottom: -0.27,
  nose: 1.991,
  bonnetLipY: 0.04,
  tail: -2.362,
  belt: 0.42,
  roof: 0.82,
  screen: [0.55, -0.02],
  backlight: [-1.95, -0.98],
  cabinHalfX: 0.76,
  archY: -0.178,
  archR: [0.36, 0.365],
  doorSeams: [-0.6],
  rearFenderSponsorZ: -1.99, // ahead of the tail lamps
  hoodFrontHalfX: 0.39, // between the round lamps, which reach the hood's front corners from z = 1.62 and x = 0.6 out
  hoodSponsorZ: 0.75, // the black cowl under the wipers reaches z = 0.74, measured on the model
  clearOf: [
    { z: [-0.58, -0.42], y: [0.26, 0.285] }, // the door handle, measured on the model
    { z: [1.7, 1.84], y: [-0.125, -0.04] }, // the front bumper's indicator
  ],
  fenderTop: [[0.6, 0.408], [1.5, 0.28]], // the bonnet's shut line, measured on the model
  tailY: [0.212, 0.379],
  tailX: 0.33,
  tailOuterX: 0.63, // the two red fields; the amber one round the corner is outside it
  bumperY: [-0.25, 0.15],
  lidUnderWing: true, // the strip of lid behind the hatch glass
  rearBumper: { y: [-0.09, 0.12], halfX: 0.58 }, // under the number plate, measured on the model
  trims: { rally: { hoodScoopZ: [0.79, 1.12], hoodSponsorZ: 0.79 } }, // the raised vent at the back of the bonnet, with no room behind it
  modelUnderbody: true, // blender/hoshi4wd/cast_body.py hangs it under the car
  lampWarmth: 0.0, // early 90s halogen lamps
};
