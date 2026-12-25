import type { BodyShape } from './shape';

/**
 * Nami 1.6 Roadster: small Japanese two-seat roadster with pop-up headlamps (raised), a hardtop, smoked oval tail
 * lamps and painted bumpers. The body is drawn by the model (blender/nami16/), so the shape here is only used for
 * the damage zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const nami16: BodyShape = {
  halfX: 0.81,
  bottom: -0.27,
  nose: 1.918,
  tail: -2.031,
  belt: 0.37,
  roof: 0.763,
  screen: [0.59, 0.03],
  backlight: [-1.275, -0.732],
  cabinHalfX: 0.62,
  archY: -0.142,
  archR: [0.34, 0.34],
  mainSponsorY: [-0.15, -0.06], // over the sill's lip, measured on the model
  doorSeams: [0.507, -0.488],
  fenderTop: [[0.9, 0.35], [1.5, 0.258]], // the bonnet's shut line, measured on the model
  doorNumberZ: 0.02, // the middle of the door: the windscreen's base lies over the wing, ahead of it
  doorNumberY: [-0.05, 0.29], // under the mirror's foot, which stands on the door from 0.30 up
  clearOf: [{ z: [-0.55, -0.41], y: [0.22, 0.275] }], // the door handle, measured on the model
  tailY: [0.155, 0.269],
  tailX: 0.37,
  tailOuterX: 0.49, // the red ring; the amber lens lies outside it
  bumperY: [-0.19, 0.085],
  hoodFrontHalfX: 0.32, // between the pop-up lamps, which stand on the bonnet's corners from z = 1.44 and x = 0.35 out
  rearFenderSponsorZ: -1.5, // the tail curves in: at the fender's height it is 0.7 m out only from here forward
  rearBumper: { y: [-0.09, 0.01], halfX: 0.45 }, // under the number plate, measured on the model
  modelUnderbody: true, // blender/nami16/cast_body.py
  lampWarmth: 0.2, // late 80s halogen lamps
};
