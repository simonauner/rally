import type { BodyShape } from './shape';

/**
 * Henry Lens 2.0 Rally: three-door hatchback from 2001 with wide arches, two vents in the bonnet, a scoop on the roof
 * and a spoiler on the roof's rear edge. The body is drawn by the model (blender/henryHatch/), so the shape here is
 * only used for the damage zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const henryHatch: BodyShape = {
  halfX: 0.885,
  bottom: -0.271,
  nose: 2.063,
  tail: -2.089,
  belt: 0.435,
  roof: 0.96,
  screen: [1.0, 0.16],
  backlight: [-1.945, -1.59],
  cabinHalfX: 0.675,
  archY: -0.135,
  archR: [0.385, 0.385],
  fenderSponsorZ: 1.59, // in front of it the headlamp begins
  fenderTop: [[0.94, 0.448], [1.54, 0.333]], // the bonnet's shut line, measured on the model
  doorSeams: [0.77, -0.54],
  doorNumberZ: 0.1, // the middle of the door: the windscreen's base lies over the wing, far ahead of it
  clearOf: [{ z: [-0.46, -0.23], y: [0.34, 0.385] }], // the door handle
  hoodSponsorZ: 1.145, // ahead of the washer jets at z = 1.12-1.14, measured on the model
  hoodFrontHalfX: 0.39, // between the headlamps
  hoodBackHalfX: 0.32, // between the bonnet vents
  tailY: [0.655, 0.825], // the red of each lamp, beside the rear window
  tailX: 0.493,
  tailOuterX: 0.652,
  bumperY: [-0.13, 0.1],
  modelUnderbody: true, // blender/henryHatch/cast_body.py hangs it under the car
  lampWarmth: -0.2, // clear-glass halogen lamps
  clearLamps: true,
};
