import type { BodyShape } from './shape';

/**
 * Volpe 2.0 Turbo 16V: boxy five-door hatchback with box-flared wheel arches, four round headlights and a roof spoiler.
 * The body is drawn by the model (blender/volpeTurbo/), so the shape here is only used for the damage zones, the
 * decals and the lamp glow, and follows the model's dimensions.
 */
export const volpeTurbo: BodyShape = {
  halfX: 0.83,
  bottom: -0.34,
  nose: 1.858,
  tail: -2.153,
  belt: 0.37,
  roof: 0.816,
  screen: [0.69, 0.19],
  backlight: [-2.0, -1.48],
  cabinHalfX: 0.7,
  archY: -0.22,
  archR: [0.37, 0.38],
  doorSeams: [-0.44, -1.1],
  tailY: [0.105, 0.233],
  tailX: 0.635,
  tailOuterX: 0.764,
  bumperY: [-0.12, -0.1],
  discRim: { x: 0.123, r: 0.25 },
};
