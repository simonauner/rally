import type { BodyShape } from './shape';

/**
 * Kvarn 240 Turbo: boxy 80s saloon: long flat hood and boot lid, large square lamps, a wing on the
 * boot lid. The body is drawn by the model (blender/kvarn240/), so the shape here is only used for the damage zones,
 * the decals and the lamp glow, and follows the model's dimensions.
 */
export const kvarn240Turbo: BodyShape = {
  halfX: 0.866,
  bottom: -0.37,
  nose: 1.96,
  tail: -2.554,
  belt: 0.38,
  roof: 0.828,
  screen: [0.61, 0.21],
  backlight: [-1.76, -1.32],
  cabinHalfX: 0.75,
  archY: -0.255,
  archR: [0.345, 0.345],
  doorSeams: [-0.405, -1.5],
  tailY: [-0.025, 0.083],
  tailX: 0.34,
  tailOuterX: 0.774,
  bumperY: [-0.15, -0.14],
  modelUnderbody: true, // blender/kvarn240/underbody.py
};
