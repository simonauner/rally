import type { BodyShape } from './shape';

/**
 * Sora II 2.0 Rally: four-door saloon from 2001 with wide arches, a scoop on the bonnet and one on the roof, and a
 * wing on tall end plates. The body is drawn by the model (blender/soraRally/), so the shape here is only used for
 * the damage zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const soraRally: BodyShape = {
  halfX: 0.92,
  bottom: -0.34,
  nose: 2.037,
  tail: -2.39,
  belt: 0.45,
  roof: 0.965,
  screen: [0.75, 0.1],
  backlight: [-1.83, -1.24],
  cabinHalfX: 0.72,
  archY: -0.135,
  archR: [0.38, 0.38],
  fenderSponsorZ: 1.55, // in front of it the flank turns round the nose and the headlamp begins
  fenderTop: [[0.9, 0.415], [1.5, 0.318]], // the bonnet's shut line, measured on the model
  doorSeams: [-0.4, -1.31],
  lowRearSponsorY: -0.12, // above the mud flap
  mainSponsorY: [-0.18, 0.03], // over the sill, measured on the model
  tailY: [0.23, 0.44], // the red of each lamp
  tailX: 0.42,
  tailOuterX: 0.75,
  bumperY: [-0.1, -0.08],
  hoodScoopZ: [0.9, 1.37], // the scoop, to its mouth
  hoodSponsorZ: 0.9, // the black cowl under the wipers reaches z = 0.89, measured on the model
  modelUnderbody: true, // blender/soraRally/cast_body.py hangs it under the car
  lampWarmth: -0.4, // projector lamps, whiter
  clearLamps: true,
};
