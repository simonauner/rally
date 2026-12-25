import type { BodyShape } from './shape';

/**
 * Ljung 1600 S and 2000 16V: small three-door hatchback with twin round headlamps, black bumpers, a long door and a
 * wide C-pillar. The body is drawn by the model (blender/ljung1600/), so the shape here is only used for the damage
 * zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const ljung1600: BodyShape = {
  halfX: 0.83,
  bottom: -0.3,
  nose: 1.77,
  tail: -2.251,
  belt: 0.385,
  roof: 0.877,
  screen: [0.59, 0.07],
  backlight: [-2.03, -1.66],
  cabinHalfX: 0.7,
  archY: -0.2,
  archR: [0.35, 0.35],
  mainSponsorY: [-0.215, -0.1], // between the lower strip and the sill, measured on the model
  doorSeams: [0.475, -0.7],
  fenderSponsorZ: 1.25,
  doorNumberZ: -0.08, // on the door, ahead of its handle
  stripTop: 0,
  moulding: [0.155, 0.185], // the thin black line along the side, measured on the model
  tailY: [0.2, 0.325],
  tailX: 0.5,
  tailOuterX: 0.73,
  bumperY: [-0.05, -0.03],
  rearBumper: { y: [-0.245, -0.15], halfX: 0.55 }, // the apron under the bumper, which is too narrow, measured on the model
  tailPanel: { y: [0.04, 0.18], halfX: 0.62, lockHalfX: 0.04 }, // the boot lid's lock
  modelUnderbody: true, // blender/ljung1600/cast_body.py
  lampWarmth: 0.6, // a 70s hatchback: halogen lamps behind tungsten-yellow glass
};
