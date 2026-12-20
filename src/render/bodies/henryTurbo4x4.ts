import type { BodyShape } from './shape';

/**
 * Henry 2.0 Turbo 4x4: four-door saloon from around 1990. The body is drawn by the model (blender/henryTurbo4x4/),
 * so the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const henryTurbo4x4: BodyShape = {
  halfX: 0.837,
  bottom: -0.37,
  nose: 1.857,
  tail: -2.535,
  belt: 0.255,
  roof: 0.75,
  screen: [0.605, 0.012],
  backlight: [-1.8425, -1.356],
  cabinHalfX: 0.76,
  archY: -0.28,
  archR: [0.34, 0.34],
  doorSeams: [-0.452, -1.4],
  fenderSponsorZ: 1.45, // in front of it the flank turns round the nose
  fenderTop: [[0.6, 0.298], [1.5, 0.136]], // the bonnet's shut line, measured on the model
  tailY: [0.0165, 0.1525],
  tailX: 0.437, // the brake lamps' fields: the reversing and fog lamps are inside them, the indicators outside
  tailOuterX: 0.655,
  bumperY: [-0.139, -0.094],
  rearBumper: { y: [-0.195, -0.1], halfX: 0.58 }, // under the tail lights, measured on the model
  modelUnderbody: true, // blender/henryTurbo4x4/cast_body.py hangs it under the car
  lampWarmth: 0.3, // 80s halogen lamps
};
