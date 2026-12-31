import type { BodyShape } from './shape';

/**
 * Henry Mesa 2.0 Turbo 4x4: four-door saloon from around 1990. The body is drawn by the model (blender/henryTurbo4x4/),
 * so the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const henryTurbo4x4: BodyShape = {
  halfX: 0.85,
  bottom: -0.37,
  nose: 1.905,
  tail: -2.52,
  belt: 0.268,
  roof: 0.796,
  screen: [0.588, -0.029],
  backlight: [-1.846, -1.3785],
  cabinHalfX: 0.76,
  archY: -0.28,
  archR: [0.335, 0.358],
  doorSeams: [-0.49, -1.4],
  stripTop: -0.03, // the black rubbing strip's upper edge where it is highest, at the rear door, measured on the model
  rearDoorY: [-0.025, 0.16],
  doorNumberY: [-0.02, 0.24], // between the rubbing strip and the window
  fenderSponsorZ: 1.45, // in front of it the flank turns round the nose
  fenderTop: [[0.6, 0.345], [1.5, 0.178]], // the bonnet's shut line, measured on the model
  clearOf: [{ z: [-1.965, -1.795], y: [0.025, 0.2] }], // the fuel cap, measured on the model
  mainSponsorY: [-0.31, -0.125], // under the rubbing strip, measured on the model
  tailY: [0.061, 0.192],
  tailX: 0.61, // the brake lamps' fields: the reversing and fog lamps are inside them, the indicators outside
  tailOuterX: 0.73,
  bumperY: [-0.06, -0.01],
  rearBumper: { y: [-0.205, -0.115], halfX: 0.58 }, // under its thin black line, measured on the model
  modelUnderbody: true, // blender/henryTurbo4x4/cast_body.py hangs it under the car
  lampWarmth: 0.3, // 80s halogen lamps
};
