import type { BodyShape } from './shape';

/**
 * Corbeau 6 2.0 Rally: short, wide three-door hatchback from 2001 with drawn-out clear headlamps, a slot of a
 * grille over a wide intake, a scoop on the roof and a tall wing over the tailgate's glass. The body is drawn by the
 * model (blender/corbeauRally/), so the shape here is only used for the damage zones, the decals and the lamp glow,
 * and follows the model's dimensions.
 */
export const corbeauRally: BodyShape = {
  halfX: 0.91,
  bottom: -0.35,
  nose: 1.868,
  tail: -2.1,
  belt: 0.42,
  roof: 0.95,
  screen: [0.82, 0.18],
  backlight: [-1.87, -1.37],
  cabinHalfX: 0.7,
  archY: -0.114,
  archR: [0.37, 0.37],
  fenderSponsorZ: 1.38, // in front of it the headlamp's tip begins
  fenderTop: [[0.68, 0.475], [1.3, 0.328]], // the bonnet's shut line, measured on the model
  doorSeams: [0.6, -0.68],
  doorNumberZ: 0.2, // on the door: the windscreen's base lies over the wheel arch, far ahead of it
  doorNumberY: [0.02, 0.36], // under the window's seal
  hoodFrontHalfX: 0.31, // between the headlamps
  hoodSponsorZ: 0.97, // the black cowl under the wipers reaches z = 0.965, measured on the model
  clearOf: [
    { z: [-0.57, -0.415], y: [0.225, 0.25] }, // the door handle, measured on the model
    { z: [-1.92, -1.49], y: [0.28, 0.42] }, // the tail lamp round the corner
  ],
  mainSponsorY: [-0.205, -0.01], // over the sill's rivets, measured on the model
  tailY: [0.28, 0.45], // the red pods on the corners
  tailX: 0.51,
  tailOuterX: 0.81,
  bumperY: [-0.16, 0.18],
  clearLamps: true,
  modelUnderbody: true, // blender/corbeauRally/cast_body.py hangs it under the car
};
