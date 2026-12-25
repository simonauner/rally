import type { BodyShape } from './shape';

/**
 * Volpe 2.0 Turbo 16V: boxy five-door hatchback with box-flared wheel arches, four round headlights and a roof spoiler.
 * The body is drawn by the model (blender/volpeTurbo/), so the shape here is only used for the damage zones, the
 * decals and the lamp glow, and follows the model's dimensions.
 */
export const volpeTurbo: BodyShape = {
  halfX: 0.89,
  bottom: -0.34,
  nose: 1.82,
  tail: -2.09,
  belt: 0.35,
  roof: 0.83,
  screen: [0.78, 0.17],
  hoodSponsorZ: 1.03, // clear the louvres at the windscreen
  hoodScoopZ: [1.406, 1.534],
  hoodFrontHalfX: 0.39,
  backlight: [-1.94, -1.45],
  cabinHalfX: 0.7,
  archY: -0.22,
  archR: [0.36, 0.34],
  doorSeams: [-0.42, -1.4],
  fenderSponsorZ: 1.42, // behind the bonnet's outer louvres
  clearOf: [
    { z: [-0.37, -0.2], y: [0.245, 0.31] }, // the door handles, measured on the model
    { z: [-1.325, -1.155], y: [0.275, 0.34] },
  ],
  tailY: [0.073, 0.17], // the red lower third of each lamp, under its amber band
  tailX: 0.57,
  tailOuterX: 0.75,
  bumperY: [-0.12, -0.1],
  modelUnderbody: true, // blender/volpeTurbo/cast_body.py hangs it under the car
  lampWarmth: 0.2, // late 80s halogen lamps
};
