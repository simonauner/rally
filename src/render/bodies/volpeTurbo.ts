import type { BodyShape } from './shape';

/**
 * Volpe 2.0 Turbo 16V: boxy five-door hatchback with box-flared wheel arches, four round headlights and a roof spoiler.
 * The body is drawn by the model (blender/volpeTurbo/), so the shape here is only used for the damage zones, the
 * decals and the lamp glow, and follows the model's dimensions.
 */
export const volpeTurbo: BodyShape = {
  halfX: 0.84,
  bottom: -0.34,
  nose: 1.895,
  tail: -2.16,
  belt: 0.35,
  roof: 0.83,
  screen: [0.78, 0.21],
  backlight: [-1.975, -1.455],
  cabinHalfX: 0.7,
  archY: -0.16,
  archR: [0.36, 0.36],
  doorSeams: [-0.42, -1.4],
  tailY: [0.107, 0.235], // the red lower third of each lamp, under its amber band
  tailX: 0.648,
  tailOuterX: 0.765,
  bumperY: [-0.12, -0.1],
  modelUnderbody: true, // blender/volpeTurbo/cast_body.py hangs it under the car
};
