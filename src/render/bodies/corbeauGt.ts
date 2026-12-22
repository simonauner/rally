import type { BodyShape } from './shape';

/**
 * Corbeau 5 1.6 GTi: small French three-door hatchback with rectangular headlamps, a black bumper bar with a red stripe,
 * a black rubbing strip down the flank and black arch flares. The body is drawn by the model (blender/corbeauGt/), so
 * the shape here is only used for the damage zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const corbeauGt: BodyShape = {
  halfX: 0.83,
  bottom: -0.27,
  nose: 1.582,
  tail: -2.049,
  belt: 0.35,
  roof: 0.865,
  screen: [0.62, -0.05],
  backlight: [-1.95, -1.36],
  cabinHalfX: 0.68,
  archY: -0.184,
  archR: [0.33, 0.31],
  mainSponsorY: [-0.19, -0.07], // under the rubbing strip, measured on the model
  doorSeams: [0.455, -0.765],
  fenderTop: [[0.6, 0.337], [1.3, 0.227]], // the bonnet's shut line, measured on the model
  stripTop: 0.06, // the black rubbing strip's upper edge, the whole length of the side, measured on the model
  underStrip: [-0.15, -0.06], // the door between the sill and the strip, measured on the model
  doorNumberZ: -0.155, // the middle of the door: the windscreen's base lies over the wing, far ahead of it
  doorNumberY: [0.075, 0.315], // between the rubbing strip (its upper edge at 0.06) and the window
  tailY: [0.105, 0.197],
  tailX: 0.555,
  tailOuterX: 0.76,
  bumperY: [-0.07, 0.04],
  tailPanel: { y: [0.21, 0.34], halfX: 0.62 }, // the tailgate's painted band over the lamps, where it lies within 15 cm of the tail; measured on the model
  modelUnderbody: true, // blender/corbeauGt/cast_body.py
  lampWarmth: 0.3, // 80s halogen lamps
};
