import type { BodyShape } from './shape';

/**
 * Kvarn 240 Turbo: boxy 80s saloon: long flat hood and boot lid, large square lamps, a wing on the
 * boot lid. The body is drawn by the model (blender/kvarn240/), so the shape here is only used for the damage zones,
 * the decals and the lamp glow, and follows the model's dimensions.
 */
export const kvarn240Turbo: BodyShape = {
  halfX: 0.854,
  bottom: -0.292,
  nose: 2.07,
  bonnetLipY: 0.27,
  tail: -2.75,
  belt: 0.41,
  roof: 0.876,
  screen: [0.65, 0.11],
  hoodSponsorZ: 0.79, // clear of the air intake below the windscreen
  backlight: [-1.87, -1.43],
  cabinHalfX: 0.76,
  archY: -0.244,
  archR: [0.385, 0.32],
  mainSponsorY: [-0.135, -0.01], // over the black sill, measured on the model
  doorSeams: [-0.44, -1.275],
  lowRearSponsorZ: -2.19, // ahead of the bumper's black end, which wraps round the corner
  moulding: [0.22, 0.25], // measured on the model; the door handles sit over it
  fenderTop: [[0.7, 0.362], [1.8, 0.292]], // the bonnet's shut line, measured on the model
  tailY: [0.03, 0.127],
  tailX: 0.346,
  tailOuterX: 0.8,
  bumperY: [-0.08, -0.085],
  trim: 'turbo', // its alloy wheels, black grille and wing
  modelUnderbody: true, // blender/kvarn240/cast_body.py
  lampWarmth: 0.3, // rectangular halogen lamps from the 80s
};
